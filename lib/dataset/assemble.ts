import { getDaylightRange } from "@/lib/data-sources/daylight";
import { averageScores, computePiltriScore, normalise } from "@/lib/aggregation/scoring";
import type { CityExploreData, SectionKey, SectionScores } from "@/lib/types";
import { CRIME_KINDS, INSIDE_KINDS, WATER_STRESS_ARID, type CityRecord, type CountryRecord, type InsideKind } from "./schema";

/** Whether there's one in the city (or within 1 km of it) - null for a
 *  dataset from before 2026-10-29. */
const inCity = (city: CityRecord, kind: InsideKind): boolean | null =>
  city.insideCounts ? (city.insideCounts[INSIDE_KINDS.indexOf(kind)] ?? 0) !== 0 : null;

/** Reference ranges that normalise raw metrics onto 0-100 for the section
 *  scores. kpiRows.ts colours rows against the same ranges. */
export const RANGES = {
  gdpGrowth: { min: -10, max: 40 },
  unemployment: { min: 0, max: 25 },
  /** Inflation: closest to 2% a year (most central banks' target) is best,
   *  9 points away from it (11%, or -7%) scores 0 (2026-11-06, owner). */
  inflation: { ideal: 2, range: 9 },
  salary: { min: 2000, max: 90000 }, // GNI per capita, USD
  ppp: { min: 2000, max: 120000 },
  priceLevel: { min: 15, max: 130 },
  homicideRate: { min: 0, max: 30 },
  temperatureDistanceFrom20C: { min: 0, max: 20 },
  rainfallDistanceFromIdeal: { min: 0, max: 1000 },
  sunshineHrs: { min: 1200, max: 3800 },
  snowfallCm: { min: 0, max: 300 },
  /** WHO's guideline is 5 µg/m³; 50+ (Delhi, Lahore, Dhaka) scores 0. */
  pm25: { min: 5, max: 50 },
  pisaScore: { min: 350, max: 590 },
  // Local economy and tax (2026-11-21, owner: coloured and scored). Linear,
  // so the colours' thirds fall on: growth green from +2.3%/yr, red below
  // +0.7%; wealth green from 117% of the national figure, red below 84%;
  // corporate tax green up to 20%, red above 28%; top personal tax green up
  // to 35%, red above 45%.
  regionGrowth: { min: -1, max: 4 },
  regionWealth: { min: 50, max: 150 },
  // New businesses against the country's rate (2026-11-29): green from
  // 140% of it, red below 90%.
  newBusinesses: { min: 40, max: 190 },
  corporateTax: { min: 12, max: 36 },
  personalTax: { min: 25, max: 55 },
  // Tax revenue, % of GDP (2026-12-09, owner: lower is better): green up
  // to 16%, red above 24%.
  taxRevenue: { min: 8, max: 32 },
};

/** Amenities are shown and scored per resident: the places within 5 km of
 *  the centre per 1,000 people living within those 5 km (GHS-POP) - per
 *  10,000 for the rarer kinds, so they don't all read "0.0". `cap` scores
 *  100 on logScore: about the 95th percentile of all places (calibrated
 *  2026-09-28 - median / 95th: eating 1.5 / 6.8 per 1,000; parks 0.7 / 6.4,
 *  cultural 0.4 / 5.6, family 0 / 1.4 per 10,000). kpiRows.ts colours with
 *  the same scale. */
export const AMENITY_RATIOS = {
  restaurantsBars: { per: 1000, cap: 7 },
  parks: { per: 10000, cap: 6 },
  cultural: { per: 10000, cap: 5 },
  family: { per: 10000, cap: 1.5 },
  // The 95th percentile of the 2026-11-21 dataset (59.1; median 13.2),
  // as the others (recalibrated 2026-11-29 from a provisional 35).
  businesses: { per: 1000, cap: 60 },
};

/** Small islands the population grid undercounts are treated as having at
 *  least this many residents, so a handful of places can't produce an
 *  absurd ratio. */
const MIN_RESIDENTS = 1000;

/** People living within 5 km of the centre, from the density over that area. */
export function residentsWithin5km(densityPerKm2: number | null): number | null {
  return densityPerKm2 == null ? null : Math.round(densityPerKm2 * Math.PI * 25);
}

function perResidents(count: number | null, densityPerKm2: number | null, per: number): number | null {
  const residents = residentsWithin5km(densityPerKm2);
  if (count == null || residents == null) return null;
  return Math.round((count / Math.max(residents, MIN_RESIDENTS)) * per * 10) / 10;
}

/** 0-100 on a log scale, `cap` scoring 100: each doubling counts about the
 *  same, so the step from none to a few matters more than from many to
 *  more. */
export function logScore(value: number, cap: number): number {
  return normalise(Math.log10(1 + value), 0, Math.log10(1 + cap));
}

/** Coastal flood / sea-level-rise exposure proxies (see ClimateFields).
 *  Null (not "Low") when an input is missing. */
function exposure(
  elevationM: number | null,
  coastKm: number | null,
  high: { elev: number; km: number },
  moderate: { elev: number; km: number }
): "High" | "Moderate" | "Low" | null {
  if (elevationM == null || coastKm == null) return null;
  if (elevationM <= high.elev && coastKm <= high.km) return "High";
  if (elevationM <= moderate.elev && coastKm <= moderate.km) return "Moderate";
  return "Low";
}

/** Armed conflict within 50 km over 5 years (UCDP events): none scores
 *  100, falling on a log scale to 0 at CONFLICT_CAP events or more. */
const CONFLICT_CAP = 200;
/** Recorded crime against the country's own rate: a kind at 36% of the
 *  national rate or less scores 100, at 250% or more 0 - the national rate
 *  itself 70 (2026-12-12, owner: Chantilly, a safe town, scored as unsafe;
 *  it was 40-190%, national 60, 1.2x already poor). */
export const CRIME_VS_NATIONAL = { min: 36, max: 250 };

/** Restaurants and bars per 1,000 residents of a typical town (Creil,
 *  Sevran: 2-3). */
const TYPICAL_RESTAURANTS_BARS_PER_1K = 3;

/** How much a town's crime rates are overstated by its visitors (2026-12-12,
 *  owner: Chantilly, Biarritz, Cannes): crimes are counted where they
 *  happen but divided by residents only, so a château, a racecourse or a
 *  beach front pushes them up. Its restaurants and bars per resident say how
 *  many come: twice the typical number divides the rates by 1.4 (the square
 *  root), 1.5 at most; 1 for an ordinary town. Only for the crimes visitors
 *  bring (VISITOR_KINDS): thefts, vehicle crime, vandalism - violence and
 *  burglaries are counted as they are. */
export function visitorFactor(restaurantsBarsPer1k: number | null | undefined): number {
  if (restaurantsBarsPer1k == null || !(restaurantsBarsPer1k > TYPICAL_RESTAURANTS_BARS_PER_1K)) return 1;
  return Math.min(1.5, Math.sqrt(restaurantsBarsPer1k / TYPICAL_RESTAURANTS_BARS_PER_1K));
}
/** The CRIME_KINDS visitorFactor applies to. */
export const VISITOR_KINDS = new Set<number>([CRIME_KINDS.indexOf("theft"), CRIME_KINDS.indexOf("vehicle"), CRIME_KINDS.indexOf("vandalism")]);

/** A town's recorded crime as one Safety input: the average of its kinds
 *  scored against the country, its visitors allowed for (visitorFactor) -
 *  null without its own figures. */
export function crimeScore(rates: (number | null)[] | null, national: (number | null)[] | null, visitors = 1): number | null {
  if (!rates || !national) return null;
  const scores: number[] = [];
  rates.forEach((rate, k) => {
    const nat = national[k];
    if (rate == null || rate < 0 || !nat) return;
    scores.push(normalise((rate / (VISITOR_KINDS.has(k) ? visitors : 1) / nat) * 100, CRIME_VS_NATIONAL.min, CRIME_VS_NATIONAL.max, true));
  });
  return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
}

const conflictScore = (events: number) => 100 * (1 - Math.min(1, Math.log10(1 + events) / Math.log10(1 + CONFLICT_CAP)));

/** Water stress for the river basin (WRI Aqueduct 4.0; 2026-11-07, owner):
 *  up to 10% of the renewed water used scores 100, then a quarter less
 *  for each doubling - 20% (WRI's "medium-high" from here) 75, 40%
 *  ("high") 50, 80% ("extremely high") 25, 160%+ 0. An arid basin with
 *  little water used scores 25: little water to draw on. */
export function waterStressScore(pct: number): number {
  if (pct === WATER_STRESS_ARID) return 25;
  if (pct <= 10) return 100;
  return Math.max(0, 100 - 25 * Math.log2(pct / 10));
}

/** Groundwater for the river basin and aquifer: stable or rising scores
 *  100, falling to 75 at 2 cm a year (WRI's "medium-high" from here), then
 *  a quarter less for each doubling - 4 cm ("high") 50, 8 cm ("extremely
 *  high") 25, 16 cm+ 0. */
export function groundwaterScore(cmPerYear: number): number {
  if (cmPerYear <= 0) return 100;
  if (cmPerYear <= 2) return 100 - 12.5 * cmPerYear;
  return Math.max(0, 75 - 25 * Math.log2(cmPerYear / 2));
}

/** The river basin's water, one Environment figure: the worse of water
 *  stress and the groundwater trend - water is as secure as its weaker
 *  side, and a stable water table (four places in five) shouldn't lift a
 *  score on its own. */
function waterScore(stressPct: number | null, groundwaterCmYr: number | null): number | null {
  const parts = [stressPct == null ? null : waterStressScore(stressPct), groundwaterCmYr == null ? null : groundwaterScore(groundwaterCmYr)].filter(
    (v): v is number => v != null
  );
  return parts.length ? Math.min(...parts) : null;
}

/** A hospital in the city (or within 1 km of it) scores 100; otherwise the
 *  score falls with the distance to the nearest one, to 0 at
 *  HOSPITAL_FAR_KM. */
const HOSPITAL_FAR_KM = 50;
function healthcareAccess(hospital: { count: number; nearestKm: number | null } | undefined): number | null {
  if (!hospital) return null;
  if (hospital.count !== 0) return 100;
  return hospital.nearestKm == null ? 0 : 100 * Math.max(0, 1 - hospital.nearestKm / HOSPITAL_FAR_KM);
}

/** How near is near for places people travel to - a beach, mountains, a
 *  forest, an airport (2026-10-30, owner: "should be a positive in the
 *  score"): green (and full marks) in the city or within goodKm, amber
 *  to okKm, red beyond. Airports are within reach rather than in the city
 *  (AIRPORT_REACH_KM), so they're judged by the nearest one's distance. */
export const NEARNESS: Partial<Record<InsideKind, { goodKm: number; okKm: number }>> = {
  beach: { goodKm: 15, okKm: 50 },
  lakeBeach: { goodKm: 10, okKm: 30 },
  mountain: { goodKm: 30, okKm: 80 },
  forest: { goodKm: 10, okKm: 30 },
  intlAirport: { goodKm: 50, okKm: 120 },
  localAirport: { goodKm: 40, okKm: 100 },
};
/** Airports count within this of the centre, not in the city: they sit
 *  outside towns (2026-10-30, owner: London's Gatwick, Luton...). */
export const AIRPORT_REACH_KM = 80;

/** 0-100 for how near the nearest one is (NEARNESS): 100 in the city or
 *  within goodKm, 50 at okKm, 0 at twice okKm. */
export function nearnessScore(kind: InsideKind, figure: { count: number; nearestKm: number | null } | undefined): number | null {
  const near = NEARNESS[kind];
  if (!near || !figure) return null;
  const inCityCounts = kind !== "intlAirport" && kind !== "localAirport";
  if (inCityCounts && figure.count !== 0) return 100;
  const km = figure.nearestKm;
  if (km == null) return 0;
  if (km <= near.goodKm) return 100;
  if (km <= near.okKm) return 100 - (50 * (km - near.goodKm)) / (near.okKm - near.goodKm);
  return Math.max(0, 50 - (50 * (km - near.okKm)) / near.okKm);
}

/** Nature within reach: water (sea or lake beach, the nearer), mountains
 *  and a forest, averaged. */
function natureNearby(inside: CityExploreData["liveability"]["inside"]): number | null {
  if (!inside) return null;
  const water = Math.max(nearnessScore("beach", inside.beach) ?? 0, nearnessScore("lakeBeach", inside.lakeBeach) ?? 0);
  const parts = [water, nearnessScore("mountain", inside.mountain), nearnessScore("forest", inside.forest)].filter((v): v is number => v != null);
  return parts.length ? parts.reduce((a, b) => a + b, 0) / parts.length : null;
}

/** Everyday services in the city: the share of these it has. */
const EVERYDAY: InsideKind[] = ["train", "bus", "school", "nursery"];
function everydayServices(inside: CityExploreData["liveability"]["inside"]): number | null {
  if (!inside) return null;
  return (100 * EVERYDAY.filter((kind) => (inside[kind]?.count ?? 0) !== 0).length) / EVERYDAY.length;
}

/** Each section's 0-100 sub-scores, null where the input is missing.
 *  As local as the data allows (2026-10-30, owner: "the Piltri score should
 *  be as local as possible"): Environment is all the place's own; Safety
 *  adds armed conflict nearby to the country's figures, Quality of Life
 *  healthcare access, everyday services and an airport within reach;
 *  Environment nature within reach and its river basin's water
 *  (2026-11-07).
 *
 *  Each section's inputs are split into the country's figures and the
 *  place's own (its town, area or region - the closest there is): the
 *  place's count twice as much (2026-11-28, owner: "a heavier weight on
 *  city scores rather than country ones ... twice more"), see sectionScore. */
interface SectionParts {
  country: (number | null)[];
  local: (number | null)[];
}

function sectionInputs(data: CityExploreData, gniPerCapitaUsd: number | null): Record<SectionKey, SectionParts> {
  const e = data.economy;
  const s = data.safetyStability;
  const c = data.climate;
  const l = data.liveability;
  const pisa = [l.pisaMathScore, l.pisaReadingScore, l.pisaScienceScore].filter((v): v is number => v != null);
  const pisaAverage = pisa.length ? pisa.reduce((a, b) => a + b, 0) / pisa.length : null;
  const orNull = (v: number | null, f: (n: number) => number) => (v == null ? null : f(v));

  return {
    economy: {
      country: [
      orNull(e.economicGrowth5yrGdpPct, (v) => normalise(v, RANGES.gdpGrowth.min, RANGES.gdpGrowth.max)),
      orNull(e.unemploymentRatePct, (v) => normalise(v, RANGES.unemployment.min, RANGES.unemployment.max, true)),
      orNull(e.inflationPct ?? null, (v) => normalise(Math.abs(v - RANGES.inflation.ideal), 0, RANGES.inflation.range, true)),
      orNull(gniPerCapitaUsd, (v) => normalise(v, RANGES.salary.min, RANGES.salary.max)),
      // A high cost of living scores well (2026-12-09, owner: "High cost of
      // living is good; low tax is good"): dear prices go with rich places.
      // Purchasing power went (2026-12-12, owner): income per head again,
      // as the average salary - national wealth counted twice.
      e.costOfLivingIndex,
      orNull(e.taxRevenuePctGdp, (v) => normalise(v, RANGES.taxRevenue.min, RANGES.taxRevenue.max, true)),
      // The tax figures count only where they exist (2026-11-21): often
      // missing (top personal tax: OECD members only), they must not push a
      // place below hasEnoughFigures' half. So do the local ones.
      ...[
        orNull(e.corporateTaxPct ?? null, (v) => normalise(v, RANGES.corporateTax.min, RANGES.corporateTax.max, true)),
        orNull(e.personalTopTaxPct ?? null, (v) => normalise(v, RANGES.personalTax.min, RANGES.personalTax.max, true)),
      ].filter((v) => v != null),
      ],
      local: [
        orNull(e.regionGrowthPctYr ?? null, (v) => normalise(v, RANGES.regionGrowth.min, RANGES.regionGrowth.max)),
        orNull(e.regionGdpVsNationalPct ?? null, (v) => normalise(v, RANGES.regionWealth.min, RANGES.regionWealth.max)),
        // Unemployment against the country's (as crime), income as % of it (as regional wealth).
        orNull(e.unemploymentPct != null && e.unemploymentNationalPct ? (e.unemploymentPct / e.unemploymentNationalPct) * 100 : null, (v) => normalise(v, CRIME_VS_NATIONAL.min, CRIME_VS_NATIONAL.max, true)),
        orNull(e.incomeVsNationalPct ?? null, (v) => normalise(v, RANGES.regionWealth.min, RANGES.regionWealth.max)),
        // Poverty against the country's, as unemployment.
        orNull(e.povertyPct != null && e.povertyNationalPct ? (e.povertyPct / e.povertyNationalPct) * 100 : null, (v) => normalise(v, CRIME_VS_NATIONAL.min, CRIME_VS_NATIONAL.max, true)),
        orNull(e.businessesPer1k ?? null, (v) => logScore(v, AMENITY_RATIOS.businesses.cap)),
        // New businesses against the country's rate (2026-11-29).
        orNull(e.newBusinessesPer1k != null && e.newBusinessesNationalPer1k ? (e.newBusinessesPer1k / e.newBusinessesNationalPer1k) * 100 : null, (v) => normalise(v, RANGES.newBusinesses.min, RANGES.newBusinesses.max)),
      ].filter((v) => v != null),
    },
    safetyStability: {
      country: [
      s.politicalStabilityScore,
      s.ruleOfLawScore,
      orNull(s.homicideRatePer100k, (v) => normalise(v, RANGES.homicideRate.min, RANGES.homicideRate.max, true)),
      // Armed conflict nearby is local, but its absence says little about a
      // town's safety (scores 100 almost everywhere): doubled, it lifted
      // whole countries (2026-11-28 test: Libya, Venezuela +20). Counted
      // with the country's figures.
      orNull(s.conflictEvents5yr ?? null, conflictScore),
      ],
      local: [
      // Only where the town has its own figures (as the economy's newer inputs).
      ...[crimeScore(s.crimeRates ?? null, s.crimeNationalRates ?? null, visitorFactor(l.restaurantsBarsPer1k))].filter((v) => v != null),
      ],
    },
    // All the place's own.
    climate: {
      country: [],
      local: [
      orNull(c.avgAnnualTemperatureC, (v) => normalise(Math.abs(v - 20), RANGES.temperatureDistanceFrom20C.min, RANGES.temperatureDistanceFrom20C.max, true)),
      orNull(c.avgAnnualRainfallMm, (v) => normalise(Math.abs(v - 1000), RANGES.rainfallDistanceFromIdeal.min, RANGES.rainfallDistanceFromIdeal.max, true)),
      orNull(c.avgAnnualSunshineHrs, (v) => normalise(v, RANGES.sunshineHrs.min, RANGES.sunshineHrs.max)),
      orNull(c.avgAnnualSnowfallCm, (v) => normalise(v, RANGES.snowfallCm.min, RANGES.snowfallCm.max, true)),
      orNull(c.avgAnnualPm25, (v) => normalise(v, RANGES.pm25.min, RANGES.pm25.max, true)),
      natureNearby(l.inside),
      waterScore(c.waterStressPct ?? null, c.groundwaterTrendCmYr ?? null),
      ],
    },
    liveability: {
      local: [
      orNull(l.restaurantsBarsPer1k, (v) => logScore(v, AMENITY_RATIOS.restaurantsBars.cap)),
      orNull(l.parksPer10k, (v) => logScore(v, AMENITY_RATIOS.parks.cap)),
      orNull(l.culturalVenuesPer10k, (v) => logScore(v, AMENITY_RATIOS.cultural.cap)),
      orNull(l.familyActivitiesPer10k, (v) => logScore(v, AMENITY_RATIOS.family.cap)),
      healthcareAccess(l.inside?.hospital),
      everydayServices(l.inside),
      nearnessScore("intlAirport", l.inside?.intlAirport),
      ],
      country: [
      l.healthcareQualityScore,
      // Countries that don't sit PISA get ~the OECD average, so not
      // participating neither rewards nor penalises them.
      normalise(pisaAverage ?? 470, RANGES.pisaScore.min, RANGES.pisaScore.max),
      ],
    },
  };
}

/** How much more the place's own figures count than the country's. */
export const LOCAL_WEIGHT = 2;
/** Safety's own: recorded crime alone, as much as the country's figures
 *  (2026-12-12, owner: one noisy figure outweighed four steady ones). */
const LOCAL_WEIGHT_BY_SECTION: Partial<Record<SectionKey, number>> = { safetyStability: 1 };

/** A section's score: the country's figures' average and the place's
 *  own, the place's counting LOCAL_WEIGHT times as much - or whichever of
 *  the two exists. */
function sectionScore({ country, local }: SectionParts, weight = LOCAL_WEIGHT): number {
  const known = (values: (number | null)[]) => values.some((v) => v != null && !Number.isNaN(v));
  if (!known(local)) return averageScores(country);
  if (!known(country)) return averageScores(local);
  return (averageScores(country) + weight * averageScores(local)) / (1 + weight);
}

const SECTION_KEYS: SectionKey[] = ["economy", "safetyStability", "climate", "liveability"];

/** A section is scored only from at least half its figures (2026-10-11):
 *  an average of one or two misleads - North Korea's economy, from its
 *  unemployment rate alone, scored 86. */
export function hasEnoughFigures(values: (number | null)[]): boolean {
  const known = values.filter((v) => v != null && !Number.isNaN(v)).length;
  return known >= Math.ceil(values.length / 2);
}

/** Section scores. Missing inputs are left out of a section's average
 *  (averageScores skips nulls) rather than counted as zero. A section
 *  without enough figures (hasEnoughFigures) scores a neutral 50 - so the
 *  overall score isn't skewed - and is listed in `withoutData`, which the
 *  pages show as "No data". */
function scoreSections(data: CityExploreData, gniPerCapitaUsd: number | null): { scores: SectionScores; withoutData: SectionKey[] } {
  const inputs = sectionInputs(data, gniPerCapitaUsd);
  const withoutData = SECTION_KEYS.filter((key) => !hasEnoughFigures([...inputs[key].country, ...inputs[key].local]));
  const score = (key: SectionKey) => (withoutData.includes(key) ? 50 : sectionScore(inputs[key], LOCAL_WEIGHT_BY_SECTION[key] ?? LOCAL_WEIGHT));
  return {
    scores: {
      economy: score("economy"),
      safetyStability: score("safetyStability"),
      climate: score("climate"),
      liveability: score("liveability"),
    },
    withoutData,
  };
}

/** Merges one city's row with its country's record into the CityExploreData
 *  shape every page consumes - pure and cheap, so it runs in the browser
 *  (and in the pipeline, for ranks and Advanced Search columns). */
export function assembleCityExploreData(
  countryCode: string,
  city: CityRecord,
  country: CountryRecord,
  datasetGeneratedAt: string,
  totalCities?: number
): CityExploreData {
  const monthly =
    city.monthlyHighC && city.monthlyLowC && city.monthlyRainMm
      ? { highC: city.monthlyHighC, lowC: city.monthlyLowC, rainMm: city.monthlyRainMm }
      : null;
  const data: CityExploreData = {
    cityId: city.id,
    cityName: city.name,
    region: city.region,
    country: country.name,
    countryCode,
    countryFiguresFrom: country.figuresFrom ?? null,
    lat: city.lat,
    lng: city.lng,
    demographics: {
      ...country.demographics,
      cityPopulation: city.population,
      cityDensityPerKm2: city.densityPerKm2,
      timezone: city.timezone,
      cityMedianAge: city.medianAge ?? null,
      cityPopulationGrowth5yrPct: city.populationGrowth5yrPct ?? null,
    },
    economy: {
      ...country.economy,
      regionGdpPerHeadPpp: city.regionGdpPerHeadPpp ?? null,
      regionGdpYear: city.regionGdpYear ?? null,
      regionGdpArea: city.regionGdpArea ?? null,
      unemploymentPct: city.unemploymentPct ?? null,
      unemploymentNationalPct: city.unemploymentNationalPct ?? null,
      unemploymentYear: city.unemploymentYear ?? null,
      unemploymentArea: city.unemploymentArea ?? null,
      incomeMedian: city.incomeMedian ?? null,
      incomeVsNationalPct: city.incomeVsNationalPct ?? null,
      incomeYear: city.incomeYear ?? null,
      incomeArea: city.incomeArea ?? null,
      economySource: city.economySource ?? null,
      povertyPct: city.povertyPct ?? null,
      povertyNationalPct: city.povertyNationalPct ?? null,
      povertyYear: city.povertyYear ?? null,
      povertyArea: city.povertyArea ?? null,
      newBusinessesPer1k: city.newBusinessesPer1k ?? null,
      newBusinessesNationalPer1k: city.newBusinessesNationalPer1k ?? null,
      newBusinessesYear: city.newBusinessesYear ?? null,
      newBusinessesArea: city.newBusinessesArea ?? null,
      affluencePct: city.affluencePct ?? null,
      regionGdpVsNationalPct: city.regionGdpVsNationalPct ?? null,
      regionGrowthPctYr: city.regionGrowthPctYr,
      regionGrowthFromYear: city.regionGrowthFromYear,
      regionGrowthToYear: city.regionGrowthToYear,
      regionGrowthArea: city.regionGrowthArea,
      regionGrowthNationalPctYr: city.regionGrowthNationalPctYr,
      businessesWithin5km: city.businessesWithin5km,
      businessesPer1k: city.businessesWithin5km == null ? city.businessesWithin5km : perResidents(city.businessesWithin5km, city.densityPerKm2, AMENITY_RATIOS.businesses.per),
    },
    safetyStability: {
      ...country.safetyStability,
      conflictEvents5yr: city.conflictEvents5yr ?? null,
      conflictDeaths5yr: city.conflictDeaths5yr ?? null,
      crimeRates: city.crimeRates ?? null,
      crimeNationalRates: city.crimeNationalRates ?? null,
      crimeYears: city.crimeYears ?? null,
      crimeSource: city.crimeSource ?? null,
      crimeArea: city.crimeArea ?? null,
    },
    climate: {
      avgAnnualTemperatureC: city.avgAnnualTemperatureC,
      avgAnnualRainfallMm: city.avgAnnualRainfallMm,
      avgAnnualSunshineHrs: city.avgAnnualSunshineHrs,
      avgAnnualSnowfallCm: city.avgAnnualSnowfallCm,
      koppenCode: city.koppenCode,
      koppenCode2085: city.koppenCode2085,
      avgAnnualHumidityPct: city.avgAnnualHumidityPct,
      hottestMonthHighC: city.hottestMonthHighC,
      coldestMonthLowC: city.coldestMonthLowC,
      monthly,
      elevationM: city.elevationM,
      avgAnnualPm25: city.avgAnnualPm25 ?? country.pm25NationalEstimate,
      avgAnnualPm25IsNational: city.avgAnnualPm25 == null && country.pm25NationalEstimate != null,
      avgAnnualUvIndexMax: city.avgAnnualUvIndexMax,
      waterStressPct: city.waterStressPct ?? null,
      groundwaterTrendCmYr: city.groundwaterTrendCmYr ?? null,
      earthquakeCount50yr: city.earthquakeCount50yr,
      distanceToVolcanoKm: city.distanceToVolcanoKm,
      coastalFloodExposure: exposure(city.elevationM, city.distanceToCoastKm, { elev: 5, km: 2 }, { elev: 15, km: 10 }),
      seaLevelRiseExposure: exposure(city.elevationM, city.distanceToCoastKm, { elev: 2, km: 10 }, { elev: 10, km: 25 }),
      climateReadinessScore: country.climateReadinessScore,
      ...getDaylightRange(city.lat),
    },
    liveability: {
      restaurantsBarsWithin5km: city.restaurantsBarsWithin5km,
      parksWithin5km: city.parksWithin5km,
      culturalVenuesWithin5km: city.culturalVenuesWithin5km,
      familyActivitiesWithin5km: city.familyActivitiesWithin5km,
      restaurantsBarsPer1k: perResidents(city.restaurantsBarsWithin5km, city.densityPerKm2, AMENITY_RATIOS.restaurantsBars.per),
      parksPer10k: perResidents(city.parksWithin5km, city.densityPerKm2, AMENITY_RATIOS.parks.per),
      culturalVenuesPer10k: perResidents(city.culturalVenuesWithin5km, city.densityPerKm2, AMENITY_RATIOS.cultural.per),
      familyActivitiesPer10k: perResidents(city.familyActivitiesWithin5km, city.densityPerKm2, AMENITY_RATIOS.family.per),
      healthcareQualityScore: country.healthcareQualityScore,
      // In the city (or within 1 km of it) where the dataset says so
      // (2026-10-29), as the city page does - Advanced search filters on
      // these; within 5 km of the centre before.
      hasTrainStation: inCity(city, "train") ?? city.hasTrainStation,
      hasSubway: inCity(city, "metro") ?? city.hasSubway,
      hasTramway: inCity(city, "tram") ?? city.hasTramway,
      hasAirport: city.hasAirport,
      hasBusStation: inCity(city, "bus") ?? city.hasBusStation,
      hasSchool: inCity(city, "school") ?? city.hasSchool,
      hasUniversity: inCity(city, "university") ?? city.hasUniversity,
      hasNursery: inCity(city, "nursery") ?? city.hasNursery,
      hasCareHome: inCity(city, "careHome") ?? city.hasCareHome,
      hasPort: inCity(city, "port") ?? city.hasPort,
      hasHospital: inCity(city, "hospital"),
      broadbandDownloadMbps: city.broadbandDownloadMbps,
      broadbandRadiusKm: city.broadbandRadiusKm,
      mobileDownloadMbps: city.mobileDownloadMbps,
      mobileRadiusKm: city.mobileRadiusKm,
      distanceToBeachKm: city.distanceToBeachKm,
      distanceToLakeBeachKm: city.distanceToLakeBeachKm ?? null,
      distanceToMountainKm: city.distanceToMountainKm,
      distanceToForestKm: city.distanceToForestKm,
      distanceToCapitalKm: city.distanceToCapitalKm,
      distanceToAirportKm: city.distanceToAirportKm,
      distanceToIntlAirportKm: city.distanceToIntlAirportKm ?? null,
      distanceToLocalAirportKm: city.distanceToLocalAirportKm ?? null,
      distanceToTrainStationKm: city.distanceToTrainStationKm,
      distanceToHospitalKm: city.distanceToHospitalKm ?? null,
      inside: city.insideCounts
        ? Object.fromEntries(INSIDE_KINDS.map((kind, k) => [kind, { count: city.insideCounts![k] ?? 0, nearestKm: city.insideNearestKm?.[k] ?? null }]))
        : undefined,
      nearestLargeCity:
        city.nearestLargeCityName != null && city.nearestLargeCityKm != null
          ? { name: city.nearestLargeCityName, km: city.nearestLargeCityKm }
          : null,
      lifeExpectancyYears: country.lifeExpectancyYears,
      internetUsersPct: country.internetUsersPct,
      pisaMathScore: country.pisaMathScore,
      pisaReadingScore: country.pisaReadingScore,
      pisaScienceScore: country.pisaScienceScore,
    },
    sectionScores: { economy: 0, safetyStability: 0, climate: 0, liveability: 0 },
    sectionsWithoutData: [],
    piltriScore: 0,
    lastUpdated: datasetGeneratedAt,
    photo: city.photo ?? null,
  };
  const { scores, withoutData } = scoreSections(data, country.gniPerCapitaUsd);
  data.sectionScores = scores;
  data.sectionsWithoutData = withoutData;
  data.piltriScore = computePiltriScore(data.sectionScores);
  if (totalCities && city.rankPiltri != null && city.rankEconomy != null && city.rankSafetyStability != null && city.rankClimate != null && city.rankLiveability != null) {
    data.ranks = {
      piltri: city.rankPiltri,
      economy: city.rankEconomy,
      safetyStability: city.rankSafetyStability,
      climate: city.rankClimate,
      liveability: city.rankLiveability,
      outOf: totalCities,
    };
  }
  return data;
}

/** Roads run ~30% longer than the straight line. */
export const ROAD_DETOUR_FACTOR = 1.3;

/** Estimated minutes by car for a straight-line distance - there's no
 *  routing engine (by design: no live API), so it's a disclosed estimate:
 *  roads ~30% longer, the first 10 km at ~30 km/h (town), the next 40 at
 *  ~60, the rest at ~100 (main roads) - Paris to the coast (149 km) comes
 *  out at ~2 h 25 (real: ~2 h 15). Used by the distance rows, pin mode,
 *  directions and the "distance from city centre" filters alike. */
export function driveMinutes(straightKm: number | null): number | null {
  if (straightKm == null) return null;
  const road = straightKm * ROAD_DETOUR_FACTOR;
  const town = Math.min(road, 10);
  const regional = Math.min(Math.max(road - 10, 0), 40);
  const main = Math.max(road - 50, 0);
  return Math.max(1, Math.round((town / 30 + regional / 60 + main / 100) * 60));
}

/** "25 min" / "1 h 35 min" / "4 h" - rounded to 5 minutes past an hour. */
export function formatDriveTime(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const rounded = Math.round(minutes / 5) * 5;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
