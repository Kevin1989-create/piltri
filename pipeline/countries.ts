import { createHash } from "crypto";
import { existsSync, readFileSync } from "fs";
import path from "path";
import { gunzipSync } from "zlib";
import { loadOfficialLanguages } from "./sources/languages";
import { getCountryMedianAge } from "./sources/medianAge";
import { getClimateReadiness } from "./sources/climateReadiness";
import { getMainReligion } from "./sources/mainReligion";
import { normalise } from "@/lib/aggregation/scoring";
import { RANGES } from "@/lib/dataset/assemble";
import type { CountryRecord } from "@/lib/dataset/schema";
import type { GdpSector, GdpSectorShare, TrendDirection } from "@/lib/types";
import type { CountryInfo } from "./shortlist";
import { cached, fetchJson, log, round, sleep } from "./util";
import { loadTaxRates, loadWikiTopTax, wikiName } from "./taxRates";

/** Wikipedia's names where they aren't GeoNames' (simplified, wikiName). */
const WIKI_TAX_NAMES: Record<string, string> = {
  CV: "capeverde",
  CD: "drcongo",
  CZ: "czechrepublic",
  SZ: "eswatiniswaziland",
  MO: "macau",
  PS: "palestine",
  PN: "pitcairnislands",
  SJ: "svalbard",
};

/** Every World Bank indicator the site uses, fetched ONCE for all
 *  countries at the same time (country/all bulk endpoint) instead of
 *  ~21 calls per city at request time. Same indicator codes and the same
 *  "6 most recent non-null values" window the old live client used, so
 *  values and trend calculations are identical. */
const INDICATORS = {
  population: "SP.POP.TOTL",
  landArea: "AG.LND.TOTL.K2",
  gdpLevel: "NY.GDP.MKTP.KD", // constant 2015 US$ - growth
  gni: "NY.GNP.PCAP.CD",
  unemployment: "SL.UEM.TOTL.ZS",
  inflation: "FP.CPI.TOTL.ZG", // consumer prices, annual % (2026-11-06)
  ppp: "NY.GDP.PCAP.PP.CD",
  priceLevel: "PA.NUS.PRVT.PLI",
  politicalStability: "GOV_WGI_PV.SC",
  ruleOfLaw: "GOV_WGI_RL.SC",
  homicideRate: "VC.IHR.PSRC.P5",
  agriculture: "NV.AGR.TOTL.ZS",
  industry: "NV.IND.TOTL.ZS",
  services: "NV.SRV.TOTL.ZS",
  gdpCurrent: "NY.GDP.MKTP.CD",
  taxRevenue: "GC.TAX.TOTL.GD.ZS",
  lifeExpectancy: "SP.DYN.LE00.IN",
  internetUsers: "IT.NET.USER.ZS",
  pisaMath: "LO.PISA.MAT",
  pisaReading: "LO.PISA.REA",
  pisaScience: "LO.PISA.SCI",
} as const;

type IndicatorKey = keyof typeof INDICATORS;
type Series = { date: string; value: number }[];

const SNAPSHOT_FILE = path.join(__dirname, "static", "worldbank-snapshot.json.gz");
let snapshot: Partial<Record<IndicatorKey, Record<string, Series>>> | null = null;
/** The last good World Bank series, refreshed by hand with
 *  scripts/build-worldbank-snapshot.ts. */
function worldBankSnapshot() {
  if (!snapshot) snapshot = existsSync(SNAPSHOT_FILE) ? JSON.parse(gunzipSync(readFileSync(SNAPSHOT_FILE)).toString("utf8")) : {};
  return snapshot!;
}

/** Every indicator, for the snapshot script. */
export async function fetchAllIndicators(): Promise<Record<string, Record<string, Series>>> {
  const out: Record<string, Record<string, Series>> = {};
  for (const [key, code] of Object.entries(INDICATORS)) {
    out[key] = await fetchIndicatorAllCountries(code);
    await sleep(300);
  }
  return out;
}

async function fetchIndicatorAllCountries(code: string): Promise<Record<string, Series>> {
  const json = await fetchJson<any[]>(`https://api.worldbank.org/v2/country/all/indicator/${code}?format=json&per_page=20000&date=2000:2026`);
  const rows: { countryiso3code: string; date: string; value: number | null }[] = json?.[1] ?? [];
  const out: Record<string, Series> = {};
  for (const r of rows) {
    if (r.value == null || !r.countryiso3code) continue;
    (out[r.countryiso3code] ??= []).push({ date: r.date, value: r.value });
  }
  // Same window the old per-country call used (mrnev=6): the 6 most recent
  // non-null observations, oldest first.
  for (const iso3 of Object.keys(out)) {
    out[iso3] = out[iso3].sort((a, b) => a.date.localeCompare(b.date)).slice(-6);
  }
  return out;
}

const latest = (s: Series | undefined) => (s && s.length ? s[s.length - 1].value : null);

function pctChange(s: Series | undefined): number | null {
  if (!s || s.length < 2) return null;
  const first = s[0].value;
  const last = s[s.length - 1].value;
  if (!first) return null;
  return Number((((last - first) / Math.abs(first)) * 100).toFixed(1));
}

function trendFromPctChange(pct: number | null): TrendDirection | null {
  if (pct == null) return null;
  if (pct >= 5) return "Improving";
  if (pct <= -5) return "Worsening";
  return "Stable";
}

function rankGdpSectors(agriculture: number | null, industry: number | null, services: number | null): GdpSectorShare[] {
  const entries: [GdpSector, number | null][] = [
    ["Agriculture", agriculture],
    ["Industry", industry],
    ["Services", services],
  ];
  return entries
    .filter((e): e is [GdpSector, number] => e[1] != null)
    .map(([sector, sharePct]) => ({ sector, sharePct: Number(sharePct.toFixed(1)) }))
    .sort((a, b) => b.sharePct - a.sharePct);
}

/** WHO UHC service coverage index, latest year per country, from the
 *  World Bank's copy (WDI SH_UHC_SCI, CC BY 4.0 - attribution: "World
 *  Health Organization, UHC service coverage index"). WHO's own API
 *  (ghoapi.azureedge.net) answered every request with a 500 on 2026-10-28
 *  and failed that month's refresh; the World Bank's figures are the same. */
async function fetchUhc(): Promise<Record<string, number>> {
  const series = await fetchIndicatorAllCountries("SH_UHC_SCI");
  return Object.fromEntries(Object.entries(series).map(([iso3, s]) => [iso3, Math.round(latest(s)!)]));
}

/** WHO's modelled national PM2.5 (2023, total population; data.who.int,
 *  CC BY 4.0), by ISO3. */
export async function fetchWhoNationalPm25(): Promise<Record<string, number>> {
  return cached("who-pm25-national", async () => {
    const json = await fetchJson<{ value: { SpatialDim: string; TimeDim: number; NumericValue: number | null; Dim1: string }[] }>(
      "https://ghoapi.azureedge.net/api/SDGPM25?$filter=Dim1%20eq%20%27RESIDENCEAREATYPE_TOTL%27"
    );
    const best: Record<string, { year: number; value: number }> = {};
    for (const r of json.value ?? []) {
      if (r.NumericValue == null) continue;
      if (!best[r.SpatialDim] || r.TimeDim > best[r.SpatialDim].year) best[r.SpatialDim] = { year: r.TimeDim, value: r.NumericValue };
    }
    return Object.fromEntries(Object.entries(best).map(([iso3, v]) => [iso3, round(v.value, 1)!]));
  });
}

/** One record per country in the shortlist (name, currency and capital come
 *  from GeoNames via the shortlist step). */
export async function buildCountries(countryInfo: Record<string, CountryInfo>): Promise<Record<string, CountryRecord>> {
  // Keyed by the indicator list: adding one (inflation, 2026-11-06) fetches
  // afresh rather than reading a cache without it.
  const indicatorsKey = createHash("md5").update(Object.values(INDICATORS).join(",")).digest("hex").slice(0, 8);
  const series = await cached(`worldbank-series-${indicatorsKey}`, async () => {
    const out: Partial<Record<IndicatorKey, Record<string, Series>>> = {};
    for (const [key, code] of Object.entries(INDICATORS) as [IndicatorKey, string][]) {
      log("worldbank", `${code}`);
      // One indicator the World Bank can't serve leaves only its figure out
      // ("No data"), not the whole run (2026-12-12: EN.POP.DNST timed out
      // for days and stopped every refresh).
      // If it fails, the last good copy kept in the repo is used instead
      // (pipeline/static/worldbank-snapshot.json.gz, 2026-12-12: one run
      // lost land area, tax revenue and rule of law to 502s).
      try {
        out[key] = await fetchIndicatorAllCountries(code);
      } catch (err) {
        const kept = worldBankSnapshot()[key];
        log("worldbank", `WARNING ${code} failed (${String(err).slice(0, 150)}) - ${kept ? "using the kept copy" : "left out"}`);
        out[key] = kept ?? {};
      }
      await sleep(300);
    }
    return out as Record<IndicatorKey, Record<string, Series>>;
  });
  const uhc = await cached("uhc-index", fetchUhc);
  const officialLanguages = await loadOfficialLanguages();
  const tax = await loadTaxRates();
  const wikiTax = await loadWikiTopTax();

  // GDP world rank among real economies only (the bulk endpoint also
  // returns aggregates like "World"/"Euro area", which have no ISO code).
  const realIso3 = new Set(Object.values(countryInfo).map((info) => info.iso3));
  const gdpRanked = Object.entries(series.gdpCurrent)
    .filter(([iso3]) => realIso3.has(iso3))
    .map(([iso3, s]) => [iso3, latest(s)] as const)
    .filter((e): e is readonly [string, number] => e[1] != null)
    .sort((a, b) => b[1] - a[1]);
  const gdpRank = new Map(gdpRanked.map(([iso3], i) => [iso3, i + 1]));

  const countries: Record<string, CountryRecord> = {};
  for (const [cc, info] of Object.entries(countryInfo)) {
    const iso3 = info.iso3;
    const get = (key: IndicatorKey) => (iso3 ? series[key][iso3] : undefined);
    const priceLevel = latest(get("priceLevel"));
    const gni = latest(get("gni"));
    const ppp = latest(get("ppp"));
    const politicalStability = latest(get("politicalStability"));
    const ruleOfLaw = latest(get("ruleOfLaw"));
    // The top income tax rate: the OECD's, else Wikipedia's (2026-12-05).
    const oecdTopTax = iso3 ? tax.personal[iso3] : undefined;
    const wikiTopTax = oecdTopTax ? undefined : wikiTax[WIKI_TAX_NAMES[cc] ?? wikiName(info.name)];

    // A figure the source doesn't have for this country stays null (shown
    // as "No data", left out of the scores) - never a stand-in value, bar
    // France's overseas departments (PART_OF below).
    countries[cc] = {
      name: info.name,
      demographics: {
        countryPopulation: latest(get("population")),
        // Population over land area (2026-12-12): the World Bank's own
        // density series is the same division, and its endpoint broke.
        countryPopulationDensityPerKm2: (() => {
          const pop = latest(get("population"));
          const land = latest(get("landArea"));
          return pop != null && land ? Math.round((pop / land) * 10) / 10 : null;
        })(),
        countryLandAreaKm2: latest(get("landArea")),
        countryAverageAge: getCountryMedianAge(cc),
        countryPopulationTrend5yrPct: pctChange(get("population")),
        countryOfficialLanguages: officialLanguages[cc] ?? null,
        countryMainReligion: getMainReligion(cc),
      },
      economy: {
        economicGrowth5yrGdpPct: pctChange(get("gdpLevel")),
        averageSalaryGbp: gni != null ? Math.round(gni * 0.79) : null,
        unemploymentRatePct: latest(get("unemployment")),
        inflationPct: round(latest(get("inflation")), 1),
        corporateTaxPct: iso3 ? tax.corporate[iso3]?.pct ?? null : null,
        corporateTaxYear: iso3 ? tax.corporate[iso3]?.year ?? null : null,
        personalTopTaxPct: oecdTopTax?.pct ?? wikiTopTax ?? null,
        personalTopTaxYear: oecdTopTax?.year ?? null,
        personalTopTaxSource: oecdTopTax ? "oecd" : wikiTopTax != null ? "wikipedia" : null,
        gdpSectorRanking: rankGdpSectors(latest(get("agriculture")), latest(get("industry")), latest(get("services"))),
        costOfLivingIndex: priceLevel != null ? normalise(priceLevel, RANGES.priceLevel.min, RANGES.priceLevel.max) : null,
        purchasingPowerIndex: ppp != null ? normalise(ppp, RANGES.ppp.min, RANGES.ppp.max) : null,
        gdpUsd: latest(get("gdpCurrent")),
        gdpWorldRank: iso3 ? gdpRank.get(iso3) ?? null : null,
        taxRevenuePctGdp: latest(get("taxRevenue")),
        currency: info.currencyCode ? { code: info.currencyCode, name: info.currencyName ?? info.currencyCode } : null,
      },
      safetyStability: {
        politicalStabilityScore: politicalStability != null ? Math.round(politicalStability) : null,
        ruleOfLawScore: ruleOfLaw != null ? Math.round(ruleOfLaw) : null,
        safetyTrend: trendFromPctChange(pctChange(get("politicalStability"))),
        homicideRatePer100k: latest(get("homicideRate")),
      },
      climateReadinessScore: getClimateReadiness(cc)?.gainScore ?? null,
      healthcareQualityScore: iso3 ? uhc[iso3] ?? null : null,
      lifeExpectancyYears: round(latest(get("lifeExpectancy")), 1),
      internetUsersPct: round(latest(get("internetUsers")), 1),
      pisaMathScore: round(latest(get("pisaMath")), 0),
      pisaReadingScore: round(latest(get("pisaReading")), 0),
      pisaScienceScore: round(latest(get("pisaScience")), 0),
      gniPerCapitaUsd: gni,
      capital: info.capital,
      pm25NationalEstimate: null, // filled in by build.ts where needed
    };
  }
  // France's overseas departments are France - same state, law, courts
  // and currency - but GeoNames gives each its own country code while the
  // World Bank counts them in France, so on their own they'd have no
  // Safety or Economy figures. They use France's (2026-10-11, on request),
  // and the pages say so (figuresFrom).
  for (const [cc, parent] of Object.entries(PART_OF)) {
    const child = countries[cc];
    const from = countries[parent];
    if (!child || !from) continue;
    child.economy = { ...from.economy, currency: child.economy.currency ?? from.economy.currency };
    child.safetyStability = { ...from.safetyStability };
    child.gniPerCapitaUsd = from.gniPerCapitaUsd;
    child.figuresFrom = from.name;
  }
  log("countries", `${Object.keys(countries).length} countries built`);
  return countries;
}

/** Réunion, Guadeloupe, Martinique, French Guiana, Mayotte -> France. */
const PART_OF: Record<string, string> = { RE: "FR", GP: "FR", MQ: "FR", GF: "FR", YT: "FR" };
