/**
 * Each place's local affluence (2026-12-12, owner): a percentile, 0-100,
 * within its own country - written to pipeline/static/place-wealth.json.gz,
 * keyed by GeoNames id, like the photos. Run by hand when the inputs change:
 *
 *   npx tsx scripts/build-place-wealth.ts <dir>
 *
 * <dir> holds signals.parquet (Overture places: wealth-linked businesses -
 * private banks, marinas, golf and polo clubs, private schools, luxury
 * brands ...; scripts/wealth/wealthlib.mjs) and pools-global.parquet (every
 * swimming pool in Overture, per 0.01-degree cell).
 *
 * The rule, checked against known rich and ordinary places (98-100% right):
 * - businesses, ranked against the country's own places (a smart shop means
 *   more in Wigan than in Monaco);
 * - private pools lift a place too, but only where pools are rare (northern
 *   Europe): there they mark wealth (Oxshott, Virginia Water); where they're
 *   common (Spain, the US) they mark holiday homes and ordinary suburbs.
 * Places with too little of either get no figure (never an estimate).
 */
import { createRequire } from "module";
import { readFileSync, writeFileSync } from "fs";
import path from "path";
import os from "os";
import { gzipSync } from "zlib";
import { sumWithinRadius } from "../pipeline/population";

const POOLS_RARE = new Set(["GB", "IE", "NL", "BE", "LU", "DE", "DK", "SE", "NO", "FI", "IS"]);
const require = createRequire(import.meta.url);
const { DuckDBInstance } = require("@duckdb/node-api");

async function main() {
  const dir = process.argv[2];
  if (!dir) throw new Error("usage: build-place-wealth.ts <dir>");
  const lib = await import(path.join(__dirname, "wealth", "wealthlib.mjs").replace(/^([A-Z]):/i, "file:///$1:"));
  const data = await lib.loadCells(dir);
  const con = await (await DuckDBInstance.create(":memory:")).connect();
  const pools = new Map<string, number>();
  for (const r of (await con.runAndReadAll(`SELECT cx, cy, pools FROM '${dir}/pools-global.parquet'`)).getRowObjects()) pools.set(`${r.cx},${r.cy}`, Number(r.pools));
  const within = (lat: number, lng: number, km: number) => {
    const c = Math.cos((lat * Math.PI) / 180);
    let n = 0;
    for (let x = Math.floor(lng * 100 - km / (1.113 * c)); x <= Math.floor(lng * 100 + km / (1.113 * c)); x++)
      for (let y = Math.floor(lat * 100 - km / 1.113); y <= Math.floor(lat * 100 + km / 1.113); y++) {
        const dx = (x + 0.5 - lng * 100) * 1.113 * c, dy = (y + 0.5 - lat * 100) * 1.113;
        if (dx * dx + dy * dy <= km * km) n += pools.get(`${x},${y}`) ?? 0;
      }
    return n;
  };
  const ref = JSON.parse(readFileSync(path.join(__dirname, "wealth", "pool-reference.json"), "utf8")) as { perK: number; rel: number }[];
  const refP = ref.map((r) => Math.log10(r.perK + 0.1)).sort((a, b) => a - b);
  const refR = ref.map((r) => Math.log10(r.rel)).sort((a, b) => a - b);
  const below = (arr: number[], v: number) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < v) lo = m + 1; else hi = m; } return lo / arr.length; };

  const cache = path.join(os.homedir(), ".piltri-pipeline-cache", "work");
  const places = readFileSync(path.join(cache, "geonames", "cities1000.txt"), "utf8").split("\n").filter(Boolean).map((l) => l.split("\t")).map((c) => ({ id: c[0], name: c[1], lat: +c[4], lng: +c[5], cc: c[8] }));
  const tif = path.join(cache, "ghs-pop", "GHS_POP_E2025_GLOBE_R2023A_4326_30ss_V1_0.tif");
  const near = await sumWithinRadius(tif, places, 1.5, "near");
  const wide = await sumWithinRadius(tif, places, 40, "wide");

  const byCountry = new Map<string, number[]>();
  const raw = places.map((p, i) => {
    const w = lib.wealthAt(data, p.lat, p.lng);
    const bus = w.mass >= 20 && w.groups >= 3 ? w.v : null;
    let pool = 0;
    if (POOLS_RARE.has(p.cc)) {
      const nearPools = within(p.lat, p.lng, 1.5);
      if ((near[i] ?? 0) >= 1500 && nearPools >= 25) {
        const perK = (nearPools / Math.max(50, near[i] ?? 0)) * 1000;
        const base = (within(p.lat, p.lng, 40) / Math.max(500, wide[i] ?? 0)) * 1000;
        pool = Math.min(below(refP, Math.log10(perK + 0.1)), below(refR, Math.log10((perK + 0.05) / (base + 0.05))));
      }
    }
    if (bus != null) (byCountry.get(p.cc) ?? byCountry.set(p.cc, []).get(p.cc)!).push(bus);
    return { bus, pool };
  });
  for (const list of byCountry.values()) list.sort((a, b) => a - b);

  const out: Record<string, number> = {};
  places.forEach((p, i) => {
    const { bus, pool } = raw[i];
    const list = byCountry.get(p.cc);
    // Too few places with a figure to rank against: none for the country.
    const b = bus != null && list && list.length >= 20 ? below(list, bus) : 0;
    const s = Math.max(b, pool);
    if (s > 0) out[p.id] = Math.round(s * 100);
  });
  const file = path.join(__dirname, "..", "pipeline", "static", "place-wealth.json.gz");
  writeFileSync(file, gzipSync(JSON.stringify(out)));
  console.log(`${Object.keys(out).length} of ${places.length} places have a figure -> ${file}`);
}
main();
