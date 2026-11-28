import { createWriteStream, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "fs";
import type { PhotoTuple } from "@/lib/placePhoto";
import path from "path";
import { once } from "events";
import { createGzip } from "zlib";
import { aggregateForCountry, CRITERIA, kindForScope } from "@/lib/advancedSearch/criteria";
import type { PlaceTable } from "@/lib/advancedSearch/engine";
import { computePiltriScore, normaliseWeights } from "@/lib/aggregation/scoring";
import { precomputeLeaderboards } from "@/lib/leaderboards";
import { DEFAULT_WEIGHT_PERCENTAGES, weightPercentagesToScores } from "@/lib/scoreWeights";
import {
  CITY_CHUNK_SIZE,
  CITY_FIELDS,
  cityChunk,
  cityIdFor,
  DATASET_SCHEMA_VERSION,
  encodeCity,
  normaliseSearchText,
  SEARCH_SPLIT_AT,
  SEARCH_TOP_PER_LETTER,
  searchKey,
  searchKey3,
  type AdvCountries,
  type AdvPlaces,
  type AdvScores,
  type BoundaryChunkFile,
  type CityRecord,
  type CountryRecord,
  type DatasetManifest,
  type DailyPick,
  type EncodedBoundary,
  type GalleryChunkFile,
  type InsideChunkFile,
  type NearbyChunkFile,
  type NearbyPoint,
  type SearchEntry,
} from "@/lib/dataset/schema";
import type { CityExploreData, CriterionValue, SectionScores } from "@/lib/types";
import { buildPoiTiles } from "./poiTiles";
import { log } from "./util";

/**
 * Writes a built dataset in the layout the site reads in the browser:
 *
 *   manifest.json            version, counts, chunk counts, tile list
 *   countries.json           every country's record (~20 KB compressed)
 *   cities/<CC>-<n>.json     city rows, ~250 per chunk (a city page = 1 chunk)
 *   bounds/<CC>-<n>.json     the same chunk's city outlines, for the map
 *   builtup/<CC>-<n>.json    built-up area outlines of its towns with none
 *   nearby/<CC>-<n>.json     its cities' nearest place of each kind, for the map
 *   inside/<CC>-<n>.json     its cities' places of each kind in the city (a Yes's map)
 *   search/<xx>.json         search-as-you-type index by a word's first 2 characters
 *   search/<x>.json          the 300 largest places per first letter (first keystroke)
 *   adv/scores.json          Advanced Search: every city's section scores
 *   adv/places.json          Advanced Search: names and positions (for results)
 *   adv/col/<key>.json       one per-city column per criterion that varies by city
 *   adv/countries.json       country-level criteria + country-scope roll-ups
 *   poi/<tile>.json          pin mode points, 5°x5° tiles
 *
 * plus bundle.json.gz - every file above in one download, which is what
 * the site's build step (scripts/sync-dataset.mjs) fetches.
 */

export interface DatasetToWrite {
  version: string;
  generatedAt: string;
  countries: Record<string, CountryRecord>;
  /** Largest first. */
  cities: { cc: string; record: CityRecord; data: CityExploreData }[];
  /** City outlines by city id (see pipeline/boundaries.ts). */
  bounds: Map<string, EncodedBoundary>;
  /** Built-up area outlines (pipeline/builtup.ts) of towns not in `bounds`. */
  builtUp: Map<string, EncodedBoundary>;
  /** Each city's nearest place of each NEARBY_KINDS kind. */
  nearby: Map<string, (NearbyPoint | NearbyPoint[] | 0)[]>;
  /** Each city's places of each INSIDE_KINDS kind in the city (none when
   *  absent: a dataset without them). */
  inside?: Map<string, (NearbyPoint[] | 0)[]>;
  /** Each city's photos when it has several (the first is its photo). */
  galleries?: Map<string, PhotoTuple[]>;
  poi: Parameters<typeof buildPoiTiles>[1];
  sources: Record<string, string>;
}

function writeJson(dir: string, rel: string, value: unknown) {
  const file = path.join(dir, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
}

const round4 = (v: number) => Math.round(v * 1e4) / 1e4;
const mean = (values: number[]) => (values.length ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)) : 0);

export async function writeDataset(outDir: string, ds: DatasetToWrite): Promise<DatasetManifest> {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  writeJson(outDir, "countries.json", ds.countries);

  // ---- City chunks ---------------------------------------------------------
  const byCountry = new Map<string, DatasetToWrite["cities"]>();
  for (const city of ds.cities) {
    if (!byCountry.has(city.cc)) byCountry.set(city.cc, []);
    byCountry.get(city.cc)!.push(city);
  }
  const countryCodes = [...byCountry.keys()].sort();
  const chunks: Record<string, number> = {};
  const boundaryChunks: string[] = [];
  const builtUpChunks: string[] = [];
  const nearbyChunks: string[] = [];
  const insideChunks: string[] = [];
  const galleryChunks: string[] = [];
  for (const cc of countryCodes) {
    const group = byCountry.get(cc)!;
    const count = Math.max(1, Math.ceil(group.length / CITY_CHUNK_SIZE));
    chunks[cc] = count;
    const files: CityRecord[][] = Array.from({ length: count }, () => []);
    for (const { record } of group) files[cityChunk(record.id, count)].push(record);
    files.forEach((records, n) => {
      writeJson(outDir, `cities/${cc}-${n}.json`, { rows: records.map(encodeCity) });
      // Outlines go in a parallel file, so a city page's data isn't
      // held up by them.
      const outlines: BoundaryChunkFile = {};
      for (const { id } of records) {
        const outline = ds.bounds.get(id);
        if (outline) outlines[id] = outline;
      }
      if (Object.keys(outlines).length) {
        writeJson(outDir, `bounds/${cc}-${n}.json`, outlines);
        boundaryChunks.push(`${cc}-${n}`);
      }
      const areas: BoundaryChunkFile = {};
      for (const { id } of records) {
        const area = ds.builtUp.get(id);
        if (area) areas[id] = area;
      }
      if (Object.keys(areas).length) {
        writeJson(outDir, `builtup/${cc}-${n}.json`, areas);
        builtUpChunks.push(`${cc}-${n}`);
      }
      const nearby: NearbyChunkFile = {};
      for (const { id } of records) {
        const row = ds.nearby.get(id);
        if (row) nearby[id] = row;
      }
      if (Object.keys(nearby).length) {
        writeJson(outDir, `nearby/${cc}-${n}.json`, nearby);
        nearbyChunks.push(`${cc}-${n}`);
      }
      // Loaded only when a city page shows one of these on its map.
      const inside: InsideChunkFile = {};
      for (const { id } of records) {
        const row = ds.inside?.get(id);
        if (row?.some(Boolean)) inside[id] = row;
      }
      if (Object.keys(inside).length) {
        writeJson(outDir, `inside/${cc}-${n}.json`, inside);
        insideChunks.push(`${cc}-${n}`);
      }
      // Loaded only when a city's photo is opened.
      const photos: GalleryChunkFile = {};
      for (const { id } of records) {
        const gallery = ds.galleries?.get(id);
        if (gallery) photos[id] = gallery;
      }
      if (Object.keys(photos).length) {
        writeJson(outDir, `photos/${cc}-${n}.json`, photos);
        galleryChunks.push(`${cc}-${n}`);
      }
    });
  }

  // ---- Search index --------------------------------------------------------
  const letters = new Map<string, SearchEntry[]>();
  const add = (key: string, entry: SearchEntry) => {
    if (!letters.has(key)) letters.set(key, []);
    letters.get(key)!.push(entry);
  };
  for (const { cc, record } of ds.cities) {
    const words = normaliseSearchText(record.name).split(" ").filter(Boolean);
    const entry: SearchEntry = [record.name, record.region, cc, round4(record.lat), round4(record.lng)];
    if (record.customId) entry.push(record.customId);
    for (const key of new Set(words.map(searchKey))) add(key, entry);
    for (const first of new Set(words.map((w) => w[0]))) {
      if ((letters.get(first)?.length ?? 0) < SEARCH_TOP_PER_LETTER) add(first, entry);
    }
  }
  // Large two-character files split by three characters (see SEARCH_SPLIT_AT).
  for (const [key, entries] of [...letters]) {
    if (key.length !== 2 || entries.length <= SEARCH_SPLIT_AT) continue;
    const kept: SearchEntry[] = [];
    for (const entry of entries) {
      const words = normaliseSearchText(entry[0]).split(" ").filter((w) => w && searchKey(w) === key);
      for (const key3 of new Set(words.filter((w) => w.length >= 3).map(searchKey3))) add(key3, entry);
      if (kept.length < SEARCH_TOP_PER_LETTER || words.some((w) => w.length < 3)) kept.push(entry);
    }
    letters.set(key, kept);
  }
  for (const [key, entries] of letters) writeJson(outDir, `search/${key}.json`, entries);

  // ---- Advanced Search -----------------------------------------------------
  const ordered = countryCodes.flatMap((cc) => byCountry.get(cc)!);
  const base: AdvScores = {
    countryCodes,
    countryCounts: countryCodes.map((cc) => byCountry.get(cc)!.length),
    economy: ordered.map((c) => c.data.sectionScores.economy),
    safetyStability: ordered.map((c) => c.data.sectionScores.safetyStability),
    climate: ordered.map((c) => c.data.sectionScores.climate),
    liveability: ordered.map((c) => c.data.sectionScores.liveability),
  };
  writeJson(outDir, "adv/scores.json", base);
  // ~100 m precision is plenty for result links and map markers.
  const round3 = (v: number) => Math.round(v * 1e3) / 1e3;
  const places: AdvPlaces = {
    name: ordered.map((c) => c.record.name),
    region: ordered.map((c) => c.record.region),
    lat: ordered.map((c) => round3(c.record.lat)),
    lng: ordered.map((c) => round3(c.record.lng)),
    customIds: Object.fromEntries(ordered.flatMap((c, i) => (c.record.customId ? [[i, c.record.customId]] : []))),
  };
  writeJson(outDir, "adv/places.json", places);

  const countries: AdvCountries = { countryLevel: {}, rollups: {} };
  const advCityColumns: string[] = [];
  const valuesByKey = new Map<string, CriterionValue[]>();
  for (const def of CRITERIA) {
    const values = ordered.map((c) => def.getCityValue(c.data));
    valuesByKey.set(def.key, values);
    if (def.fromScores) continue;
    // Stored once per country when every city in each country shares it.
    let offset = 0;
    let perCountry: Record<string, CriterionValue> | null = {};
    for (const [i, cc] of countryCodes.entries()) {
      const slice = values.slice(offset, offset + base.countryCounts[i]);
      offset += base.countryCounts[i];
      if (perCountry && slice.every((v) => v === slice[0])) perCountry[cc] = slice[0];
      else perCountry = null;
    }
    if (perCountry) {
      countries.countryLevel[def.key] = perCountry;
    } else {
      advCityColumns.push(def.key);
      writeJson(outDir, `adv/col/${def.key}.json`, values);
    }
  }
  let offset = 0;
  for (const [i, cc] of countryCodes.entries()) {
    const n = base.countryCounts[i];
    const range = ordered.slice(offset, offset + n);
    const values: Record<string, CriterionValue> = {};
    for (const def of CRITERIA) {
      values[def.key] = aggregateForCountry(valuesByKey.get(def.key)!.slice(offset, offset + n), def.kind, kindForScope(def, "country"));
    }
    countries.rollups[cc] = {
      citiesTracked: n,
      lat: round4(range.reduce((s, c) => s + c.record.lat, 0) / n),
      lng: round4(range.reduce((s, c) => s + c.record.lng, 0) / n),
      sectionScores: {
        economy: mean(range.map((c) => c.data.sectionScores.economy)),
        safetyStability: mean(range.map((c) => c.data.sectionScores.safetyStability)),
        climate: mean(range.map((c) => c.data.sectionScores.climate)),
        liveability: mean(range.map((c) => c.data.sectionScores.liveability)),
      },
      values,
    };
    offset += n;
  }
  writeJson(outDir, "adv/countries.json", countries);

  // ---- Leaderboards, at the default score settings ---------------------------
  // The same places the browser builds from the adv/ files (engine.ts
  // getPlaceTable), so the boards match what it would work out itself; the
  // page reads these instead of downloading every place's figures
  // (2026-11-07, owner: it took 2-3 s).
  const placeCc = countryCodes.flatMap((cc, i) => Array<string>(base.countryCounts[i]).fill(cc));
  const sectionsAt = (i: number): SectionScores => ({
    economy: base.economy[i],
    safetyStability: base.safetyStability[i],
    climate: base.climate[i],
    liveability: base.liveability[i],
  });
  const table: PlaceTable = {
    count: placeCc.length,
    cc: placeCc,
    name: places.name,
    region: places.region,
    lat: places.lat,
    lng: places.lng,
    id: (i) => places.customIds?.[i] ?? cityIdFor(places.name[i], placeCc[i]),
    sections: sectionsAt,
    piltri: (i, weights) => computePiltriScore(sectionsAt(i), weights),
    values: async () => () => null,
  };
  const column = (key: string) => {
    const values = valuesByKey.get(key);
    return values ? (i: number) => values[i] : () => null;
  };
  const leaderboards = precomputeLeaderboards({ table, weights: normaliseWeights(weightPercentagesToScores(DEFAULT_WEIGHT_PERCENTAGES)), col: column });
  for (const [region, file] of Object.entries(leaderboards)) writeJson(outDir, `leaderboards/${region}.json`, file);

  // ---- Places of the day (home page) ------------------------------------------
  // "Today, let's try" - hidden gems (2026-11-22, owner: "cities 75 and +,
  // which also are a bit special ... where we have the proper borders on the
  // map"): towns of 15,000 to 200,000 - real places, not the famous capitals
  // and metropolises - scoring 75+ by the default settings, with a photo,
  // their own border on the map (not a built-up area), and among the fifth
  // best covered. Not a district or suburb: nothing within 20 km of a larger
  // city, nor within 15 km of a bigger pick; not the capital. The best few
  // per country, so the days stay varied.
  const DAILY_POPULATION = { min: 15_000, max: 200_000 };
  const DAILY_MIN_SCORE = 75;
  const DAILY_PER_COUNTRY = 6;
  const defaultWeights = normaliseWeights(weightPercentagesToScores(DEFAULT_WEIGHT_PERCENTAGES));
  const filled = ordered.map((c) => CITY_FIELDS.filter((k) => c.record[k] != null).length);
  const wellCovered = [...filled].sort((a, b) => a - b)[Math.floor(filled.length * 0.8)];
  const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
    6371 * Math.hypot(((b.lng - a.lng) * Math.PI) / 180 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180), ((b.lat - a.lat) * Math.PI) / 180);
  // Any larger place within 8 km: a district (Graz's Eggenberg), not a town.
  const cellOf = (r: { lat: number; lng: number }) => `${Math.floor(r.lat * 10)},${Math.floor(r.lng * 10)}`;
  const cells = new Map<string, CityRecord[]>();
  for (const c of ordered) cells.set(cellOf(c.record), [...(cells.get(cellOf(c.record)) ?? []), c.record]);
  const hasLargerNear = (r: CityRecord) => {
    const [y, x] = [Math.floor(r.lat * 10), Math.floor(r.lng * 10)];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -2; dx <= 2; dx++)
        for (const o of cells.get(`${y + dy},${x + dx}`) ?? []) if ((o.population ?? 0) > (r.population ?? 0) && km(o, r) < 8) return true;
    return false;
  };
  const candidates = ordered.flatMap((c, i) => {
    const score = table.piltri(i, defaultWeights);
    const nearLarge = c.record.nearestLargeCityKm;
    const population = c.record.population ?? 0;
    const capital = ds.countries[c.cc]?.capital;
    return c.record.photo &&
      population >= DAILY_POPULATION.min &&
      population <= DAILY_POPULATION.max &&
      ds.bounds.has(c.record.id) &&
      !(capital && km(capital, c.record) < 5) &&
      !/\d/.test(c.record.name) &&
      (nearLarge == null || nearLarge >= 20) &&
      filled[i] >= wellCovered &&
      score >= DAILY_MIN_SCORE &&
      !hasLargerNear(c.record)
      ? [{ c, i, score }]
      : [];
  });
  const pickByCountry = new Map<string, { pick: DailyPick; score: number }[]>();
  for (const { c, i, score } of candidates) {
    const bigger = candidates.some((o) => o.c !== c && o.c.cc === c.cc && (o.c.record.population ?? 0) > (c.record.population ?? 0) && km(o.c.record, c.record) < 15);
    if (bigger) continue;
    const list = pickByCountry.get(c.cc) ?? [];
    const s = table.sections(i);
    const sections = [s.economy, s.safetyStability, s.climate, s.liveability].map((v) => Math.round(v));
    list.push({ pick: [c.record.name, table.id(i), c.cc, sections], score });
    pickByCountry.set(c.cc, list);
  }
  const picks = [...pickByCountry.values()].flatMap((list) => list.sort((a, b) => b.score - a.score).slice(0, DAILY_PER_COUNTRY).map((p) => p.pick));
  writeJson(outDir, "picks.json", picks);
  log("output", `places of the day: ${picks.length} in ${pickByCountry.size} countries`);

  // ---- Pin mode tiles --------------------------------------------------------
  const tiles = buildPoiTiles(path.join(outDir, "poi"), ds.poi);

  const manifest: DatasetManifest = {
    schemaVersion: DATASET_SCHEMA_VERSION,
    version: ds.version,
    generatedAt: ds.generatedAt,
    cityCount: ds.cities.length,
    countryCount: countryCodes.length,
    countryNames: Object.fromEntries(countryCodes.map((cc) => [cc, ds.countries[cc].name])),
    chunks,
    tiles,
    searchFiles: [...letters.keys()].sort(),
    advCityColumns,
    boundaryChunks,
    builtUpChunks,
    nearbyChunks,
    ...(ds.inside ? { insideChunks } : {}),
    ...(ds.galleries?.size ? { galleryChunks } : {}),
    leaderboards: true,
    picks: true,
    sources: ds.sources,
  };
  writeJson(outDir, "manifest.json", manifest);
  await writeBundle(outDir);
  log("output", `${chunks ? Object.values(chunks).reduce((a, b) => a + b, 0) : 0} city chunks, ${letters.size} search files, ${advCityColumns.length} Advanced Search columns, ${tiles.length} tiles`);
  return manifest;
}

function listFiles(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join("/")];
  });
}

/** Every file in one gzipped JSON map {"files": {path: contents}} - one
 *  download for the site build instead of thousands. Written as a stream,
 *  a file at a time: built as one string it outgrew the build's memory
 *  (2026-10-10). */
async function writeBundle(dir: string) {
  const target = path.join(dir, "bundle.json.gz");
  const gzip = createGzip({ level: 9 });
  const out = createWriteStream(target);
  gzip.pipe(out);
  const write = async (text: string) => {
    if (!gzip.write(text)) await once(gzip, "drain");
  };
  const rels = listFiles(dir).filter((rel) => rel !== "bundle.json.gz");
  await write('{"files":{');
  for (let i = 0; i < rels.length; i++) {
    await write(`${i ? "," : ""}${JSON.stringify(rels[i])}:${JSON.stringify(readFileSync(path.join(dir, rels[i]), "utf8"))}`);
  }
  await write("}}");
  gzip.end();
  await once(out, "finish");
  log("output", `bundle.json.gz: ${rels.length} files, ${(statSync(target).size / 1e6).toFixed(1)} MB`);
}
