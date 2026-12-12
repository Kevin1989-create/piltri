/**
 * Saves every World Bank series the site uses into
 * pipeline/static/worldbank-snapshot.json.gz - the copy the pipeline falls
 * back on when the World Bank fails mid-run. Run now and then:
 *   npx tsx scripts/build-worldbank-snapshot.ts
 */
import { writeFileSync } from "fs";
import path from "path";
import { gzipSync } from "zlib";
import { fetchAllIndicators } from "../pipeline/countries";

(async () => {
  const all = await fetchAllIndicators();
  for (const [key, byCountry] of Object.entries(all)) {
    const n = Object.keys(byCountry).length;
    if (n < 50) throw new Error(`${key}: only ${n} countries - not saving`);
    console.log(`${key}: ${n} countries`);
  }
  const file = path.join(__dirname, "..", "pipeline", "static", "worldbank-snapshot.json.gz");
  writeFileSync(file, gzipSync(JSON.stringify(all)));
  console.log(`saved ${file}`);
})();
