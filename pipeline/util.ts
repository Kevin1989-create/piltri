import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "fs";
import { execSync } from "child_process";
import { createHash } from "crypto";
import os from "os";
import path from "path";
import { Readable } from "stream";
import { pipeline as streamPipeline } from "stream/promises";

/** Outside OneDrive on purpose: the raw downloads are ~2 GB, and a synced
 *  folder would try to upload every byte. Override with PIPELINE_CACHE_DIR. */
export const CACHE_DIR = process.env.PIPELINE_CACHE_DIR ?? path.join(os.homedir(), ".piltri-pipeline-cache");
export const RAW_DIR = path.join(CACHE_DIR, "raw");
export const WORK_DIR = path.join(CACHE_DIR, "work");
export const OUT_DIR = path.join(CACHE_DIR, "out");

for (const dir of [RAW_DIR, WORK_DIR, OUT_DIR]) if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

export function log(step: string, message: string) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${step.padEnd(10)} ${message}`);
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Says who's asking - some servers turn away requests that don't. */
const USER_AGENT = "Piltri data pipeline (+https://www.piltri.me)";

/** fetch with retries + backoff - bulk sources (World Bank especially)
 *  occasionally drop a request; a batch job can afford to just try again.
 *  A server that says it's busy or asked too often (429/503) is given the
 *  wait it asks for, up to 2 minutes - Zenodo asks for 60 s, and only
 *  failed on GitHub's machines (2026-10-28). */
export async function fetchWithRetry(url: string, init: RequestInit = {}, attempts = 8, timeoutMs = 180_000): Promise<Response> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    // 2, 4, 8, 16, 32, 60, 60 s - about 3 minutes in all (2026-12-12: the
    // World Bank's server answered 502 for longer than the old 20 s).
    let waitMs = Math.min(60_000, 2000 * 2 ** i);
    try {
      const headers = new Headers(init.headers);
      if (!headers.has("user-agent")) headers.set("user-agent", USER_AGENT);
      const res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return res;
      lastError = new Error(`${res.status} ${res.statusText} for ${url}`);
      const retryAfter = Number(res.headers.get("retry-after"));
      if ((res.status === 429 || res.status === 503) && retryAfter > 0) waitMs = Math.min(retryAfter, 120) * 1000;
    } catch (err) {
      // "fetch failed" alone doesn't say what (2026-12-07): the address and
      // the network's own reason with it.
      const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
      lastError = new Error(`${String(err)}${cause ? ` (${cause.code ?? cause.message})` : ""} for ${url}`);
    }
    if (i < attempts - 1) await sleep(waitMs);
  }
  throw lastError;
}

/** One source of a step, on its own: if it fails, only it is left out -
 *  not the whole step for every country (2026-12-07: one new source that
 *  couldn't be reached left the site with no local economy or crime
 *  figures anywhere). Warned on the run's page too. */
export async function isolated<T>(name: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (err) {
    log("source", `WARNING: ${name} failed and is left out: ${String(err).slice(0, 300)}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::warning title=${name} left out::${String(err).slice(0, 300).replace(/\r?\n/g, " ")}`);
    return null;
  }
}

export async function fetchJson<T = any>(url: string): Promise<T> {
  const res = await fetchWithRetry(url);
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Invalid JSON from ${url}: ${text.slice(0, 200)}`);
  }
}

/** Downloads `url` to RAW_DIR/`fileName` unless it's already there. Writes
 *  to a .part file and renames on completion, so an interrupted download
 *  is never mistaken for a finished one. */
export async function downloadOnce(url: string, fileName: string): Promise<string> {
  const dest = path.join(RAW_DIR, fileName);
  if (existsSync(dest) && statSync(dest).size > 0) return dest;
  mkdirSync(path.dirname(dest), { recursive: true });
  log("download", `${fileName} <- ${url}`);
  const res = await fetchWithRetry(url, {}, 5, 60 * 60_000);
  const part = `${dest}.part`;
  await streamPipeline(Readable.fromWeb(res.body as any), createWriteStream(part));
  renameSync(part, dest);
  return dest;
}

export function unzipOnce(zipPath: string, destDir: string, marker: string): string {
  const markerPath = path.join(destDir, marker);
  if (existsSync(markerPath)) return destDir;
  if (!existsSync(destDir)) mkdirSync(destDir, { recursive: true });
  log("unzip", `${path.basename(zipPath)} -> ${destDir}`);
  execSync(`unzip -o -q "${zipPath}" -d "${destDir}"`, { stdio: "inherit" });
  return destDir;
}

/** Caches an expensive step's JSON result in WORK_DIR so re-running the
 *  pipeline after fixing a later step doesn't redo the slow early ones.
 *  Delete the file (or the whole work dir) to force a recompute. */
export async function cached<T>(name: string, compute: () => Promise<T>): Promise<T> {
  const file = path.join(WORK_DIR, `${name}.json`);
  if (existsSync(file) && !process.env.PIPELINE_FRESH) {
    log("cache", `reusing ${name}`);
    return JSON.parse(readFileSync(file, "utf8")) as T;
  }
  const value = await compute();
  writeFileSync(file, JSON.stringify(value));
  return value;
}

/** Short, stable fingerprint of a point list - cache keys for per-city
 *  steps, so a changed shortlist never reuses stale samples. */
export function pointsKey(points: { lat: number; lng: number }[]): string {
  const hash = createHash("sha1");
  for (const p of points) hash.update(`${p.lat},${p.lng};`);
  return hash.digest("hex").slice(0, 10);
}

export function round(value: number | null | undefined, digits = 1): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
