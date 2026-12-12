/**
 * Each place's local affluence (2026-12-12, owner: wealth signals): a
 * percentile, 0-100, within its own country - built by hand with
 * scripts/build-place-wealth.ts into pipeline/static/place-wealth.json.gz,
 * keyed by GeoNames id. Wealth-linked businesses near the centre (private
 * banks, marinas, golf and polo clubs, private schools, luxury brands...),
 * plus private pools where pools are rare. About 1 place in 10 has enough
 * of them to rank; the rest have no figure.
 */

import { existsSync, readFileSync } from "fs";
import path from "path";
import { gunzipSync } from "zlib";

const FILE = path.join(__dirname, "..", "static", "place-wealth.json.gz");

export const PLACE_WEALTH_SOURCE =
  "Local affluence: wealth-linked businesses within about 2 km (Overture Maps places, CDLA Permissive 2.0) and private swimming pools (Overture Maps base water), ranked within each country";

let table: Record<string, number> | null = null;

export function getPlaceWealth(geonameId: number | string): number | null {
  if (!table) table = existsSync(FILE) ? (JSON.parse(gunzipSync(readFileSync(FILE)).toString("utf8")) as Record<string, number>) : {};
  return table[String(geonameId)] ?? null;
}

export const hasPlaceWealth = () => existsSync(FILE);
