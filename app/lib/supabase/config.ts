import { TERRAIN_LOCAL_PREVIEW } from "../terrainLocalPreview.ts";
export type SupabasePublicConfig = Readonly<{
  url: string;
  publishableKey: string;
}>;

export function getSupabasePublicConfig(): SupabasePublicConfig {
  if (TERRAIN_LOCAL_PREVIEW) throw new Error("Supabase désactivé dans la Preview Terrain");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) throw new Error("Supabase public configuration is missing");
  return { url, publishableKey };
}

