// Temporary isolated test branch only. Never merge into main.
export const FIXTURE_BRANCH = 'test/openaip-relay-streaming-fixtures';
export const FIXTURE_VERSION = 'be2848a53d9775b755dfdf05766afb44a884e7777866708f27abda266a0cca24';
export const FIXTURE_PREFIX = `airspaces-europe/versions/${FIXTURE_VERSION}/`;
export const FIXTURE_10 = '32501c950b8c0efd251f16125fbb29952dadd76af3dcdb4d04edeab9e47bb772';
export const FIXTURE_20 = '2f12b6cb3c56bac53a8e36cf48cbe70e05cd2197e71955292967627519ae2714';

export function isRelayFixtureConfiguration(env: NodeJS.ProcessEnv): boolean {
  return env.VERCEL_ENV === 'preview' &&
    env.VERCEL_GIT_COMMIT_REF === FIXTURE_BRANCH &&
    env.BC_RELAY_FIXTURE_TEST === '1' &&
    env.NEXT_PUBLIC_AIRSPACE_PROVIDER === 'r2' &&
    env.NEXT_PUBLIC_AIRSPACE_EUROPE_VERSION === FIXTURE_VERSION &&
    env.NEXT_PUBLIC_AIRSPACE_EUROPE_FOLLOW_ACTIVE === '0' &&
    env.NEXT_PUBLIC_AIRSPACE_R2_PUBLIC_BASE_URL === 'https://fixtures.invalid' &&
    !env.NEXT_PUBLIC_AIRSPACE_EUROPE_DIRECT_BASE_URL &&
    env.NEXT_PUBLIC_SUPABASE_URL === 'https://fixtures.invalid' &&
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY === 'fixture-only-not-a-real-key' &&
    !env.R2_ACCESS_KEY_ID && !env.R2_SECRET_ACCESS_KEY && !env.R2_BUCKET_FLIGHT_TRACKS &&
    !env.SUPABASE_SERVICE_ROLE_KEY;
}
