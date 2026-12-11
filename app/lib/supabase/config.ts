import { GPS_LOCAL_PREVIEW } from "../gpsLocalPreview.ts";

export type SupabasePublicConfig = Readonly<{
  url: string;
  publishableKey: string;
}>;

export function getSupabasePublicConfig(): SupabasePublicConfig {
  if (GPS_LOCAL_PREVIEW) throw new Error("Supabase is disabled in GPS local preview");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) throw new Error("Supabase public configuration is missing");
  return { url, publishableKey };
}

