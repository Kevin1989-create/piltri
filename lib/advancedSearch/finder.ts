import type { PlaceTable } from "@/lib/advancedSearch/engine";
import { manifest } from "@/lib/dataset/files";
import { regionOf, REGION_ORDER, type RegionKey } from "@/lib/regions";
import { formatDistanceKm, formatTemperature, type UnitPreferences } from "@/lib/unitPreferences";
import type { CriterionValue, SectionKey, SectionScores } from "@/lib/types";

/**
 * Advanced search (/search, redesigned 2026-10-11): a handful of plain
 * choices - where, how big, what climate, what's within reach, what it's
 * strong at, which language - instead of a min/max box for each of 60
 * criteria. Every choice is a chip; results update as you tap. Runs in the
 * browser over the same files as before (PlaceTable).
 */

type Column = (i: number) => CriterionValue;
type Col = (key: string) => Column;

const num = (v: CriterionValue) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const thousands = (n: number) => Math.round(n).toLocaleString("en-GB");

/* ---- Size, and the thresholds shared with the leaderboards
 *      (thresholds.ts). ---- */
import { BEACH_KM, ETERNAL_SPRING, MOUNTAINS_KM, SIZE_BANDS, SUNNY_HOURS, type SizeBand } from "./thresholds";
export { BEACH_KM, ETERNAL_SPRING, MOUNTAINS_KM, SIZE_BANDS, SUNNY_HOURS, type SizeBand };
const POPULATION = "demographics.population";

/* ---- Yes/no choices (climate and what's within reach). ---- */
export interface Toggle {
  key: string;
  label: string;
  hint: (prefs: UnitPreferences) => string;
  needs: string[];
  test: (col: Col, i: number) => boolean;
  /** The figure behind it, shown on each result - so you see why it
   *  matched (null: nothing worth showing, e.g. a plain Yes). */
  fact?: (col: Col, i: number, prefs: UnitPreferences) => string | null;
  /** Hidden when this other choice is available (its better replacement). */
  replacedBy?: string;
}

const atLeast = (key: string, min: number) => (col: Col, i: number) => {
  const v = num(col(key)(i));
  return v != null && v >= min;
};
const atMost = (key: string, max: number) => (col: Col, i: number) => {
  const v = num(col(key)(i));
  return v != null && v <= max;
};
const yes = (key: string) => (col: Col, i: number) => col(key)(i) === true;

const T_AVG = "climate.avgAnnualTemperatureC";
const T_HI = "climate.hottestMonthHighC";
const T_LO = "climate.coldestMonthLowC";
const SUN = "climate.avgAnnualSunshineHrs";
const RAIN = "climate.avgAnnualRainfallMm";
const SNOW = "climate.avgAnnualSnowfallCm";
const PM25 = "climate.avgAnnualPm25";
const WATER_STRESS = "climate.waterStressPct";
const GROUNDWATER = "climate.groundwaterTrendCmYr";

const rainText = (mm: number, prefs: UnitPreferences) =>
  prefs.distance === "imperial" ? `${Math.round(mm / 25.4)} in` : `${thousands(mm)} mm`;


export const CLIMATE: Toggle[] = [
  {
    key: "warm",
    label: "Warm",
    hint: (p) => `${formatTemperature(18, p)}+ on average`,
    needs: [T_AVG],
    test: atLeast(T_AVG, 18),
    fact: (col, i, p) => `${formatTemperature(num(col(T_AVG)(i)) ?? 0, p)} average`,
  },
  {
    key: "mildWinters",
    label: "Mild winters",
    hint: (p) => `nights above ${formatTemperature(5, p)}`,
    needs: [T_LO],
    test: atLeast(T_LO, 5),
    fact: (col, i, p) => `${formatTemperature(num(col(T_LO)(i)) ?? 0, p)} winter nights`,
  },
  {
    key: "mildSummers",
    label: "Mild summers",
    hint: (p) => `days under ${formatTemperature(30, p)}`,
    needs: [T_HI],
    test: atMost(T_HI, 30),
    fact: (col, i, p) => `${formatTemperature(num(col(T_HI)(i)) ?? 0, p)} summer days`,
  },
  {
    key: "eternalSpring",
    label: "Eternal spring",
    hint: (p) => `${formatTemperature(ETERNAL_SPRING.minLowC, p)} nights, ${formatTemperature(ETERNAL_SPRING.maxHighC, p)} days at most`,
    needs: [T_HI, T_LO],
    test: (col, i) => atMost(T_HI, ETERNAL_SPRING.maxHighC)(col, i) && atLeast(T_LO, ETERNAL_SPRING.minLowC)(col, i),
    fact: (col, i, p) => `${formatTemperature(num(col(T_LO)(i)) ?? 0, p)} to ${formatTemperature(num(col(T_HI)(i)) ?? 0, p)}`,
  },
  {
    key: "sunny",
    label: "Sunny",
    hint: () => `${thousands(SUNNY_HOURS)}+ hours of sun`,
    needs: [SUN],
    test: atLeast(SUN, SUNNY_HOURS),
    fact: (col, i) => `${thousands(num(col(SUN)(i)) ?? 0)} h of sun`,
  },
  {
    key: "dry",
    label: "Dry",
    hint: (p) => `under ${rainText(600, p)} of rain`,
    needs: [RAIN],
    test: atMost(RAIN, 600),
    fact: (col, i, p) => `${rainText(num(col(RAIN)(i)) ?? 0, p)} of rain`,
  },
  {
    key: "noSnow",
    label: "Little snow",
    hint: (p) => (p.distance === "imperial" ? "under 2 in a year" : "under 5 cm a year"),
    needs: [SNOW],
    test: atMost(SNOW, 5),
  },
  {
    key: "cleanAir",
    label: "Clean air",
    hint: () => "PM2.5 under 10 µg/m³",
    needs: [PM25],
    test: atMost(PM25, 10),
    fact: (col, i) => `PM2.5 ${(num(col(PM25)(i)) ?? 0).toFixed(1)}`,
  },
  {
    // WRI's low and low-medium water stress, groundwater not falling fast
    // (both for the river basin - 2026-11-07).
    key: "water",
    label: "Plenty of water",
    hint: () => "under 20% of the river basin's water used",
    needs: [WATER_STRESS, GROUNDWATER],
    test: (col, i) => atLeast(WATER_STRESS, 0)(col, i) && atMost(WATER_STRESS, 19.9)(col, i) && atMost(GROUNDWATER, 2)(col, i),
    fact: (col, i) => `${Math.round(num(col(WATER_STRESS)(i)) ?? 0)}% of its water used`,
  },
];

const distanceFact = (key: string, what: string) => (col: Col, i: number, p: UnitPreferences) => {
  const km = num(col(key)(i));
  if (km == null) return null;
  return km < 0.1 ? `${what} on the doorstep` : `${what} ${formatDistanceKm(km, p)}`;
};
const BEACH = "liveability.distanceToBeachKm";
const LAKE_BEACH = "liveability.distanceToLakeBeachKm";
const MOUNTAIN = "liveability.distanceToMountainKm";
const FOREST = "liveability.distanceToForestKm";
const BROADBAND = "liveability.broadbandDownloadMbps";

/** Datasets from 2026-10-29 count a station, school... "in the city or
 *  within 1 km of it" (lib/dataset/assemble.ts) - the only ones with a
 *  hospital column; before, within `km` of the centre. */
const inCity = () => manifest.advCityColumns.includes("liveability.hasHospital");
const inCityOr = (km: number) => (p: UnitPreferences) => (inCity() ? "in the city" : `within ${formatDistanceKm(km, p)}`);

export const NEARBY: Toggle[] = [
  {
    key: "beach",
    label: "Beach",
    hint: (p) => `within ${formatDistanceKm(BEACH_KM, p)}`,
    needs: [BEACH],
    test: atMost(BEACH, BEACH_KM),
    fact: distanceFact(BEACH, "Beach"),
  },
  {
    key: "lakeBeach",
    label: "Lake beach",
    hint: (p) => `within ${formatDistanceKm(10, p)}`,
    needs: [LAKE_BEACH],
    test: atMost(LAKE_BEACH, 10),
    fact: distanceFact(LAKE_BEACH, "Lake beach"),
  },
  {
    key: "mountains",
    label: "Mountains",
    hint: (p) => `within ${formatDistanceKm(MOUNTAINS_KM, p)}`,
    needs: [MOUNTAIN],
    test: atMost(MOUNTAIN, MOUNTAINS_KM),
    fact: distanceFact(MOUNTAIN, "Mountains"),
  },
  {
    key: "forest",
    label: "Forest",
    hint: (p) => `within ${formatDistanceKm(5, p)}`,
    needs: [FOREST],
    test: atMost(FOREST, 5),
    fact: distanceFact(FOREST, "Forest"),
  },
  {
    key: "intlAirport",
    label: "International airport",
    hint: (p) => `within ${formatDistanceKm(60, p)}`,
    needs: ["liveability.distanceToIntlAirportKm"],
    test: atMost("liveability.distanceToIntlAirportKm", 60),
    fact: distanceFact("liveability.distanceToIntlAirportKm", "Airport"),
  },
  {
    key: "airport",
    label: "Airport",
    hint: (p) => `within ${formatDistanceKm(40, p)}`,
    needs: ["liveability.hasAirport"],
    test: yes("liveability.hasAirport"),
    replacedBy: "intlAirport",
  },
  { key: "train", label: "Train station", hint: inCityOr(5), needs: ["liveability.hasTrainStation"], test: yes("liveability.hasTrainStation") },
  { key: "metro", label: "Metro", hint: inCityOr(5), needs: ["liveability.hasSubway"], test: yes("liveability.hasSubway") },
  { key: "tram", label: "Tram", hint: inCityOr(5), needs: ["liveability.hasTramway"], test: yes("liveability.hasTramway") },
  { key: "port", label: "Port / ferry", hint: inCityOr(10), needs: ["liveability.hasPort"], test: yes("liveability.hasPort") },
  { key: "university", label: "University", hint: inCityOr(5), needs: ["liveability.hasUniversity"], test: yes("liveability.hasUniversity") },
  { key: "school", label: "School", hint: inCityOr(5), needs: ["liveability.hasSchool"], test: yes("liveability.hasSchool") },
  { key: "nursery", label: "Nursery", hint: inCityOr(5), needs: ["liveability.hasNursery"], test: yes("liveability.hasNursery") },
  { key: "careHome", label: "Care home", hint: inCityOr(5), needs: ["liveability.hasCareHome"], test: yes("liveability.hasCareHome") },
  { key: "hospital", label: "Hospital", hint: inCityOr(5), needs: ["liveability.hasHospital"], test: yes("liveability.hasHospital") },
  {
    key: "fastInternet",
    label: "Fast internet",
    hint: () => "100 Mbps+ broadband",
    needs: [BROADBAND],
    test: atLeast(BROADBAND, 100),
    fact: (col, i) => `${Math.round(num(col(BROADBAND)(i)) ?? 0)} Mbps`,
  },
];

/* ---- Limits (2026-12-01, owner: "a line where the user can drag left or
 *      right to increase or decrease the max value"): the choices with a
 *      figure behind them take a limit of the person's own, set with a
 *      slider - their old fixed value by default. ---- */
export interface Range {
  column: string;
  /** "max": at most the limit (a distance, rain); "min": at least it. */
  dir: "max" | "min";
  min: number;
  max: number;
  step: number;
  def: number;
  /** The limit in the person's units ("25 km", "20°C", "2,500 h"). */
  show: (v: number, prefs: UnitPreferences) => string;
}
const km = (v: number, p: UnitPreferences) => formatDistanceKm(v, p);
const temp = (v: number, p: UnitPreferences) => formatTemperature(v, p);
export const RANGES: Record<string, Range> = {
  warm: { column: T_AVG, dir: "min", min: 8, max: 28, step: 1, def: 18, show: temp },
  mildWinters: { column: T_LO, dir: "min", min: -15, max: 20, step: 1, def: 5, show: temp },
  mildSummers: { column: T_HI, dir: "max", min: 18, max: 40, step: 1, def: 30, show: temp },
  sunny: { column: SUN, dir: "min", min: 1200, max: 3800, step: 100, def: SUNNY_HOURS, show: (v) => `${thousands(v)} h` },
  dry: { column: RAIN, dir: "max", min: 100, max: 2000, step: 50, def: 600, show: rainText },
  noSnow: { column: SNOW, dir: "max", min: 0, max: 100, step: 5, def: 5, show: (v, p) => (p.distance === "imperial" ? `${Math.round(v / 2.54)} in` : `${v} cm`) },
  cleanAir: { column: PM25, dir: "max", min: 5, max: 35, step: 1, def: 10, show: (v) => `${v} µg/m³ of PM2.5` },
  beach: { column: BEACH, dir: "max", min: 1, max: 100, step: 1, def: BEACH_KM, show: km },
  lakeBeach: { column: LAKE_BEACH, dir: "max", min: 1, max: 60, step: 1, def: 10, show: km },
  mountains: { column: MOUNTAIN, dir: "max", min: 5, max: 150, step: 5, def: MOUNTAINS_KM, show: km },
  forest: { column: FOREST, dir: "max", min: 1, max: 50, step: 1, def: 5, show: km },
  intlAirport: { column: "liveability.distanceToIntlAirportKm", dir: "max", min: 10, max: 250, step: 5, def: 60, show: km },
  fastInternet: { column: BROADBAND, dir: "min", min: 10, max: 500, step: 10, def: 100, show: (v) => `${v} Mbps` },
};
/** The limit in force: the person's, or the default. */
export const limitOf = (key: string, s: Pick<FinderState, "limits">) => s.limits[key] ?? RANGES[key]?.def;
/** What a choice means with its limit: "within 25 km", "20°C or more". */
export function rangeText(key: string, v: number, prefs: UnitPreferences): string {
  const r = RANGES[key];
  if (r.column === T_AVG || r.column === T_LO || r.column === SUN || r.column === BROADBAND) return `${r.show(v, prefs)} or more`;
  if (r.column === T_HI || r.column === RAIN || r.column === SNOW || r.column === PM25) return `${r.show(v, prefs)} at most`;
  return `within ${r.show(v, prefs)}`;
}
function passes(t: Toggle, col: Col, i: number, s: Pick<FinderState, "limits">): boolean {
  const r = RANGES[t.key];
  if (!r) return t.test(col, i);
  const v = num(col(r.column)(i));
  const limit = limitOf(t.key, s)!;
  return v != null && (r.dir === "max" ? v <= limit : v >= limit);
}

/** A choice is offered only when the dataset has its figures (a figure
 *  added later reaches the site with the next data refresh). */
const hasColumns = (t: Toggle) => t.needs.every((key) => manifest.advCityColumns.includes(key));
export const available = (t: Toggle): boolean => {
  if (!hasColumns(t)) return false;
  const better = t.replacedBy ? NEARBY.find((n) => n.key === t.replacedBy) : undefined;
  return !(better && hasColumns(better));
};

/* ---- Strong in: a section scoring 70+ (green on the city page). ---- */
export const STRONG_MIN = 70;
export const STRONG: { key: string; section: SectionKey }[] = [
  { key: "safety", section: "safetyStability" },
  { key: "economy", section: "economy" },
  { key: "environment", section: "climate" },
  { key: "life", section: "liveability" },
];

/* ---- Official language: the most widely official ones. ---- */
export const LANGUAGES = ["English", "Spanish", "French", "Portuguese", "German", "Italian", "Dutch", "Arabic", "Chinese", "Russian"];

/* ---- Sort: the scores, and the leaderboards' figures (2026-11-06,
 *      owner: "align"). ---- */
export type SortKey = "match" | "safety" | "economy" | "environment" | "life" | "sun" | "air" | "internet" | "biggest" | "smallest";
export const SORTS: { key: SortKey; label: string }[] = [
  { key: "match", label: "Piltri score" },
  { key: "safety", label: "Safety" },
  { key: "economy", label: "Economy" },
  { key: "environment", label: "Environment" },
  { key: "life", label: "Quality of Life" },
  { key: "sun", label: "Sunniest" },
  { key: "air", label: "Cleanest air" },
  { key: "internet", label: "Fastest internet" },
  { key: "biggest", label: "Biggest first" },
  { key: "smallest", label: "Smallest first" },
];
/** The figure a sort reads, and whether lower is better. */
const SORT_FIGURE: Partial<Record<SortKey, { column: string; lowerIsBetter?: boolean }>> = {
  sun: { column: SUN },
  air: { column: PM25, lowerIsBetter: true },
  internet: { column: BROADBAND },
};

/** Results as a list or on a map - cities only (2026-11-07, owner: the
 *  per-country count is gone; "Add a country" narrows to one). */
export type View = "list" | "map";

export interface FinderState {
  regions: RegionKey[];
  countries: string[];
  sizes: SizeBand[];
  climate: string[];
  nearby: string[];
  strong: string[];
  languages: string[];
  /** The limits set with the sliders (RANGES), where not the default. */
  limits: Record<string, number>;
  sort: SortKey;
  view: View;
}

export const EMPTY_STATE: FinderState = {
  regions: [],
  countries: [],
  sizes: [],
  climate: [],
  nearby: [],
  strong: [],
  languages: [],
  limits: {},
  sort: "match",
  view: "list",
};

export function activeFilterCount(s: FinderState): number {
  return s.regions.length + s.countries.length + s.sizes.length + s.climate.length + s.nearby.length + s.strong.length + s.languages.length;
}

/* ---- Address: every choice is in the URL, so a search can be shared or
 *      bookmarked: /search?region=europe&near=beach,train&sort=safety ---- */
const list = (params: URLSearchParams, name: string) => (params.get(name) ?? "").split(",").filter(Boolean);
const only = <T extends string>(values: string[], allowed: readonly T[]) => values.filter((v): v is T => allowed.includes(v as T));

export function readFinderState(params: URLSearchParams): FinderState {
  const sort = params.get("sort");
  const view = params.get("view");
  return {
    regions: only(list(params, "region"), REGION_ORDER),
    countries: list(params, "country").map((c) => c.toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c)),
    sizes: only(list(params, "size"), SIZE_BANDS.map((b) => b.key)),
    climate: only(list(params, "climate"), CLIMATE.map((t) => t.key)),
    nearby: only(list(params, "near"), NEARBY.map((t) => t.key)),
    strong: only(list(params, "strong"), STRONG.map((s) => s.key)),
    languages: only(list(params, "lang"), LANGUAGES),
    // "lim=beach:25,warm:20"
    limits: Object.fromEntries(
      list(params, "lim")
        .map((x) => x.split(":"))
        .filter(([key, v]) => RANGES[key] && Number.isFinite(Number(v)))
        .map(([key, v]) => [key, Math.min(RANGES[key].max, Math.max(RANGES[key].min, Number(v)))])
    ),
    sort: SORTS.some((s) => s.key === sort) ? (sort as SortKey) : "match",
    view: view === "map" ? "map" : "list",
  };
}

export function finderQuery(s: FinderState, from: string | null): string {
  const qs = new URLSearchParams();
  if (from) qs.set("from", from);
  const put = (name: string, values: string[]) => values.length && qs.set(name, values.join(","));
  put("region", s.regions);
  put("country", s.countries);
  put("size", s.sizes);
  put("climate", s.climate);
  put("near", s.nearby);
  put("strong", s.strong);
  put("lang", s.languages);
  put(
    "lim",
    Object.entries(s.limits)
      .filter(([key, v]) => RANGES[key] && v !== RANGES[key].def)
      .map(([key, v]) => `${key}:${v}`)
  );
  if (s.sort !== "match") qs.set("sort", s.sort);
  if (s.view !== "list") qs.set("view", s.view);
  return qs.toString().replace(/%2C/g, ",").replace(/%3A/g, ":");
}

/** The criterion columns a state needs loaded (population always: size
 *  and sort read it; a figure's sort, its figure). */
export function columnsFor(s: FinderState): string[] {
  const toggles = [...CLIMATE.filter((t) => s.climate.includes(t.key)), ...NEARBY.filter((t) => s.nearby.includes(t.key))];
  const sortFigure = SORT_FIGURE[s.sort]?.column;
  return [...new Set([POPULATION, ...toggles.flatMap((t) => t.needs), ...(sortFigure ? [sortFigure] : [])])];
}

export interface FinderResult {
  /** Matching places, best first. */
  indices: number[];
  /** One per neighbourhood (groupNearby): the best of each, best first. */
  heads: number[];
  /** Head -> how many other matches it stands for. */
  nearby: Map<number, number>;
}

const SECTION_OF: Record<string, SectionKey> = { safety: "safetyStability", economy: "economy", environment: "climate", life: "liveability" };

export function runFinder(
  table: PlaceTable,
  col: Col,
  languagesOf: Record<string, string[]>,
  weights: SectionScores,
  s: FinderState
): FinderResult {
  const population = col(POPULATION);
  const toggles = [...CLIMATE.filter((t) => s.climate.includes(t.key)), ...NEARBY.filter((t) => s.nearby.includes(t.key))];
  const sizes = SIZE_BANDS.filter((b) => s.sizes.includes(b.key));
  const strong = s.strong.map((k) => SECTION_OF[k]);
  const regions = new Set<string>(s.regions);
  const countries = new Set(s.countries);
  // Language, per country (cheaper than per place).
  const speaks = new Map<string, boolean>();
  const speaksIn = (cc: string) => {
    let ok = speaks.get(cc);
    if (ok == null) {
      const langs = languagesOf[cc] ?? [];
      ok = s.languages.some((l) => langs.includes(l));
      speaks.set(cc, ok);
    }
    return ok;
  };

  const matches: number[] = [];
  for (let i = 0; i < table.count; i++) {
    const cc = table.cc[i];
    // Where: any of the regions or countries picked (Europe + Japan).
    if ((regions.size || countries.size) && !countries.has(cc) && !regions.has(regionOf(cc) ?? "")) continue;
    if (s.languages.length && !speaksIn(cc)) continue;
    if (sizes.length) {
      const k = num(population(i));
      if (k == null || !sizes.some((b) => b.test(k))) continue;
    }
    if (strong.length) {
      const sections = table.sections(i);
      if (!strong.every((key) => sections[key] >= STRONG_MIN)) continue;
    }
    if (!toggles.every((t) => passes(t, col, i, s))) continue;
    matches.push(i);
  }

  const pop = (i: number) => num(population(i)) ?? 0;
  const piltri = new Map<number, number>();
  const score = (i: number) => {
    let v = piltri.get(i);
    if (v == null) piltri.set(i, (v = table.piltri(i, weights)));
    return v;
  };
  // A figure's sort: places without it last.
  const figure = SORT_FIGURE[s.sort];
  const figureKey = (i: number) => {
    const v = figure ? num(col(figure.column)(i)) : null;
    return v == null ? -Infinity : figure?.lowerIsBetter ? -v : v;
  };
  const key: (i: number) => number =
    s.sort === "biggest"
      ? pop
      : s.sort === "smallest"
        ? (i) => -pop(i)
        : s.sort === "match"
          ? score
          : figure
            ? figureKey
            : (i) => table.sections(i)[SECTION_OF[s.sort]];
  matches.sort((a, b) => key(b) - key(a) || pop(b) - pop(a));

  // Sorted by a score, a bigger place within a point of its neighbourhood's
  // best stands for it (Monaco, not its quarter Fontvieille).
  const tolerance = s.sort === "biggest" || s.sort === "smallest" ? 0 : 1;
  return { indices: matches, ...groupNearby(table, matches, key, pop, tolerance) };
}

/** Places this close to a better match are folded into it: GeoNames lists
 *  the quarters of many cities as places of their own (Monaco's ten, the
 *  estates of Singapore), and a list of them all hides everything else. */
export const GROUP_KM = 10;

/** Walks the sorted matches keeping the first in each neighbourhood - or
 *  the biggest of its neighbours scoring within `tolerance` of it. A grid
 *  of ~GROUP_KM cells (x scaled by latitude) makes it one pass, not a
 *  comparison with every kept place. */
function groupNearby(
  table: PlaceTable,
  sorted: number[],
  key: (i: number) => number,
  pop: (i: number) => number,
  tolerance: number
): { heads: number[]; nearby: Map<number, number> } {
  const shownFor = new Map<number, number>();
  const cellDeg = GROUP_KM / 111;
  const cells = new Map<string, number[]>();
  const heads: number[] = [];
  const nearby = new Map<number, number>();
  const xy = (i: number) => {
    const lat = table.lat[i];
    return { x: table.lng[i] * Math.cos((lat * Math.PI) / 180), y: lat };
  };
  for (const i of sorted) {
    const { x, y } = xy(i);
    const cx = Math.floor(x / cellDeg);
    const cy = Math.floor(y / cellDeg);
    let head: number | null = null;
    search: for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const h of cells.get(`${cx + dx},${cy + dy}`) ?? []) {
          const p = xy(h);
          if (Math.hypot(p.x - x, p.y - y) * 111 < GROUP_KM) {
            head = h;
            break search;
          }
        }
      }
    }
    if (head != null) {
      nearby.set(head, (nearby.get(head) ?? 0) + 1);
      const shown = shownFor.get(head) ?? head;
      if (tolerance > 0 && key(i) >= key(head) - tolerance && pop(i) > pop(shown)) shownFor.set(head, i);
      continue;
    }
    heads.push(i);
    const cell = `${cx},${cy}`;
    const list = cells.get(cell);
    if (list) list.push(i);
    else cells.set(cell, [i]);
  }
  if (!shownFor.size) return { heads, nearby };
  const swapped = new Map<number, number>();
  for (const [head, n] of nearby) swapped.set(shownFor.get(head) ?? head, n);
  return { heads: heads.map((h) => shownFor.get(h) ?? h), nearby: swapped };
}

/** The figures behind the active choices, for one result (at most 3). */
export function factsFor(col: Col, i: number, s: FinderState, prefs: UnitPreferences): string[] {
  const out: string[] = [];
  for (const t of [...CLIMATE, ...NEARBY]) {
    if (!t.fact || !(s.climate.includes(t.key) || s.nearby.includes(t.key))) continue;
    const fact = t.fact(col, i, prefs);
    if (fact) out.push(fact);
    if (out.length === 3) break;
  }
  return out;
}
