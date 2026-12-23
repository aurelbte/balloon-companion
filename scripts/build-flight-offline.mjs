import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");

/** Follow only static resources referenced by the two flight HTML pages and their chunks/CSS. */
export function staticReferences(text, from = "/flight") {
  const references = new Set();
  const decoded = text.replaceAll("\\/", "/");
  // Vercel can publish content-addressed assets under the extra immutable/ segment.
  for (const match of decoded.matchAll(/(?:\/_next\/)?static\/(?:immutable\/)?(?:chunks|media)\/[^\s"'`<>\\?#]+?\.(?:js|css|woff2?|ttf|otf|png|jpe?g|svg|webp|avif)\b/g)) {
    references.add(match[0].startsWith("/_next/") ? match[0] : "/_next/" + match[0]);
  }
  if (from.endsWith(".css")) {
    for (const match of decoded.matchAll(/url\(\s*["']?([^\s"')]+)["']?\s*\)/g)) {
      const url = new URL(match[1], "https://offline.invalid" + from);
      if (url.origin === "https://offline.invalid" && url.pathname.startsWith("/_next/static/")) references.add(url.pathname);
    }
  }
  return [...references];
}

export async function buildFlightOffline(root = process.cwd(), { vercelEnv = process.env.VERCEL_ENV } = {}) {
  const buildRoot = resolve(root, ".next");
  const outputRoot = resolve(buildRoot, "output");
  const outputConfig = await readFile(resolve(outputRoot, "config.json"), "utf8").catch(error => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  const vercelStatic = outputConfig === null ? null : resolve(outputRoot, "static");
  if (vercelStatic && JSON.parse(outputConfig).version !== 3) throw new Error("Unsupported Vercel build output version");

  const prerender = JSON.parse(await readFile(resolve(buildRoot, "prerender-manifest.json"), "utf8"));
  const readShell = async route => {
    const page = prerender.routes[route];
    if (!page || page.initialRevalidateSeconds !== false || (page.response && page.response !== "complete")) {
      throw new Error(`Offline ${route} requires a static build-time page; never cache an authenticated response`);
    }
    if (!vercelStatic) return readFile(resolve(buildRoot, "server/app", route.slice(1) + ".html"));

    // onBuildComplete packages the adapter's route-cache HTML as a Vercel prerender fallback.
    const stem = resolve(outputRoot, "functions", route.slice(1));
    const config = JSON.parse(await readFile(stem + ".prerender-config.json", "utf8"));
    const fallback = stem + ".prerender-fallback.html";
    if (config.expiration !== false || resolve(dirname(stem), config.fallback ?? "") !== fallback) {
      throw new Error(`Offline ${route} requires a static HTML fallback in Vercel build output`);
    }
    return readFile(fallback);
  };
  const [html, completionHtml] = await Promise.all([readShell("/flight"), readShell("/flight/complete")]);
  const buildId = (await readFile(resolve(buildRoot, "BUILD_ID"), "utf8")).trim();
  const template = await readFile(new URL("./flight-offline-worker.js", import.meta.url), "utf8");
  const staticRoot = vercelStatic ? resolve(vercelStatic, "_next/static") : resolve(buildRoot, "static");
  const pending = [...staticReferences(html.toString()), ...staticReferences(completionHtml.toString(), "/flight/complete")];
  const assets = new Map();
  for (let i = 0; i < pending.length; i++) {
    const url = pending[i];
    if (assets.has(url)) continue;
    const path = resolve(staticRoot, url.slice("/_next/static/".length));
    if (!path.startsWith(staticRoot + "/")) throw new Error("Invalid offline resource path");
    const bytes = await readFile(path);
    assets.set(url, { url, sha256: hash(bytes) });
    if (/\.(js|css)$/.test(url)) pending.push(...staticReferences(bytes.toString(), url));
  }
  if (![...assets.keys()].some(url => url.endsWith(".js"))) throw new Error("No flight JavaScript found");
  // Explicit local map data: preload even when the user has never viewed Bourrous.
  for (const url of ["/geo/zone-vol-bourrous.geojson"]) {
    const bytes = await readFile(resolve(vercelStatic ?? resolve(root, "public"), url.slice(1)));
    assets.set(url, { url, sha256: hash(bytes) });
  }
  const entries = [...assets.values()].sort((a, b) => a.url.localeCompare(b.url));
  const preview = vercelEnv === "preview";
  const version = hash(buildId + hash(html) + hash(completionHtml) + JSON.stringify(entries) + template + JSON.stringify(preview)).slice(0, 24);
  const shell = { url: `/flight-offline/${version}/shell.html`, sha256: hash(html) };
  const completionShell = { url: `/flight-offline/${version}/complete.html`, sha256: hash(completionHtml) };
  const manifest = { version, preview, shell, completionShell, assets: entries };
  // The adapter has already copied public/. Write the current worker and shells into its output too.
  const publicRoot = resolve(root, "public");
  for (const destinationRoot of vercelStatic ? [publicRoot, vercelStatic] : [publicRoot]) {
    for (const [entry, bytes] of [[shell, html], [completionShell, completionHtml]]) {
      const destination = resolve(destinationRoot, entry.url.slice(1));
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, bytes);
    }
    await writeFile(resolve(destinationRoot, "flight-sw.js"), template.replace("__FLIGHT_OFFLINE_MANIFEST__", JSON.stringify(manifest)));
  }
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = await buildFlightOffline();
  console.log(`Offline /flight: ${manifest.assets.length} static resources, build ${manifest.version}`);
}
