import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { communeSamples } from "../../../lib/communePrototypeManifest";
import { TERRAIN_LOCAL_PREVIEW } from "../../../lib/terrainLocalPreview";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return Object.entries(communeSamples).flatMap(([zone, sample]) =>
    [sample.sha256 + ".json", "NOTICE.txt"].map(file => ({ zone, file })));
}

export async function GET(_request: Request, context: { params: Promise<{ zone: string; file: string }> }) {
  const { zone, file } = await context.params;
  if (!TERRAIN_LOCAL_PREVIEW || !generateStaticParams().some(item => item.zone === zone && item.file === file)) {
    return new Response(null, { status: 404 });
  }
  const bytes = await readFile(join(process.cwd(), "scripts", "communes-prototype", zone, file));
  return new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": file.endsWith(".json") ? "application/json" : "text/plain; charset=utf-8" },
  });
}
