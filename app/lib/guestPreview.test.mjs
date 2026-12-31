import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const { outputText } = ts.transpileModule(readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const url = "https://dxaiylxnhreisctmcgar.supabase.co";
const env = {
  VERCEL_ENV: "preview",
  VERCEL_GIT_COMMIT_REF: "fix/guest-session-reliability",
  NEXT_PUBLIC_SUPABASE_URL: url,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fake_test_key",
  NEXT_PUBLIC_AIRSPACE_PROVIDER: "r2",
  NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL: "https://public.invalid",
};

function config(overrides, transport = () => assert.fail("Unexpected network request")) {
  const result = {};
  new Function("exports", "process", "fetch", outputText)(result, { env: { ...env, ...overrides } }, transport);
  return result.default;
}

test("Guest Preview: refuse inherited project, ambiguous branch or private credentials before network access", () => {
  for (const invalid of [
    { VERCEL_GIT_COMMIT_REF: undefined }, { VERCEL_ENV: undefined },
    { NEXT_PUBLIC_SUPABASE_URL: "https://production.invalid" },
    { NEXT_PUBLIC_SUPABASE_URL: url + "/" },
    { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: undefined },
    { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_secret_fake" },
    { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "legacy.jwt.token" },
  ]) assert.throws(() => config(invalid), /Preview|Guest branch/);
  for (const name of ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_ACCOUNT_ID", "R2_ENDPOINT",
    "R2_BUCKET_FLIGHT_TRACKS", "SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_SERVICE_ROLE_KEY",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_SUPABASE_SECRET_KEY", "POSTGRES_URL", "DATABASE_URL"]) {
    assert.throws(() => config({ [name]: "fake" }), /private database and R2/);
  }
});

test("Guest Preview: verify the key against the Test gateway only", async () => {
  let calls = 0;
  const preview = config({}, async (target, options) => {
    calls++;
    assert.equal(target, url + "/auth/v1/settings");
    assert.deepEqual(options.headers, { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY });
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    return Response.json({ external: { email: true } });
  });
  await preview.headers();
  assert.equal(calls, 1);
});

test("Guest Preview: reject a mismatched key, redirects, invalid settings and transport errors without leaking values", async () => {
  for (const transport of [
    () => new Response(null, { status: 401 }),
    () => new Response(null, { status: 302 }),
    () => Response.json({}),
    () => new Response("<html>login</html>"),
    () => { throw new Error(env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY); },
  ]) {
    await assert.rejects(config({}, transport).headers(), error =>
      error.message === "Guest Preview could not verify the Supabase Test publishable key");
  }
});

test("Production and unrelated previews do not run the Guest verification", async () => {
  for (const [VERCEL_ENV, VERCEL_GIT_COMMIT_REF] of [["production", "main"], ["preview", "feat/other"]]) {
    const normal = config({ VERCEL_ENV, VERCEL_GIT_COMMIT_REF, NEXT_PUBLIC_SUPABASE_URL: "https://other.invalid",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "other", ...(VERCEL_ENV === "production" && { R2_ACCESS_KEY_ID: "fake" }) });
    await normal.headers();
  }
});

test("Staging: require the dedicated marker, exact branch and Preview environment", async () => {
  const staging = { VERCEL_GIT_COMMIT_REF: "staging", BC_STAGING: "1" };
  for (const invalid of [
    { BC_STAGING: undefined }, { BC_STAGING: "0" }, { VERCEL_ENV: "production" },
    { VERCEL_ENV: undefined }, { VERCEL_GIT_COMMIT_REF: "main" },
    { VERCEL_GIT_COMMIT_REF: undefined }, { NEXT_PUBLIC_SUPABASE_URL: "https://production.invalid" },
    { R2_SECRET_ACCESS_KEY: "fake" }, { SUPABASE_SERVICE_ROLE_KEY: "fake" },
  ]) assert.throws(() => config({ ...staging, ...invalid }));
  await assert.rejects(config(staging, () => new Response(null, { status: 401 })).headers(), /verify/);
  await config(staging, target => {
    assert.equal(target, url + "/auth/v1/settings");
    return Response.json({ external: { email: true } });
  }).headers();
});

test("Staging build command refuses missing system variables before invoking npm", () => {
  const { buildCommand } = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
  assert.equal(buildCommand, "node scripts/check-staging.mjs && npm run build");
  assert.ok(buildCommand.length <= 256);
  const check = env => spawnSync(process.execPath, ["scripts/check-staging.mjs"], {
    cwd: new URL("../../", import.meta.url), env,
  }).status;
  const staging = { ...env, VERCEL_GIT_COMMIT_REF: "staging", BC_STAGING: "1" };
  assert.equal(check(staging), 0);
  assert.equal(check({}), 1);
  for (const invalid of [
    { VERCEL_ENV: "production" }, { VERCEL_GIT_COMMIT_REF: "main" },
    { BC_STAGING: undefined }, { NEXT_PUBLIC_SUPABASE_URL: "https://production.invalid" },
  ]) assert.equal(check({ ...staging, ...invalid }), 1);
});
