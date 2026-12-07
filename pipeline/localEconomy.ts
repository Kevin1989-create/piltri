import { spawn } from "child_process";
import { createReadStream, readFileSync } from "fs";
import { createInterface } from "readline";
import path from "path";
import { DuckDBInstance } from "@duckdb/node-api";
import { haversineKm } from "@/lib/geo";
import { decodeBoundary, type EncodedBoundary } from "@/lib/dataset/schema";
import { englandWalesNeighbourhoods, inside, neighbourhoodsInside } from "./crime";
import { cached, downloadOnce, fetchWithRetry, isolated, log, pointsKey, unzipOnce, WORK_DIR } from "./util";

/**
 * Is the local economy thriving? (2026-11-22, owner: "a succession of
 * elements which would help us flagging whether the economy is thriving in
 * the city or not"). Country by country from each one's official open
 * figures, like recorded crime - never estimated; where a town has no figure
 * of its own, the closest area that has one, named as such.
 *
 *   - Unemployment rate, %, beside the country's.
 *   - Median household income, beside the country's (% of it).
 *   - New businesses a year per 1,000 residents, beside the country's
 *     (2026-11-29): where people start things.
 */

export interface LocalEconomy {
  unemploymentPct: number | null;
  unemploymentNationalPct: number | null;
  unemploymentYear: string | null;
  /** The area of the figure when it isn't the town itself. */
  unemploymentArea: string | null;
  incomeMedian: number | null;
  incomeVsNationalPct: number | null;
  incomeYear: string | null;
  incomeArea: string | null;
  /** The share of residents in poverty, %, beside the country's. */
  povertyPct?: number | null;
  povertyNationalPct?: number | null;
  povertyYear?: string | null;
  povertyArea?: string | null;
  /** Businesses created in a year per 1,000 residents, beside the country's. */
  newBusinessesPer1k?: number | null;
  newBusinessesNationalPer1k?: number | null;
  newBusinessesYear?: string | null;
  newBusinessesArea?: string | null;
  /** Whose figures (lib/dataset/schema.ts ECONOMY_SOURCES). */
  source: string | null;
}

const EMPTY: LocalEconomy = {
  unemploymentPct: null,
  unemploymentNationalPct: null,
  unemploymentYear: null,
  unemploymentArea: null,
  incomeMedian: null,
  incomeVsNationalPct: null,
  incomeYear: null,
  incomeArea: null,
  povertyPct: null,
  povertyNationalPct: null,
  povertyYear: null,
  povertyArea: null,
  source: null,
};

// ---- United States ---------------------------------------------------------

/**
 * Unemployment: the Bureau of Labor Statistics' Local Area Unemployment
 * Statistics, the latest full year's average, for every city of 25,000+
 * and every county (public domain). Income: the Census Bureau's American
 * Community Survey, 5-year estimates, median household income of every
 * place and county (table B19013, public domain). A town is the Census
 * place of its name nearest to it (the Census gazetteer); otherwise its
 * county's figures.
 */
const BLS = "https://download.bls.gov/pub/time.series/la";
/** BLS asks automated downloads to say who they are. */
const BLS_HEADERS = { "User-Agent": "PiltriDataBuilder/1.0 (https://www.piltri.me)" };
const ACS_YEARS = [2025, 2024, 2023];

const usPlain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\bst\.? /g, "saint ")
    .replace(/\bft\.? /g, "fort ")
    .replace(/\bmt\.? /g, "mount ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** "Knoxville city" -> "knoxville"; the Census's legal descriptions away. */
const placeName = (s: string) =>
  usPlain(s.replace(/ (city|town|village|borough|CDP|municipality|city and borough|unified government|consolidated government|metropolitan government|urban county|zona urbana|comunidad)( \(balance\))?$/i, ""));

/** Series id -> the latest year's annual average (period M13), for the
 *  series ending in one of `measures` (03 rate, 04 unemployed, 06 labour force). */
async function blsAnnual(file: string, measures = ["03"]): Promise<Map<string, { year: number; value: number }>> {
  const local = await downloadOnce(`${BLS}/${file}`, `bls/${file}.txt`);
  const out = new Map<string, { year: number; value: number }>();
  for (const line of readFileSync(local, "utf8").split("\n")) {
    const [id, year, period, value] = line.split("\t").map((s) => s.trim());
    if (period !== "M13" || !measures.includes(id?.slice(-2) ?? "")) continue;
    const v = Number(value);
    const y = Number(year);
    if (!Number.isFinite(v)) continue;
    const prev = out.get(id);
    if (!prev || y > prev.year) out.set(id, { year: y, value: v });
  }
  return out;
}

async function acsMedianIncome(): Promise<{ year: number; byGeo: Map<string, number> } | null> {
  for (const year of ACS_YEARS) {
    try {
      const file = await downloadOnce(`https://www2.census.gov/programs-surveys/acs/summary_file/${year}/table-based-SF/data/5YRData/acsdt5y${year}-b19013.dat`, `acs/acsdt5y${year}-b19013.dat`);
      const byGeo = new Map<string, number>();
      for (const line of readFileSync(file, "utf8").split("\n").slice(1)) {
        const [geo, value] = line.split("|");
        const v = Number(value);
        if (geo && v > 0) byGeo.set(geo, v);
      }
      return { year, byGeo };
    } catch {
      // Not out yet: the year before.
    }
  }
  return null;
}

/** ACS 5-year table B17001: people whose poverty status is known, and those below the line, by Census geography. */
async function acsPoverty(year: number): Promise<Map<string, number> | null> {
  try {
    const file = await downloadOnce(`https://www2.census.gov/programs-surveys/acs/summary_file/${year}/table-based-SF/data/5YRData/acsdt5y${year}-b17001.dat`, `acs/acsdt5y${year}-b17001.dat`);
    const lines = readFileSync(file, "utf8").split("\n");
    const header = lines[0].split("|");
    const [all, below] = [header.indexOf("B17001_E001"), header.indexOf("B17001_E002")];
    const share = new Map<string, number>();
    for (const line of lines.slice(1)) {
      const c = line.split("|");
      const n = Number(c[all]);
      if (c[0] && n >= 100) share.set(c[0], Math.round((Number(c[below]) / n) * 1000) / 10);
    }
    return share;
  } catch {
    return null;
  }
}

async function loadUnitedStates() {
  const gazZip = await downloadOnce("https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_place_national.zip", "census-gaz-place-2024.zip");
  const gazDir = path.join(WORK_DIR, "census-gaz-2024");
  unzipOnce(gazZip, gazDir, "2024_Gaz_place_national.txt");
  const cities = await blsAnnual("la.data.65.City");
  const counties = await blsAnnual("la.data.64.County", ["03", "04", "06"]);
  const income = await acsMedianIncome();
  const poverty = income ? await acsPoverty(income.year) : null;
  return cached(`economy-us-v3-${[...cities.values()][0]?.year}-${income?.year}`, async () => {
    // Census places by state: name, code, point.
    const places: Record<string, { name: string; geoid: string; lat: number; lng: number }[]> = {};
    for (const line of readFileSync(path.join(gazDir, "2024_Gaz_place_national.txt"), "utf8").split("\n").slice(1)) {
      const c = line.split("\t").map((s) => s.trim());
      if (!c[1]) continue;
      (places[c[0]] ??= []).push({ name: placeName(c[3]), geoid: c[1], lat: Number(c[10]), lng: Number(c[11]) });
    }
    // The nation's: every county's unemployed over every county's labour force, the same year.
    const year = Math.max(...[...counties.values()].map((v) => v.year));
    let unemployed = 0;
    let labourForce = 0;
    for (const [id, v] of counties) {
      if (v.year !== year) continue;
      if (id.endsWith("04")) unemployed += v.value;
      else if (id.endsWith("06")) labourForce += v.value;
    }
    const national = labourForce ? { year, value: Math.round((unemployed / labourForce) * 1000) / 10 } : null;
    return {
      places,
      cityRate: Object.fromEntries([...cities].map(([id, v]) => [id.slice(5, 12), v])),
      countyRate: Object.fromEntries([...counties].filter(([id]) => id.endsWith("03")).map(([id, v]) => [id.slice(5, 10), v])),
      nationalRate: national,
      income: income ? { year: income.year, byGeo: Object.fromEntries(income.byGeo) } : null,
      poverty: poverty ? Object.fromEntries([...poverty].filter(([geo]) => /^(1600000US|0500000US|0100000US)/.test(geo))) : null,
    };
  });
}

/**
 * New businesses: the Census Bureau's Business Formation Statistics - new
 * business applications (for an Employer Identification Number) of the
 * latest year, by county - over the county's population estimate of that
 * year (public domain). By county only, so every town has its county's.
 */
const BFS_COUNTY = "https://www.census.gov/econ/bfs/xlsx/bfs_county_apps_annual.xlsx";
const BFS_YEAR = 2025;
const POPEST = `https://www2.census.gov/programs-surveys/popest/datasets/2020-${BFS_YEAR}/counties/totals/co-est${BFS_YEAR}-alldata.csv`;

async function loadUsCreations() {
  return cached(`economy-us-creations-v2-${BFS_YEAR}`, async () => {
    const xlsx = (await downloadOnce(BFS_COUNTY, `census/bfs-county-apps-${BFS_YEAR}.xlsx`)).split(path.sep).join("/");
    const con = await (await DuckDBInstance.create(":memory:")).connect();
    await con.run("INSTALL excel; LOAD excel;");
    // The sheet's header is on its third row.
    const rows = (await con.runAndReadAll(`SELECT * FROM read_xlsx('${xlsx}', all_varchar=true, header=false, range='A3:AZ5000')`)).getRowsJS() as (string | null)[][];
    const column = rows[0].indexOf(`BA${BFS_YEAR}`);
    if (column < 0) throw new Error(`BFS: no BA${BFS_YEAR} column`);
    const applications: Record<string, number> = {};
    for (const r of rows.slice(1)) if (r[2] && /^\d{5}$/.test(r[2]) && r[column] != null && r[column] !== "") applications[r[2]] = Number(r[column]);
    const residents: Record<string, number> = {};
    const lines = readFileSync(await downloadOnce(POPEST, `census/co-est${BFS_YEAR}-alldata.csv`), "latin1").split(/\r?\n/);
    const head = lines[0].split(",");
    const at = { level: head.indexOf("SUMLEV"), state: head.indexOf("STATE"), county: head.indexOf("COUNTY"), pop: head.indexOf(`POPESTIMATE${BFS_YEAR}`) };
    for (const line of lines.slice(1)) {
      const c = line.split(",");
      if (c[at.level] === "050") residents[`${c[at.state]}${c[at.county]}`] = Number(c[at.pop]);
    }
    const per1k: Record<string, number> = {};
    let nationApps = 0;
    let nationResidents = 0;
    for (const [fips, n] of Object.entries(applications)) {
      const people = residents[fips];
      if (!people) continue;
      nationApps += n;
      nationResidents += people;
      if (people >= 500) per1k[fips] = Math.round((n / people) * 10000) / 10;
    }
    // New York City is five counties (its boroughs): theirs together.
    const nyc = ["36005", "36047", "36061", "36081", "36085"];
    const nycApps = nyc.reduce((sum, c) => sum + (applications[c] ?? 0), 0);
    const nycResidents = nyc.reduce((sum, c) => sum + (residents[c] ?? 0), 0);
    if (nycResidents) per1k.NYC = Math.round((nycApps / nycResidents) * 10000) / 10;
    const national = nationResidents ? Math.round((nationApps / nationResidents) * 10000) / 10 : null;
    log("economy", `US: new business applications for ${Object.keys(per1k).length} counties, ${national} per 1,000 nationally`);
    return { per1k, national, year: String(BFS_YEAR) };
  });
}

// ---- England and Wales -----------------------------------------------------

/**
 * Unemployment: the claimant count (people claiming unemployment-related
 * benefits - Jobseeker's Allowance or Universal Credit while looking for
 * work) of the latest month, as a share of residents aged 16-64, from ONS
 * via Nomis (Open Government Licence) - counted over the census
 * neighbourhoods inside the town's outline, as recorded crime. Income: the
 * Annual Survey of Hours and Earnings, median gross annual pay of the
 * residents of the town's council area (most of its neighbourhoods'), the
 * latest year. A town without neighbourhoods inside its outline: its
 * council area's, when the council is named after it.
 */
const NOMIS = "https://www.nomisweb.co.uk/api/v01/dataset";
const NOMIS_ENGLAND_WALES = "2092957703";

/** Councils merged since the 2021 census (whose names the neighbourhoods
 *  carry) into today's, which the claimant count and pay figures use. */
const MERGED_COUNCILS: Record<string, string> = Object.fromEntries(
  Object.entries({
    "North Yorkshire": ["Craven", "Hambleton", "Harrogate", "Richmondshire", "Ryedale", "Scarborough", "Selby"],
    Cumberland: ["Allerdale", "Carlisle", "Copeland"],
    "Westmorland and Furness": ["Barrow-in-Furness", "Eden", "South Lakeland"],
    Somerset: ["Mendip", "Sedgemoor", "South Somerset", "Somerset West and Taunton"],
  }).flatMap(([today, before]) => before.map((name) => [name, today]))
);

async function nomisCsv(url: string, name: string): Promise<string[][]> {
  const rows: string[][] = [];
  for (let offset = 0; ; offset += 25000) {
    const text = readFileSync(await downloadOnce(`${url}&RecordOffset=${offset}`, `nomis/${name}-${offset}.csv`), "utf8");
    const lines = text.split(/\r?\n/).slice(1).filter(Boolean);
    // A line is quoted strings and bare numbers, commas between: JSON in brackets.
    // (An empty value - suppressed - is nothing between commas: null.)
    rows.push(...lines.map((l) => (JSON.parse(`[${l.replace(/,(?=,|$)/g, ",null")}]`) as (string | number | null)[]).map((v) => (v == null ? "" : String(v)))));
    if (lines.length < 25000) break;
  }
  return rows;
}

async function loadEnglandWales() {
  // The latest month's name decides the cache.
  const probe = await (await fetchWithRetry(`${NOMIS}/NM_162_1.data.csv?geography=${NOMIS_ENGLAND_WALES}&date=latest&gender=0&age=0&measure=1&measures=20100&select=date_name`)).text();
  const month = probe.split(/\r?\n/)[1]?.replace(/"/g, "") ?? "latest";
  const tag = month.replace(/\W+/g, "-");
  return cached(`economy-gb-v3-${tag}`, async () => {
    // Claimants and claimants per resident aged 16-64, by neighbourhood (and council area).
    const claimants: Record<string, { count: number; working: number }> = {};
    for (const type of ["TYPE151", "TYPE424", "TYPE480"]) {
      const rows = await nomisCsv(
        `${NOMIS}/NM_162_1.data.csv?geography=${type}&date=latest&gender=0&age=0&measure=1,2&measures=20100&select=geography_code,geography_name,measure,obs_value`,
        `claimants-${type}-${tag}`
      );
      const byGeo = new Map<string, { name: string; count?: number; pct?: number }>();
      for (const [code, name, measure, value] of rows) {
        const e = byGeo.get(code) ?? { name };
        if (measure === "1") e.count = Number(value);
        else if (measure === "2") e.pct = Number(value);
        byGeo.set(code, e);
      }
      for (const [code, e] of byGeo) {
        if (e.count == null || !e.pct) continue;
        claimants[type === "TYPE151" ? code : `council|${e.name}`] = { count: e.count, working: e.count / (e.pct / 100) };
      }
    }
    // Median gross annual pay of residents, by council area (and region: London
    // as a whole), and England and Wales'.
    const pay: Record<string, number> = {};
    let payYear = "";
    for (const geography of ["TYPE424", "TYPE480", NOMIS_ENGLAND_WALES]) {
      const rows = await nomisCsv(`${NOMIS}/NM_30_1.data.csv?geography=${geography}&date=latest&sex=7&item=2&pay=7&measures=20100&select=date_name,geography_name,obs_value`, `ashe-${geography}`);
      for (const [year, name, value] of rows) {
        if (!(Number(value) > 0)) continue;
        pay[geography === NOMIS_ENGLAND_WALES ? "national" : name] = Number(value);
        payYear = year;
      }
    }
    return { month, claimants, pay, payYear };
  });
}

/**
 * New businesses: ONS business demography - births of new enterprises
 * (newly registered for VAT or PAYE) of the latest year, by council area
 * (Table 1.1c) - over the council's mid-year population (Nomis), Open
 * Government Licence. By council: a town has its council's, named.
 */
const ONS_DEMOGRAPHY = "https://www.ons.gov.uk/file?uri=/businessindustryandtrade/business/activitysizeandlocation/datasets/businessdemographyreferencetable/current/businessdemographyexceltables2025.xlsx";

async function loadGbCreations() {
  return cached("economy-gb-creations-2025", async () => {
    const xlsx = (await downloadOnce(ONS_DEMOGRAPHY, "ons/business-demography-2025.xlsx")).split(path.sep).join("/");
    const con = await (await DuckDBInstance.create(":memory:")).connect();
    await con.run("INSTALL excel; LOAD excel;");
    const rows = (await con.runAndReadAll(`SELECT * FROM read_xlsx('${xlsx}', sheet='Table 1.1c', all_varchar=true, header=false, range='A4:F600')`)).getRowsJS() as (string | null)[][];
    // The header row: the years; the latest is the last.
    const years = rows[0];
    const column = years.reduce((best, y, i) => (y && /^\d{4}$/.test(y) && (best < 0 || Number(y) > Number(years[best])) ? i : best), -1);
    if (column < 0) throw new Error("ONS business demography: no year column");
    const births: Record<string, number> = {};
    for (const r of rows.slice(1)) if (r[0] && r[column] != null && r[column] !== "") births[r[0]] = Number(r[column]);
    // Council (and region: London as a whole) residents, by code, named as in the pay figures.
    const per1k: Record<string, number> = {};
    for (const type of ["TYPE424", "TYPE480"]) {
      const people = await nomisCsv(`${NOMIS}/NM_2002_1.data.csv?geography=${type}&date=latest&gender=0&c_age=200&measures=20100&select=geography_code,geography_name,obs_value`, `population-${type}`);
      for (const [code, name, value] of people) {
        const n = births[code];
        if (n == null || !(Number(value) > 0)) continue;
        per1k[name] = Math.round((n / Number(value)) * 10000) / 10;
      }
    }
    // England and Wales', beside which the other figures are shown.
    const ew = await nomisCsv(`${NOMIS}/NM_2002_1.data.csv?geography=${NOMIS_ENGLAND_WALES}&date=latest&gender=0&c_age=200&measures=20100&select=obs_value`, "population-ew");
    const ewResidents = Number(ew[0]?.[0]);
    const national = births.K04000001 && ewResidents > 0 ? Math.round((births.K04000001 / ewResidents) * 10000) / 10 : null;
    log("economy", `GB: new businesses for ${Object.keys(per1k).length} council areas, ${national} per 1,000 in England and Wales`);
    return { per1k, national, year: String(years[column]) };
  });
}

// ---- France -----------------------------------------------------------------

/**
 * INSEE, by commune (Licence Ouverte), from its Melodi downloads.
 * Unemployment: the latest census (2023: the 2021-2025 surveys), the
 * unemployed among the active population aged 15-64, as people declare it
 * (higher than the ILO rate: 11.4% in France vs ~7.5%), beside France's.
 * Income: Filosofi 2023, the median standard of living - disposable income
 * after taxes and benefits, per consumption unit - beside mainland
 * France's (Filosofi's national figure). Paris, Lyon and Marseille's
 * arrondissements have theirs too. Small communes' income is withheld
 * (statistical secrecy): no figure.
 */
const MELODI = "https://api.insee.fr/melodi/file";
const FR_PLACES = new Set(["FR", "GP", "MQ", "GF", "RE", "YT"]);

async function loadFrance() {
  return cached("economy-fr-v3-2023", async () => {
    const filoDir = path.join(WORK_DIR, "insee-filosofi-2023");
    unzipOnce(await downloadOnce(`${MELODI}/DS_FILOSOFI_CC/DS_FILOSOFI_CC_2023_CSV_FR`, "insee/filosofi-cc-2023.zip"), filoDir, "DS_FILOSOFI_CC_2023_data.csv");
    const income: Record<string, number> = {};
    const poverty: Record<string, number> = {};
    for (const line of readFileSync(path.join(filoDir, "DS_FILOSOFI_CC_2023_data.csv"), "utf8").split(/\r?\n/)) {
      const measure = line.includes('"MED_SL"') ? "income" : line.includes('"PR_MD60"') ? "poverty" : null;
      if (!measure) continue;
      const [geo, level, , , , , , , value] = line.replace(/"/g, "").split(";");
      if (!value) continue;
      const into = measure === "income" ? income : poverty;
      if (level === "COM" || level === "ARM") into[geo] = Number(value);
      else if (level === "FRANCE" && geo === "FM") into.national = Number(value);
    }
    // The census file is 1.2 GB unzipped: read straight from the zip.
    const zip = await downloadOnce(`${MELODI}/DS_RP_EMPLOI_LR_PRINC/DS_RP_EMPLOI_LR_PRINC_2023_CSV_FR`, "insee/rp-emploi-lr-princ-2023.zip");
    const active: Record<string, number> = {};
    const unemployed: Record<string, number> = {};
    const lines = createInterface({ input: spawn("unzip", ["-p", zip, "DS_RP_EMPLOI_LR_PRINC_2023_data.csv"]).stdout, crlfDelay: Infinity });
    for await (const line of lines) {
      // Everyone (both sexes, any education) aged 15-64, at the 2023 census.
      if (!line.includes('"Y15T64";"_T";"POP";"A";"A";2023;')) continue;
      const [geo, level, sex, status, , , , , , , value] = line.replace(/"/g, "").split(";");
      if (sex !== "_T" || !(level === "COM" || level === "ARM" || (level === "FRANCE" && geo === "F"))) continue;
      const key = level === "FRANCE" ? "national" : geo;
      if (status === "1T2") active[key] = Number(value);
      else if (status === "2") unemployed[key] = Number(value);
    }
    const unemployment: Record<string, number> = {};
    for (const [geo, n] of Object.entries(active)) if (n >= 200 && unemployed[geo] != null) unemployment[geo] = Math.round((unemployed[geo] / n) * 1000) / 10;
    log("economy", `France: unemployment for ${Object.keys(unemployment).length} communes, income for ${Object.keys(income).length}`);
    return { unemployment, income, nationalIncome: income.national ?? null, poverty, year: "2023" };
  });
}

/**
 * New businesses: INSEE's business creations (SIDE, every new legal unit -
 * sole traders and micro-entrepreneurs included) of the latest year, by
 * commune, over its municipal population (populations de référence), from
 * Melodi's API (Licence Ouverte). Communes under 500 residents: no figure (a
 * handful a year swings it). France's: all communes together.
 */
const MELODI_DATA = "https://api.insee.fr/melodi/data";
const FR_CREATIONS_YEAR = 2025;
const FR_POPULATION_YEAR = 2023;

/** Every observation of a Melodi query, page by page. */
async function melodiAll(dataset: string, query: string): Promise<{ geo: string; value: number }[]> {
  const out: { geo: string; value: number }[] = [];
  for (let page = 1; ; page++) {
    const res = await fetchWithRetry(`${MELODI_DATA}/${dataset}?${query}&maxResult=10000&page=${page}`);
    const json = (await res.json()) as { observations?: { dimensions: { GEO: string }; measures: { OBS_VALUE_NIVEAU?: { value: number } } }[] };
    const rows = json.observations ?? [];
    for (const o of rows) if (o.measures.OBS_VALUE_NIVEAU?.value != null) out.push({ geo: o.dimensions.GEO, value: o.measures.OBS_VALUE_NIVEAU.value });
    if (rows.length < 10000) return out;
  }
}

async function loadFranceCreations() {
  return cached(`economy-fr-creations-${FR_CREATIONS_YEAR}`, async () => {
    // "2026-COM-69123" -> "69123", for communes and Paris/Lyon/Marseille's arrondissements.
    const code = (geo: string) => (/-(COM|ARM)-/.test(geo) ? geo.split("-").pop()! : null);
    const created: Record<string, number> = {};
    const arrondissements = new Set<string>();
    for (const { geo, value } of await melodiAll("DS_SIDE_CREA_COM", `TIME_PERIOD=${FR_CREATIONS_YEAR}&ACTIVITY=_T&LEGAL_FORM=_T&SIDE_MEASURE=BURE`)) {
      const c = code(geo);
      if (c) created[c] = value;
      if (c && geo.includes("-ARM-")) arrondissements.add(c);
    }
    const residents: Record<string, number> = {};
    for (const { geo, value } of await melodiAll("DS_POPULATIONS_REFERENCE", `TIME_PERIOD=${FR_POPULATION_YEAR}&POPREF_MEASURE=PMUN`)) {
      const c = code(geo);
      if (c) residents[c] = value;
    }
    const per1k: Record<string, number> = {};
    let allCreated = 0;
    let allResidents = 0;
    for (const [c, n] of Object.entries(created)) {
      const people = residents[c];
      if (!people) continue;
      // Communes only in the national sum (arrondissements are inside theirs).
      if (!arrondissements.has(c)) {
        allCreated += n;
        allResidents += people;
      }
      if (people >= 500) per1k[c] = Math.round((n / people) * 10000) / 10;
    }
    const national = allResidents ? Math.round((allCreated / allResidents) * 10000) / 10 : null;
    log("economy", `France: new businesses for ${Object.keys(per1k).length} communes, ${national} per 1,000 nationally`);
    return { per1k, national, year: String(FR_CREATIONS_YEAR) };
  });
}

// ---- Netherlands ------------------------------------------------------------

/**
 * CBS, by municipality (CC BY 4.0), from its OData API. Unemployment: the
 * labour force survey's regional figures ("Arbeidsdeelname; regionale
 * indeling"), the latest year. Income: the district key figures'
 * ("Kerncijfers wijken en buurten") average standardised household income
 * - disposable, adjusted for household size - from the newest table that
 * has it (income lags the table by two years). A village has its
 * municipality's figures, marked as such; its main town (30%+ of the
 * residents) has them as its own.
 */
const CBS = "https://opendata.cbs.nl/ODataApi/odata";
const CBS_LABOUR_TABLES = ["86271NED", "86088NED"];
const CBS_KEY_FIGURE_TABLES = [
  { id: "86358NED", year: 2026 },
  { id: "86165NED", year: 2025 },
  { id: "85984NED", year: 2024 },
];

async function cbsRows(table: string, filter: string): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  let url: string | undefined = `${CBS}/${table}/TypedDataSet?$format=json&$filter=${encodeURIComponent(filter)}`;
  while (url) {
    const page = (await (await fetchWithRetry(url)).json()) as { value: Record<string, unknown>[]; "odata.nextLink"?: string };
    rows.push(...page.value);
    url = page["odata.nextLink"];
  }
  return rows;
}

async function loadNetherlands() {
  return cached(`economy-nl-v2-${new Date().toISOString().slice(0, 7)}`, async () => {
    const unemployment: Record<string, number> = {};
    let unemploymentYear = "";
    for (const table of CBS_LABOUR_TABLES) {
      const periods = (await (await fetchWithRetry(`${CBS}/${table}/Perioden?$format=json`)).json()) as { value: { Key: string }[] };
      const latest = periods.value.map((p) => p.Key).filter((k) => k.endsWith("JJ00")).sort().at(-1);
      if (!latest) continue;
      for (const r of await cbsRows(table, `Persoonskenmerken eq 'T009002' and Perioden eq '${latest}'`)) {
        const region = String(r.RegioS).trim();
        const rate = r.Werkloosheidspercentage_13 as number | null;
        if (rate != null && (region.startsWith("GM") || region === "NL01")) unemployment[region === "NL01" ? "national" : region] = rate;
      }
      if (unemployment.national != null) {
        unemploymentYear = latest.slice(0, 4);
        break;
      }
    }
    const income: Record<string, number> = {};
    const residents: Record<string, number> = {};
    const names: Record<string, string> = {};
    let incomeYear = "";
    // People on social assistance (bijstand), per 100 residents: the newest
    // key figures that have them.
    const assistance: Record<string, number> = {};
    let assistanceYear = "";
    for (const { id, year } of CBS_KEY_FIGURE_TABLES) {
      const rows = await cbsRows(id, "startswith(WijkenEnBuurten,'GM') or startswith(WijkenEnBuurten,'NL')").catch(() => []);
      if (!rows.some((r) => String(r.WijkenEnBuurten).startsWith("NL") && r.PersonenPerSoortUitkeringBijstand_87 != null)) continue;
      for (const r of rows) {
        const code = String(r.WijkenEnBuurten).trim();
        const people = r.PersonenPerSoortUitkeringBijstand_87 as number | null;
        const residentsHere = r.AantalInwoners_5 as number | null;
        if (people != null && residentsHere) assistance[code.startsWith("NL") ? "national" : code] = Math.round((people / residentsHere) * 1000) / 10;
      }
      assistanceYear = String(year);
      break;
    }
    for (const { id, year } of CBS_KEY_FIGURE_TABLES) {
      const rows = await cbsRows(id, "startswith(WijkenEnBuurten,'GM') or startswith(WijkenEnBuurten,'NL')").catch(() => []);
      const national = rows.find((r) => String(r.WijkenEnBuurten).startsWith("NL"));
      if (!national || national.GemGestandaardiseerdInkomen_83 == null) continue;
      for (const r of rows) {
        const code = String(r.WijkenEnBuurten).trim();
        const value = r.GemGestandaardiseerdInkomen_83 as number | null;
        if (value != null) income[code.startsWith("NL") ? "national" : code] = Math.round(value * 1000);
        residents[code] = (r.AantalInwoners_5 as number) ?? 0;
        names[code] = String(r.Gemeentenaam_1 ?? "").trim();
      }
      incomeYear = String(year - 2);
      break;
    }
    log("economy", `Netherlands: unemployment for ${Object.keys(unemployment).length - 1} municipalities (${unemploymentYear}), income for ${Object.keys(income).length - 1} (${incomeYear})`);
    return { unemployment, unemploymentYear, income, incomeYear, residents, names, assistance, assistanceYear };
  });
}

/**
 * New businesses: CBS's new establishments (oprichtingen van vestigingen,
 * every new business location) of the latest year, by COROP region - its
 * finest level - over the region's residents (its municipalities', from
 * "Gebieden in Nederland" of that year), CC BY 4.0. A town has its region's,
 * named.
 */
const NL_CREATIONS_YEAR = 2025;
const NL_AREAS_TABLE = "86059NED";

async function loadNlCreations() {
  return cached(`economy-nl-creations-${NL_CREATIONS_YEAR}`, async () => {
    const trim = (v: unknown) => String(v ?? "").trim();
    const regionOf: Record<string, string> = {};
    const regionNames: Record<string, string> = {};
    const regionResidents: Record<string, number> = {};
    for (const r of await cbsRows(NL_AREAS_TABLE, "startswith(RegioS,'GM')")) {
      const gm = trim(r.RegioS);
      const region = trim(r.Code_10);
      if (!region) continue;
      regionOf[gm] = region;
      regionNames[region] = trim(r.Naam_11);
      regionResidents[region] = (regionResidents[region] ?? 0) + (Number(r.Inwonertal_56) || 0);
    }
    const created: Record<string, number> = {};
    for (const r of await cbsRows("83631NED", `Perioden eq '${NL_CREATIONS_YEAR}JJ00' and BedrijfstakkenBranchesSBI2008 eq 'T001081' and (startswith(RegioS,'CR') or startswith(RegioS,'NL01'))`))
      if (r.OprichtingenVanVestigingen_1 != null) created[trim(r.RegioS)] = Number(r.OprichtingenVanVestigingen_1);
    const per1k: Record<string, number> = {};
    for (const [region, people] of Object.entries(regionResidents)) if (created[region] != null && people > 0) per1k[region] = Math.round((created[region] / people) * 10000) / 10;
    const allResidents = Object.values(regionResidents).reduce((a, b) => a + b, 0);
    const national = created.NL01 && allResidents ? Math.round((created.NL01 / allResidents) * 10000) / 10 : null;
    log("economy", `Netherlands: new businesses for ${Object.keys(per1k).length} regions, ${national} per 1,000 nationally`);
    return { regionOf, regionNames, per1k, national, year: String(NL_CREATIONS_YEAR) };
  });
}

// ---- Spain -------------------------------------------------------------------

/**
 * INE's Atlas de distribución de renta de los hogares (from tax records):
 * the median income per consumption unit of every municipality, the latest
 * year, beside Spain's (from the Atlas' press release, the only place INE
 * publishes the national figure). A village has its municipality's figure,
 * marked as such; the municipality's largest place has it as its own.
 * Spain publishes no unemployment rate by municipality.
 */
async function loadSpain() {
  return cached(`economy-es-v2-${new Date().toISOString().slice(0, 7)}`, async () => {
    const file = await downloadOnce("https://www.ine.es/jaxiT3/files/t/es/csv_bdsc/30824.csv", `ine/adrh-30824-${new Date().toISOString().slice(0, 7)}.csv`);
    const income: Record<string, number> = {};
    let year = 0;
    const lines = createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity });
    const byYear = new Map<number, Record<string, number>>();
    for await (const line of lines) {
      // Municipalities only (no district or section), the median per consumption unit.
      const m = /^(\d{5}) [^;]*;;;Mediana de la renta por unidad de consumo;(\d{4});([\d.]+)$/.exec(line);
      if (!m) continue;
      const y = Number(m[2]);
      if (!byYear.has(y)) byYear.set(y, {});
      byYear.get(y)![m[1]] = Number(m[3].replace(/\./g, ""));
    }
    year = Math.max(...byYear.keys());
    Object.assign(income, byYear.get(year));
    // Spain's: the press release's table (its indicators' labels, then their
    // values as [previous year, this year, change] triples).
    let national: number | null = null;
    try {
      const html = await (await fetchWithRetry(`https://ine.es/dyngs/Prensa/ADRH${year}.htm`)).text();
      const labels = /\[([^\[\]]*"Mediana de la renta por unidad de consumo"[^\[\]]*)\]/.exec(html)?.[1];
      const data = /"data":\s*\[([^\]]*)\]/.exec(html.slice(html.indexOf("Mediana de la renta por unidad de consumo")))?.[1];
      const values = data ? (JSON.parse(`[${data}]`) as string[]) : [];
      // The labels start with the columns' (two years and the change).
      const all = labels ? (JSON.parse(`[${labels}]`) as string[]) : [];
      const index = all.slice(all.length - values.length / 3).indexOf("Mediana de la renta por unidad de consumo");
      const value = index >= 0 ? values[index * 3 + 1] : undefined;
      if (value && /^\d{1,3}(\.\d{3})+$/.test(value)) national = Number(value.replace(/\./g, ""));
    } catch {
      // No national figure: the towns' incomes are shown without it.
    }
    if (national == null) console.log(`::warning::Spain's national median income for ${year} not found in INE's press release`);
    log("economy", `Spain: income for ${Object.keys(income).length} municipalities (${year}), Spain ${national}`);
    return { income, national, year: String(year) };
  });
}

// ---- Canada ------------------------------------------------------------------

/**
 * Statistics Canada, 2021 census (Open Government Licence - Canada), its
 * full-table downloads: the unemployment rate (table 98-10-0485, May 2021)
 * and the median household total income (98-10-0057, 2020) of every census
 * subdivision (municipality) and census division, beside Canada's. A place
 * is the subdivision GeoNames codes it in (or of its name in its
 * province); otherwise its census division's figures, named as such.
 */
const STATCAN_TABLES = "https://www150.statcan.gc.ca/n1/tbl/csv";

/** One CSV line's fields (quoted fields may hold commas). */
function csvFields(line: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(/(?:^|,)(?:"([^"]*(?:""[^"]*)*)"|([^,]*))/g)) out.push(m[1] != null ? m[1].replace(/""/g, '"') : m[2]);
  return out;
}

async function statcanTable(pid: string, keep: (f: string[]) => boolean): Promise<string[][]> {
  const zip = await downloadOnce(`${STATCAN_TABLES}/${pid}-eng.zip`, `statcan/${pid}-eng.zip`);
  const rows: string[][] = [];
  const lines = createInterface({ input: spawn("unzip", ["-p", zip, `${pid}.csv`]).stdout, crlfDelay: Infinity });
  for await (const line of lines) {
    const f = csvFields(line);
    if (keep(f)) rows.push(f);
  }
  return rows;
}

async function loadCanada() {
  return cached("economy-ca-v1-2021", async () => {
    // Areas by their code (the DGUID's end): "national", a division's 4 digits, a subdivision's 7.
    const areaOf = (dguid: string) => (dguid.startsWith("2021A0000") ? "national" : /^2021A000[35]/.test(dguid) ? dguid.slice(9) : null);
    const unemployment: Record<string, number> = {};
    const names: Record<string, string> = {};
    for (const f of await statcanTable("98100485", (f) => f[3] === "Unemployment rate" && f[4] === "Total - Age")) {
      const area = areaOf(f[2]);
      if (area && f[6] !== "" && !Number.isNaN(Number(f[6]))) {
        unemployment[area] = Number(f[6]);
        names[area] = f[1];
      }
    }
    const income: Record<string, number> = {};
    for (const f of await statcanTable("98100057", (f) => f[3] === "Total - Households by household size" && f[4]?.startsWith("Total"))) {
      const area = areaOf(f[2]);
      if (area && f[10] !== "" && Number(f[10]) > 0) {
        income[area] = Number(f[10]);
        names[area] = f[1];
      }
    }
    log("economy", `Canada: unemployment for ${Object.keys(unemployment).length} areas, income for ${Object.keys(income).length}`);
    return { unemployment, income, names };
  });
}

/** GeoNames' Canadian province codes -> Statistics Canada's. */
const CA_PROVINCE: Record<string, string> = { "01": "48", "02": "59", "03": "46", "04": "13", "05": "10", "07": "12", "08": "35", "09": "11", "10": "24", "11": "47", "12": "60", "13": "61", "14": "62" };

// ---- All countries ----------------------------------------------------------

export async function sampleLocalEconomy(
  places: { geonameId: number; cityName: string; countryCode: string; lat: number; lng: number; population: number }[],
  /** The place's outline (its border, or its built-up area), if any. */
  outlineOf: (i: number) => EncodedBoundary | null
): Promise<LocalEconomy[]> {
  return cached(`local-economy-v20-${pointsKey(places)}`, async () => {
    const usAdmin = new Map<number, { state: string; county: string }>();
    const countyNames = new Map<string, string>();
    // British places' council area (GeoNames' second level: Scotland's
    // councils, "Greater London"), for towns without neighbourhoods inside.
    const gbCouncilNames = new Map<string, string>();
    const gbCouncilOf = new Map<number, string>();
    const frCommuneOf = new Map<number, string>();
    const nlMunicipalityOf = new Map<number, string>();
    const caCodesOf = new Map<number, { province: string; division: string; subdivision: string }>();
    const esMunicipalityOf = new Map<number, string>();
    for (const line of readFileSync(await downloadOnce("https://download.geonames.org/export/dump/admin2Codes.txt", "admin2Codes.txt"), "utf8").split("\n")) {
      const [code, name] = line.split("\t");
      if (code?.startsWith("US.")) countyNames.set(code.slice(3), name);
      if (code?.startsWith("GB.")) gbCouncilNames.set(code.slice(3), name === "Greater London" ? "London" : name);
    }
    const stateFips = new Map<string, string>();
    for (const line of readFileSync(path.join(WORK_DIR, "geonames", "cities1000.txt"), "utf8").split("\n")) {
      const c = line.split("\t");
      if (c[8] === "US") usAdmin.set(Number(c[0]), { state: c[10], county: c[11] });
      else if (c[8] === "GB") gbCouncilOf.set(Number(c[0]), `${c[10]}.${c[11]}`);
      // French places' INSEE commune code.
      else if (FR_PLACES.has(c[8]) && c[13]) frCommuneOf.set(Number(c[0]), c[13]);
      else if (c[8] === "NL" && c[11]) nlMunicipalityOf.set(Number(c[0]), `GM${c[11]}`);
      else if (c[8] === "CA") caCodesOf.set(Number(c[0]), { province: c[10], division: c[11], subdivision: c[12] });
      // Spain: GeoNames' admin3 is INE's municipality code.
      else if (c[8] === "ES" && /^\d{5}$/.test(c[12] ?? "")) esMunicipalityOf.set(Number(c[0]), c[12]);
    }
    const us = places.some((p) => p.countryCode === "US") ? await isolated("US local economy", loadUnitedStates) : null;
    const usCreations = us ? await isolated("US new businesses", loadUsCreations) : null;
    if (us) {
      // State postal code -> FIPS, from the gazetteer's codes.
      for (const [state, list] of Object.entries(us.places)) if (list[0]) stateFips.set(state, list[0].geoid.slice(0, 2));
    }
    const fr = places.some((p) => FR_PLACES.has(p.countryCode)) ? await isolated("France local economy", loadFrance) : null;
    const frCreations = fr ? await isolated("France new businesses", loadFranceCreations) : null;
    const nl = places.some((p) => p.countryCode === "NL") ? await isolated("Netherlands local economy", loadNetherlands) : null;
    const nlCreations = nl ? await isolated("Netherlands new businesses", loadNlCreations) : null;
    const es = places.some((p) => p.countryCode === "ES") ? await isolated("Spain local economy", loadSpain) : null;
    const ca = places.some((p) => p.countryCode === "CA") ? await isolated("Canada local economy", loadCanada) : null;
    // Canadian subdivisions by province and name.
    const caByName = new Map<string, string[]>();
    for (const [code, name] of Object.entries(ca?.names ?? {}))
      if (code.length === 7) {
        const key = `${code.slice(0, 2)}|${name.toLowerCase()}`;
        caByName.set(key, [...(caByName.get(key) ?? []), code]);
      }
    // Each Spanish municipality's largest place: its figure is that place's own.
    const esMain = new Map<string, number>();
    places.forEach((p, i) => {
      const code = p.countryCode === "ES" ? esMunicipalityOf.get(p.geonameId) : undefined;
      if (code && (esMain.get(code) == null || p.population > places[esMain.get(code)!].population)) esMain.set(code, i);
    });
    const gb = places.some((p) => p.countryCode === "GB") ? await isolated("Great Britain local economy", loadEnglandWales) : null;
    const gbCreations = gb ? await isolated("Great Britain new businesses", loadGbCreations) : null;
    const grid = gb ? await englandWalesNeighbourhoods() : null;
    // England and Wales' rate: every neighbourhood's claimants over its residents aged 16-64.
    let gbCount = 0;
    let gbWorking = 0;
    for (const [key, v] of Object.entries(gb?.claimants ?? {})) {
      if (key.startsWith("council|")) continue;
      gbCount += v.count;
      gbWorking += v.working;
    }
    const gbNational = gbWorking ? Math.round((gbCount / gbWorking) * 1000) / 10 : null;
    let own = 0;
    let area = 0;
    const out = places.map((p, i) => {
      if (gb && grid && p.countryCode === "GB") {
        const encoded = outlineOf(i);
        const within = encoded ? neighbourhoodsInside(grid, encoded) : [];
        // The town's council area: the one most of its residents live in (by
        // its 2021 name, merged councils mapped to today's). A town split
        // between councils with none holding half its residents (London's
        // boroughs) - or with no neighbourhoods (Scotland) - takes the area
        // named after it: "London", "Glasgow City", "City of Edinburgh".
        const residentsByArea = new Map<string, number>();
        for (const h of within) {
          const name = MERGED_COUNCILS[h.area] ?? h.area;
          residentsByArea.set(name, (residentsByArea.get(name) ?? 0) + h.residents);
        }
        const total = [...residentsByArea.values()].reduce((a, b) => a + b, 0);
        const [top, topResidents] = [...residentsByArea].sort((a, b) => b[1] - a[1])[0] ?? [undefined, 0];
        const named = [p.cityName, `${p.cityName} City`, `City of ${p.cityName}`].find((n) => gb.pay[n] || gb.claimants[`council|${n}`]);
        const geonamesCouncil = gbCouncilNames.get(gbCouncilOf.get(p.geonameId) ?? "");
        const fallback = named ?? (geonamesCouncil && [geonamesCouncil, `${geonamesCouncil} City`, `City of ${geonamesCouncil}`].find((n) => gb.pay[n] || gb.claimants[`council|${n}`]));
        const council = top && (topResidents >= total / 2 || !fallback) ? top : fallback;
        let count = 0;
        let working = 0;
        for (const h of within) {
          const c = gb.claimants[h.code];
          if (c) {
            count += c.count;
            working += c.working;
          }
        }
        const ownRate = working >= 500;
        const councilClaims = council ? gb.claimants[`council|${council}`] : undefined;
        const rate = ownRate ? (count / working) * 100 : councilClaims ? (councilClaims.count / councilClaims.working) * 100 : null;
        const income = council ? gb.pay[council] : undefined;
        const creations = council ? gbCreations?.per1k[council] : undefined;
        if (rate == null && income == null && creations == null) return EMPTY;
        if (ownRate) own++;
        else area++;
        const councilLabel = council && council !== p.cityName ? council : null;
        return {
          unemploymentPct: rate == null ? null : Math.round(rate * 10) / 10,
          unemploymentNationalPct: gbNational,
          unemploymentYear: rate == null ? null : gb.month,
          unemploymentArea: rate != null && !ownRate ? council ?? null : null,
          incomeMedian: income ?? null,
          incomeVsNationalPct: income && gb.pay.national ? Math.round((income / gb.pay.national) * 100) : null,
          incomeYear: income ? gb.payYear : null,
          incomeArea: income ? councilLabel : null,
          newBusinessesPer1k: creations ?? null,
          newBusinessesNationalPer1k: creations == null ? null : gbCreations?.national ?? null,
          newBusinessesYear: creations == null ? null : gbCreations?.year ?? null,
          newBusinessesArea: creations == null ? null : councilLabel,
          source: "GB",
        };
      }
      if (ca && p.countryCode === "CA") {
        const codes = caCodesOf.get(p.geonameId);
        const division = codes && /^\d{4}$/.test(codes.division) ? codes.division : null;
        const province = division?.slice(0, 2) ?? (codes ? CA_PROVINCE[codes.province] : undefined);
        // GeoNames' subdivision code when it has the full one; else the
        // subdivision of the place's name in its province (in its division,
        // when there are several).
        const named = province ? caByName.get(`${province}|${p.cityName.toLowerCase()}`) ?? [] : [];
        const subdivision =
          codes && /^\d{7}$/.test(codes.subdivision) && ca.names[codes.subdivision]
            ? codes.subdivision
            : named.length === 1
              ? named[0]
              : named.find((c) => division && c.startsWith(division));
        const geo = subdivision && (ca.unemployment[subdivision] != null || ca.income[subdivision] != null) ? subdivision : division;
        if (!geo) return EMPTY;
        const rate = ca.unemployment[geo];
        const income = ca.income[geo];
        if (rate == null && income == null) return EMPTY;
        const isOwn = geo === subdivision && ca.names[geo]?.toLowerCase() === p.cityName.toLowerCase();
        const label = isOwn ? null : ca.names[geo] ?? null;
        if (isOwn) own++;
        else area++;
        return {
          unemploymentPct: rate ?? null,
          unemploymentNationalPct: rate == null ? null : ca.unemployment.national ?? null,
          unemploymentYear: rate == null ? null : "2021",
          unemploymentArea: rate == null ? null : label,
          incomeMedian: income ?? null,
          incomeVsNationalPct: income && ca.income.national ? Math.round((income / ca.income.national) * 100) : null,
          incomeYear: income ? "2020" : null,
          incomeArea: income ? label : null,
          source: "CA",
        };
      }
      if (es && p.countryCode === "ES") {
        const code = esMunicipalityOf.get(p.geonameId) ?? "";
        const income = es.income[code];
        if (income == null) return EMPTY;
        const main = esMain.get(code) === i;
        if (main) own++;
        else area++;
        return {
          ...EMPTY,
          incomeMedian: income,
          incomeVsNationalPct: es.national ? Math.round((income / es.national) * 100) : null,
          incomeYear: es.year,
          incomeArea: main ? null : `the municipality of ${places[esMain.get(code)!].cityName}`,
          source: "ES",
        };
      }
      if (nl && p.countryCode === "NL") {
        const code = nlMunicipalityOf.get(p.geonameId) ?? "";
        const rate = nl.unemployment[code];
        const income = nl.income[code];
        const nlRegion = nlCreations?.regionOf[code];
        const creations = nlRegion ? nlCreations?.per1k[nlRegion] : undefined;
        if (rate == null && income == null && creations == null) return EMPTY;
        // The municipality's main town (30%+ of its residents) has them as its own.
        const main = p.population >= 0.3 * (nl.residents[code] ?? Infinity);
        const label = main ? null : `the municipality of ${nl.names[code] || code}`;
        if (main) own++;
        else area++;
        return {
          unemploymentPct: rate ?? null,
          unemploymentNationalPct: rate == null ? null : nl.unemployment.national ?? null,
          unemploymentYear: rate == null ? null : nl.unemploymentYear,
          unemploymentArea: rate == null ? null : label,
          incomeMedian: income ?? null,
          incomeVsNationalPct: income && nl.income.national ? Math.round((income / nl.income.national) * 100) : null,
          incomeYear: income ? nl.incomeYear : null,
          incomeArea: income ? label : null,
          povertyPct: nl.assistance[code] ?? null,
          povertyNationalPct: nl.assistance[code] == null ? null : nl.assistance.national ?? null,
          povertyYear: nl.assistance[code] == null ? null : nl.assistanceYear,
          povertyArea: nl.assistance[code] == null ? null : label,
          newBusinessesPer1k: creations ?? null,
          newBusinessesNationalPer1k: creations == null ? null : nlCreations?.national ?? null,
          newBusinessesYear: creations == null ? null : nlCreations?.year ?? null,
          newBusinessesArea: creations == null || !nlRegion ? null : `the ${nlCreations?.regionNames[nlRegion]} region`,
          source: "NL",
        };
      }
      if (fr && FR_PLACES.has(p.countryCode)) {
        const code = frCommuneOf.get(p.geonameId) ?? "";
        const rate = fr.unemployment[code];
        const income = fr.income[code];
        const poverty = fr.poverty[code];
        const creations = frCreations?.per1k[code];
        if (rate == null && income == null && creations == null) return EMPTY;
        own++;
        return {
          unemploymentPct: rate ?? null,
          unemploymentNationalPct: rate == null ? null : fr.unemployment.national ?? null,
          unemploymentYear: rate == null ? null : fr.year,
          unemploymentArea: null,
          incomeMedian: income ?? null,
          incomeVsNationalPct: income && fr.nationalIncome ? Math.round((income / fr.nationalIncome) * 100) : null,
          incomeYear: income ? fr.year : null,
          incomeArea: null,
          povertyPct: poverty ?? null,
          povertyNationalPct: poverty == null ? null : fr.poverty.national ?? null,
          povertyYear: poverty == null ? null : fr.year,
          povertyArea: null,
          newBusinessesPer1k: creations ?? null,
          newBusinessesNationalPer1k: creations == null ? null : frCreations?.national ?? null,
          newBusinessesYear: creations == null ? null : frCreations?.year ?? null,
          newBusinessesArea: null,
          source: "FR",
        };
      }
      if (us && p.countryCode === "US") {
        const admin = usAdmin.get(p.geonameId);
        if (!admin) return EMPTY;
        const fips = stateFips.get(admin.state);
        const countyFips = fips && admin.county ? `${fips}${admin.county}` : null;
        // "Boise City city" is Boise: a trailing "city" aside on both sides; big
        // cities' Census points can sit far from their centres (30 km).
        const name = placeName(p.cityName).replace(/ city$/, "");
        const place = (us.places[admin.state] ?? [])
          .filter((c) => c.name.replace(/ city$/, "") === name)
          .map((c) => ({ c, km: haversineKm(p.lat, p.lng, c.lat, c.lng) }))
          .filter((x) => x.km < 30)
          .sort((a, b) => a.km - b.km)[0]?.c;
        const cityU = place ? us.cityRate[place.geoid] : undefined;
        const countyU = countyFips ? us.countyRate[countyFips] : undefined;
        const unemployment = cityU ?? countyU;
        const placeIncome = place ? us.income?.byGeo[`1600000US${place.geoid}`] : undefined;
        const countyIncome = countyFips ? us.income?.byGeo[`0500000US${countyFips}`] : undefined;
        const incomeValue = placeIncome ?? countyIncome;
        const nationalIncome = us.income?.byGeo["0100000US"];
        const isNyc = p.cityName === "New York City";
        const creations = isNyc ? usCreations?.per1k.NYC : countyFips ? usCreations?.per1k[countyFips] : undefined;
        if (unemployment == null && incomeValue == null && creations == null) return EMPTY;
        if (cityU || placeIncome) own++;
        else area++;
        const countyName = countyNames.get(`${admin.state}.${admin.county}`) ?? "the county";
        return {
          unemploymentPct: unemployment?.value ?? null,
          unemploymentNationalPct: us.nationalRate?.value ?? null,
          unemploymentYear: unemployment ? String(unemployment.year) : null,
          unemploymentArea: unemployment && !cityU ? countyName : null,
          incomeMedian: incomeValue ?? null,
          incomeVsNationalPct: incomeValue && nationalIncome ? Math.round((incomeValue / nationalIncome) * 100) : null,
          incomeYear: incomeValue && us.income ? `${us.income.year - 4}-${us.income.year}` : null,
          incomeArea: incomeValue && !placeIncome ? countyName : null,
          ...(() => {
            const own = place ? us.poverty?.[`1600000US${place.geoid}`] : undefined;
            const value = own ?? (countyFips ? us.poverty?.[`0500000US${countyFips}`] : undefined);
            return value == null || !us.income
              ? {}
              : { povertyPct: value, povertyNationalPct: us.poverty?.["0100000US"] ?? null, povertyYear: `${us.income.year - 4}-${us.income.year}`, povertyArea: own == null ? countyName : null };
          })(),
          ...(creations == null
            ? {}
            : { newBusinessesPer1k: creations, newBusinessesNationalPer1k: usCreations?.national ?? null, newBusinessesYear: usCreations?.year ?? null, newBusinessesArea: isNyc ? null : countyName }),
          source: "US",
        };
      }
      return EMPTY;
    });
    // A place inside a city with figures of its own and none of its own (a
    // borough: Montréal's, Québec's) gets the city's, marked as such - the
    // smallest such city around it (as recorded crime).
    const countries = new Set(places.filter((_, i) => out[i].source).map((p) => p.countryCode));
    const cityGrid = new Map<string, number[]>();
    out.forEach((r, i) => {
      if (!r.source || r.unemploymentArea || r.incomeArea || !outlineOf(i)) return;
      const key = `${Math.floor(places[i].lng * 2)},${Math.floor(places[i].lat * 2)}`;
      cityGrid.set(key, [...(cityGrid.get(key) ?? []), i]);
    });
    const decoded = new Map<number, number[][][][]>();
    let contained = 0;
    places.forEach((p, i) => {
      if (out[i].source || !countries.has(p.countryCode)) return;
      let best: number | null = null;
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (const j of cityGrid.get(`${Math.floor(p.lng * 2) + dx},${Math.floor(p.lat * 2) + dy}`) ?? []) {
            const c = places[j];
            if (c.countryCode !== p.countryCode || c.population <= p.population) continue;
            if (best != null && places[best].population <= c.population) continue;
            if (!decoded.has(j)) decoded.set(j, decodeBoundary(outlineOf(j)!));
            if (inside(p.lng, p.lat, decoded.get(j)!)) best = j;
          }
      if (best == null) return;
      const city = out[best];
      out[i] = {
        ...city,
        unemploymentArea: city.unemploymentPct == null ? null : places[best].cityName,
        incomeArea: city.incomeMedian == null ? null : places[best].cityName,
        povertyArea: city.povertyPct == null ? null : places[best].cityName,
        newBusinessesArea: city.newBusinessesPer1k == null ? null : places[best].cityName,
      };
      contained++;
    });
    log("economy", `local economy: ${own} places with their own figures, ${area} with their area's, ${contained} with their city's`);
    return out;
  });
}

export const LOCAL_ECONOMY_SOURCE = "US: Bureau of Labor Statistics, Local Area Unemployment Statistics; Census Bureau, American Community Survey 5-year estimates, Business Formation Statistics and population estimates (public domain). Great Britain: ONS claimant count and Annual Survey of Hours and Earnings, via Nomis; business demography (Open Government Licence). France: INSEE census 2023, Filosofi 2023 and business creations (SIDE) 2025 (Licence Ouverte). Netherlands: CBS regional labour force, district key figures and new establishments (CC BY 4.0). Spain: INE Atlas de distribución de renta de los hogares. Canada: Statistics Canada, 2021 census (Open Government Licence - Canada)";
