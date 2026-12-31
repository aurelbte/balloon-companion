const env = process.env;
if (env.VERCEL_ENV !== "preview" || env.VERCEL_GIT_COMMIT_REF !== "staging" || env.BC_STAGING !== "1") {
  throw new Error("Invalid staging environment");
}
if (env.NEXT_PUBLIC_SUPABASE_URL !== "https://dxaiylxnhreisctmcgar.supabase.co") {
  throw new Error("Staging requires Supabase Test");
}
// Next.js checks the public key against Test and rejects private credentials.
