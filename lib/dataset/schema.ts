import type { EconomyFields, SafetyStabilityFields } from "@/lib/types";
import type { PhotoTuple } from "@/lib/placePhoto";

/**
 * The precomputed dataset's on-disk shape, shared by the offline pipeline
 * (pipeline/, which writes it) and the website (lib/dataset/, which reads
 * it in the browser). Every value is computed offline from free bulk
 * downloads - see pipeline/README.md for sources and cadence. The site
 * serves the files as static assets from its own CDN (/data/<version>/),
 * so reading a city is one cached file fetch, with no server code at all.
 *
 * Bump DATASET_SCHEMA_VERSION whenever CITY_FIELDS is reordered or a file
 * layout changes - the build refuses a dataset built for a different
 * schema. (Appending a field, or adding an optional file, doesn't need a
 * bump: older datasets read the new value as null.)
 */
export const DATASET_SCHEMA_VERSION = 3;

/** Public Supabase Storage bucket the pipeline publishes to; the site's
 *  build step (scripts/sync-dataset.mjs) copies the current version from
 *  there into public/data/. */
export const DATA_BUCKET = "piltri-data";

/** City ids are `${name}-${countryCode}` slugs - derivable, so they're not
 *  stored on every row. A smaller town sharing its name with a bigger one
 *  in the same country gets a qualifier too ("clinton-iowa-us", see
 *  disambiguatedCityId), and that id is stored: CityRecord.customId, the
 *  6th item of a search entry, AdvPlaces.customIds. */
export function cityIdFor(name: string, countryCode: string): string {
  return `${name}-${countryCode}`.toLowerCase().replace(/\s+/g, "-");
}

/** The id of a town whose plain id is taken by a bigger namesake: name,
 *  qualifier (its region, or failing that its GeoNames id), country. */
export function disambiguatedCityId(name: string, qualifier: string, countryCode: string): string {
  return cityIdFor(`${name}-${qualifier}`, countryCode).replace(/-+/g, "-");
}

/** Countries' cities are split into chunks of about this many, so opening
 *  one city downloads a few KB rather than a whole country (the US has
 *  ~4,600 cities). A city's chunk is a hash of its id - findable from the
 *  id alone, no index file needed. */
export const CITY_CHUNK_SIZE = 250;

export function cityChunk(cityId: string, chunkCount: number): number {
  // FNV-1a, 32-bit.
  let hash = 0x811c9dc5;
  for (let i = 0; i < cityId.length; i++) {
    hash ^= cityId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % chunkCount;
}

/** Pin mode's points (airports, stations, beaches, coast, peaks, towns)
 *  are published in 5°x5° tiles. */
export const POI_TILE_DEG = 5;

export function tileKey(lat: number, lng: number): string {
  return `${Math.floor(lat / POI_TILE_DEG)}_${Math.floor(lng / POI_TILE_DEG)}`;
}

/** Country-level values - identical for every city in the country, so
 *  stored once per country (countries.json). */
export interface CountryRecord {
  name: string;
  demographics: {
    countryPopulation: number | null;
    countryPopulationDensityPerKm2: number | null;
    countryLandAreaKm2: number | null;
    countryAverageAge: number | null;
    countryPopulationTrend5yrPct: number | null;
    countryOfficialLanguages: string[] | null;
    /** Largest religious group (CIA World Factbook; 2026-11-14) - absent in
     *  datasets built before. */
    countryMainReligion?: { name: string; pct: number | null; year: string | null } | null;
  };
  economy: EconomyFields;
  safetyStability: SafetyStabilityFields;
  climateReadinessScore: number | null;
  healthcareQualityScore: number | null;
  lifeExpectancyYears: number | null;
  internetUsersPct: number | null;
  pisaMathScore: number | null;
  pisaReadingScore: number | null;
  pisaScienceScore: number | null;
  /** Raw GNI per capita (USD) - the Economy score is calibrated against
   *  this; averageSalaryGbp is the displayed, converted figure. */
  gniPerCapitaUsd: number | null;
  capital: { name: string; lat: number; lng: number } | null;
  /** WHO national PM2.5 estimate - set only for countries the satellite
   *  map doesn't cover at all (small island nations), as their cities'
   *  fallback. */
  pm25NationalEstimate: number | null;
  /** Set when the Safety and Economy figures are another country's (a
   *  French overseas department uses France's - pipeline/countries.ts). */
  figuresFrom?: string | null;
}

/** City-level values, stored as one compact array per city in exactly this
 *  order (keyed objects would be several times larger). */
export const CITY_FIELDS = [
  "name",
  "region",
  "lat",
  "lng",
  "population",
  "elevationM",
  "timezone",
  "densityPerKm2",
  "avgAnnualTemperatureC",
  "avgAnnualRainfallMm",
  "avgAnnualSunshineHrs",
  "avgAnnualSnowfallCm",
  "avgAnnualHumidityPct",
  "koppenCode",
  "koppenCode2085",
  "hottestMonthHighC",
  "coldestMonthLowC",
  "monthlyHighC",
  "monthlyLowC",
  "monthlyRainMm",
  "avgAnnualPm25",
  "avgAnnualUvIndexMax",
  "earthquakeCount50yr",
  "distanceToVolcanoKm",
  "distanceToCoastKm",
  "distanceToBeachKm",
  "distanceToMountainKm",
  "distanceToForestKm",
  "distanceToCapitalKm",
  "distanceToAirportKm",
  "distanceToTrainStationKm",
  "nearestLargeCityName",
  "nearestLargeCityKm",
  "restaurantsBarsWithin5km",
  "parksWithin5km",
  "culturalVenuesWithin5km",
  "familyActivitiesWithin5km",
  "hasTrainStation",
  "hasSubway",
  "hasTramway",
  "hasAirport",
  "hasBusStation",
  "hasSchool",
  "hasUniversity",
  "broadbandDownloadMbps",
  "broadbandRadiusKm",
  "mobileDownloadMbps",
  "mobileRadiusKm",
  "rankPiltri",
  "rankEconomy",
  "rankSafetyStability",
  "rankClimate",
  "rankLiveability",
  // Added later: new fields go at the end, so a dataset built before them
  // still decodes (the missing values read as null) - no schema bump.
  "hasNursery",
  "hasCareHome",
  // Set only when the id isn't the plain name-country one (cityIdFor).
  "customId",
  "hasPort",
  "distanceToLakeBeachKm",
  "distanceToIntlAirportKm",
  "distanceToLocalAirportKm",
  // Local versions of country figures (2026-10-24, phase 1).
  "populationGrowth5yrPct",
  "medianAge",
  "distanceToHospitalKm",
  "conflictEvents5yr",
  "conflictDeaths5yr",
  "regionGdpPerHeadPpp",
  "regionGdpYear",
  "regionGdpVsNationalPct",
  // In the city or within 1 km of it (2026-10-29), one entry per
  // INSIDE_KINDS kind.
  "insideCounts",
  "insideNearestKm",
  // Water, for the river basin (2026-11-07, WRI Aqueduct 4.0).
  "waterStressPct",
  "groundwaterTrendCmYr",
  // A photo (2026-11-14, Wikimedia Commons via Wikidata - lib/placePhoto.ts).
  "photo",
  // Economic growth of the region (2026-11-20, OECD Regional Database): real
  // GDP, average % a year over the 10 years to the latest reported year.
  "regionGrowthPctYr",
  "regionGrowthFromYear",
  "regionGrowthToYear",
  "regionGrowthArea",
  "regionGrowthNationalPctYr",
  // Businesses within 5 km (2026-11-21, Overture places).
  "businessesWithin5km",
  // Recorded crime by town (2026-11-21, pipeline/crime.ts).
  "crimeRates",
  "crimeNationalRates",
  "crimeYears",
  "crimeSource",
  // The area the crime figures are for, when not the place itself (2026-11-22).
  "crimeArea",
  // The region of the regional wealth figure (2026-11-22, OECD).
  "regionGdpArea",
  // The local economy (2026-11-22, pipeline/localEconomy.ts): unemployment
  // and median household income beside the country's, and whose figures.
  "unemploymentPct",
  "unemploymentNationalPct",
  "unemploymentYear",
  "unemploymentArea",
  "incomeMedian",
  "incomeVsNationalPct",
  "incomeYear",
  "incomeArea",
  "economySource",
  // The share of residents in poverty (2026-11-28, owner: "people on
  // benefits"), beside the country's.
  "povertyPct",
  "povertyNationalPct",
  "povertyYear",
  "povertyArea",
  // New businesses a year per 1,000 residents (2026-11-29), beside the country's.
  "newBusinessesPer1k",
  "newBusinessesNationalPer1k",
  "newBusinessesYear",
  "newBusinessesArea",
  // Local affluence, a percentile within the country (2026-12-12, pipeline/sources/placeWealth.ts).
  "affluencePct",
] as const;

/** Whose local economy figures (a town's economySource), and the currency of its income. */
export const ECONOMY_SOURCES: Record<
  string,
  { text: string; currency: string; area: string; unemploymentDefinition?: string; incomeLabel?: string; incomeDefinition?: string; noUnemployment?: boolean; povertyDefinition?: string; povertyLabel?: string; newBusinessesDefinition?: string; newBusinessesLabel?: string }
> = {
  US: {
    text: "Bureau of Labor Statistics, Local Area Unemployment Statistics (annual average); Census Bureau, American Community Survey 5-year estimates, median household income; Business Formation Statistics (public domain)",
    currency: "USD",
    area: "The US",
    povertyDefinition: "Residents below the official US poverty threshold (by family size), American Community Survey 5-year estimates.",
    newBusinessesLabel: "New business applications",
    newBusinessesDefinition: "Applications to start a business (for an Employer Identification Number) in the county in a year - not all become a business - per 1,000 residents (Census Bureau, Business Formation Statistics).",
  },
  GB: {
    text: "ONS claimant count (latest month) and Annual Survey of Hours and Earnings, residents' median pay, via Nomis; ONS business demography (Open Government Licence)",
    currency: "GBP",
    area: "England and Wales",
    unemploymentDefinition: "People claiming unemployment-related benefits (Jobseeker's Allowance, or Universal Credit while looking for work), as a share of residents aged 16-64.",
    incomeLabel: "Median pay",
    incomeDefinition: "The gross annual pay in the middle of the council area's working residents: half earn more, half less - before tax.",
    newBusinessesDefinition: "Businesses born in the council area in a year - newly registered for VAT or PAYE (ONS business demography) - per 1,000 residents.",
  },
  CA: {
    text: "Statistics Canada, 2021 census: tables 98-10-0485 (labour force status) and 98-10-0057 (household income), by census subdivision (Open Government Licence - Canada)",
    currency: "CAD",
    area: "Canada",
    unemploymentDefinition: "The share of the labour force (people 15+ working or looking for work) out of a job and looking for one, in census week (May 2021, still marked by the pandemic).",
    incomeDefinition: "The household income in the middle, before tax, in 2020: half of the households earn more, half less.",
  },
  ES: {
    text: "INE: Atlas de distribución de renta de los hogares (from tax records), by municipality",
    currency: "EUR",
    area: "Spain",
    noUnemployment: true,
    incomeLabel: "Median income",
    incomeDefinition: "The net income in the middle, per consumption unit (the first adult counts 1, other people 14+ 0.5, children 0.3): half the residents have more, half less - the municipality's.",
  },
  NL: {
    text: "CBS: Arbeidsdeelname, regionale indeling (labour force survey) and Kerncijfers wijken en buurten, by municipality; new establishments by region (CC BY 4.0)",
    currency: "EUR",
    area: "The Netherlands",
    unemploymentDefinition: "The share of the labour force (people aged 15-74 working or looking for work) out of a job and looking for one - the municipality's, from the labour force survey.",
    incomeLabel: "Household income",
    incomeDefinition: "The average disposable income of households, adjusted for their size (standardised) - the municipality's.",
    povertyLabel: "On social assistance",
    povertyDefinition: "Residents receiving social assistance (bijstand, the Participation Act's minimum income), per 100 residents - the municipality's, from CBS' district key figures of that year.",
    newBusinessesDefinition: "New business locations opened in the region in a year - every new company, sole trader and branch (CBS) - per 1,000 residents. By COROP region, the finest level published.",
  },
  FR: {
    text: "INSEE: census 2023 (labour force), Filosofi 2023 (standard of living) and business creations 2025, by commune (Licence Ouverte)",
    currency: "EUR",
    area: "France",
    unemploymentDefinition: "Residents aged 15-64 who say they are out of work and looking for a job, as a share of those working or looking (census; higher than the official ILO rate, ~7.5% in France).",
    incomeLabel: "Median standard of living",
    povertyDefinition: "Residents whose standard of living is below 60% of mainland France's median (Filosofi 2023), beside mainland France's share.",
    newBusinessesDefinition: "Businesses created in the commune in a year - every new company, sole trader and micro-entrepreneur (INSEE, SIDE) - per 1,000 residents.",
    incomeDefinition: "The disposable income in the middle, after taxes and benefits, per consumption unit (the first adult counts 1, other people 14+ 0.5, children 0.3): half the residents have more, half less. Compared with mainland France's.",
  },
};

/** The kinds of recorded crime by town, in this order in crimeRates
 *  (pipeline/crime.ts; new kinds go at the end). */
export const CRIME_KINDS = ["violent", "burglary", "theft", "vehicle", "vandalism"] as const;
export type CrimeKind = (typeof CRIME_KINDS)[number];
/** A town where too few were recorded for the figure to be published. */
export const CRIME_TOO_FEW = -1;
/** Countries with recorded crime by town, and whose figures (a town's
 *  crimeSource). The French overseas departments are France's. */
export const CRIME_SOURCES: Record<string, string> = {
  FR: "SSMSI, the French Interior Ministry's statistics service - crimes recorded by the police and gendarmerie, by commune (Licence Ouverte 2.0)",
  GB: "data.police.uk - crimes recorded by the police forces of England and Wales, by neighbourhood, counted inside the town's outline (Open Government Licence v3.0); residents from the 2021 census (ONS)",
  US: "FBI, Crime in the United States, Table 8 - offences known to each city's police, with the population it serves (public domain)",
  NL: "Statistics Netherlands (CBS) - crimes registered by the police, by municipality, tables 83648NED and 83651NED (CC BY 4.0)",
  CA: "Statistics Canada - incidents reported by each municipal police service, tables 35-10-0177 to 35-10-0185 (Statistics Canada Open Licence)",
  ES: "Spain's Interior Ministry, Balance de Criminalidad - offences known in each municipality of 20,000+ residents; residents from INE's municipal register",
  "AU-NSW": "NSW Bureau of Crime Statistics and Research (BOCSAR) - criminal incidents recorded by NSW Police, by local government area (CC BY 4.0); residents from the ABS's estimates (CC BY 4.0)",
  "AU-VIC": "Crime Statistics Agency Victoria - offences recorded by Victoria Police, by local government area (CC BY 4.0); residents from the ABS's estimates (CC BY 4.0)",
  "AU-QLD": "Queensland Police Service - offences reported, by local government area (CC BY 4.0); residents from the ABS's estimates (CC BY 4.0)",
};
export const CRIME_COUNTRIES: Record<string, string> = { FR: "FR", GP: "FR", MQ: "FR", GF: "FR", RE: "FR", YT: "FR", GB: "GB", US: "US", NL: "NL", CA: "CA", ES: "ES", AU: "AU" };

export interface CityRecord {
  id: string;
  name: string;
  region: string | null;
  lat: number;
  lng: number;
  population: number | null;
  elevationM: number | null;
  timezone: string | null;
  /** People per km² within 5 km of the centre (GHS-POP). */
  densityPerKm2: number | null;
  avgAnnualTemperatureC: number | null;
  avgAnnualRainfallMm: number | null;
  avgAnnualSunshineHrs: number | null;
  avgAnnualSnowfallCm: number | null;
  avgAnnualHumidityPct: number | null;
  /** Beck et al. Köppen-Geiger type, 1991-2020 and 2071-2099 (SSP2-4.5). */
  koppenCode: string | null;
  koppenCode2085: string | null;
  hottestMonthHighC: number | null;
  coldestMonthLowC: number | null;
  /** 12 values, January first. */
  monthlyHighC: number[] | null;
  monthlyLowC: number[] | null;
  monthlyRainMm: number[] | null;
  avgAnnualPm25: number | null;
  avgAnnualUvIndexMax: number | null;
  earthquakeCount50yr: number | null;
  distanceToVolcanoKm: number | null;
  distanceToCoastKm: number | null;
  distanceToBeachKm: number | null;
  distanceToMountainKm: number | null;
  distanceToForestKm: number | null;
  distanceToCapitalKm: number | null;
  /** Back Advanced Search's "distance from city centre" filters. */
  distanceToAirportKm: number | null;
  distanceToTrainStationKm: number | null;
  /** Nearest other city of 500,000+ people (null for such cities themselves). */
  nearestLargeCityName: string | null;
  nearestLargeCityKm: number | null;
  restaurantsBarsWithin5km: number | null;
  parksWithin5km: number | null;
  culturalVenuesWithin5km: number | null;
  familyActivitiesWithin5km: number | null;
  hasTrainStation: boolean | null;
  hasSubway: boolean | null;
  hasTramway: boolean | null;
  hasAirport: boolean | null;
  hasBusStation: boolean | null;
  hasSchool: boolean | null;
  hasUniversity: boolean | null;
  hasNursery: boolean | null;
  hasCareHome: boolean | null;
  /** The id when it isn't cityIdFor(name, country) - a smaller namesake
   *  of another town in the same country. */
  customId: string | null;
  /** A sea or river port, or a ferry terminal, within 10 km (GeoNames). */
  hasPort: boolean | null;
  /** The nearest beach on a lake or reservoir, up to 100 km (2026-10-14);
   *  distanceToBeachKm is sea and ocean beaches only. */
  distanceToLakeBeachKm: number | null;
  /** Nearest international airport, and nearest other airport with
   *  scheduled flights (OurAirports - 2026-10-17). */
  distanceToIntlAirportKm: number | null;
  distanceToLocalAirportKm: number | null;
  /** Local versions of country figures (2026-10-24, phase 1 - see
   *  pipeline/README.md): population change 2020-2025 and median age within
   *  5 km of the centre (GHS-POP, WorldPop); the nearest hospital (Overture
   *  Maps); deadly events of organised violence within 50 km over the last
   *  5 years, and their deaths (UCDP GED); GDP per head of the region as
   *  reported (PPP international $), its year and its share of the national
   *  figure (Kummu et al.). Null where the source has no figure - never an
   *  estimate. */
  populationGrowth5yrPct: number | null;
  medianAge: number | null;
  distanceToHospitalKm: number | null;
  conflictEvents5yr: number | null;
  conflictDeaths5yr: number | null;
  regionGdpPerHeadPpp: number | null;
  regionGdpYear: number | null;
  regionGdpVsNationalPct: number | null;
  /** Per INSIDE_KINDS kind: how many are in the city or within
   *  INSIDE_MARGIN_KM of its outline (5 km of the centre for a place with
   *  no outline) - INSIDE_TRACK_ONLY where only a line runs through it (a
   *  tram, with no stop mapped). Absent before 2026-10-29. */
  insideCounts?: number[] | null;
  /** Per INSIDE_KINDS kind: km from the centre to the nearest one, null
   *  when there's none within NEARBY_MAX_KM. */
  insideNearestKm?: (number | null)[] | null;
  /** Water for the river basin (and aquifer) the place is in - WRI
   *  Aqueduct 4.0, 2026-11-07: the share of the water renewed each year
   *  that is used, % (over 100 where more is drawn than renewed; capped at
   *  999), or WATER_STRESS_ARID for "arid, little water used"; and how
   *  many cm a year the water table falls (negative: rises; 0: no
   *  significant trend). Absent before 2026-11-07; null where WRI has no
   *  figure. */
  waterStressPct?: number | null;
  groundwaterTrendCmYr?: number | null;
  /** Its photo on Wikimedia Commons (lib/placePhoto.ts PhotoTuple); absent
   *  before 2026-11-14, null where none. */
  photo?: PhotoTuple | null;
  /** Test-weighted average download speed (Ookla) within the stored
   *  radius: 5 km, or 15/30 km where there were too few tests nearer. */
  broadbandDownloadMbps: number | null;
  broadbandRadiusKm: number | null;
  mobileDownloadMbps: number | null;
  mobileRadiusKm: number | null;
  /** World ranks (1 = best) among all cities, at the default weighting. */
  rankPiltri: number | null;
  rankEconomy: number | null;
  rankSafetyStability: number | null;
  rankClimate: number | null;
  rankLiveability: number | null;
  /** Real GDP growth of the region (% a year), its years and name, and the
   *  country's over the same years - absent before 2026-11-20, null where
   *  the place isn't linked to an OECD region. */
  regionGrowthPctYr?: number | null;
  regionGrowthFromYear?: number | null;
  regionGrowthToYear?: number | null;
  regionGrowthArea?: string | null;
  regionGrowthNationalPctYr?: number | null;
  /** Businesses listed within 5 km of the centre (Overture) - absent before 2026-11-21. */
  businessesWithin5km?: number | null;
  /** Recorded crime per CRIME_KINDS: yearly per 1,000 residents over
   *  crimeYears (or CRIME_TOO_FEW), the country's same rates, and whose
   *  figures (pipeline/crime.ts CRIME_SOURCES) - absent before 2026-11-21,
   *  null where the town has no official figure. */
  crimeRates?: (number | null)[] | null;
  crimeNationalRates?: (number | null)[] | null;
  crimeYears?: string | null;
  crimeSource?: string | null;
  /** The area the crime figures are for when it isn't the town itself (its
   *  municipality, regional police force, or the city it's part of). */
  crimeArea?: string | null;
  regionGdpArea?: string | null;
  /** The local economy (pipeline/localEconomy.ts) - absent before 2026-11-22. */
  unemploymentPct?: number | null;
  unemploymentNationalPct?: number | null;
  unemploymentYear?: string | null;
  unemploymentArea?: string | null;
  incomeMedian?: number | null;
  incomeVsNationalPct?: number | null;
  incomeYear?: string | null;
  incomeArea?: string | null;
  economySource?: string | null;
  povertyPct?: number | null;
  povertyNationalPct?: number | null;
  povertyYear?: string | null;
  povertyArea?: string | null;
  newBusinessesPer1k?: number | null;
  newBusinessesNationalPer1k?: number | null;
  newBusinessesYear?: string | null;
  newBusinessesArea?: string | null;
  /** Local affluence, 0-100 within the country - absent before 2026-12-12, null without enough signal. */
  affluencePct?: number | null;
}

/** What a city page's Yes and distance figures can show on its map, in
 *  this order in a NearbyChunkFile row (new kinds go at the end). */
export const NEARBY_KINDS = [
  "train",
  "metro",
  "tram",
  "airport",
  "bus",
  "port",
  "nursery",
  "school",
  "university",
  "careHome",
  "beach",
  "mountain",
  "forest",
  "large",
  "lakeBeach",
  "intlAirport",
  "localAirport",
  "hospital",
] as const;
export type NearbyKind = (typeof NEARBY_KINDS)[number];
/** [lng, lat, name] - the name can be "" (a stretch of coast, a tram line). */
export type NearbyPoint = [number, number, string];
/** nearby/<CC>-<n>.json: city id -> one item per NEARBY_KINDS entry: the
 *  nearest place, or - for a Yes figure's kinds (train station, school...)
 *  - up to 6 of them within its radius, nearest first (2026-10-14); 0
 *  where there's none within reach. Rows written before a kind existed are
 *  shorter. */
export type NearbyChunkFile = Record<string, (NearbyPoint | NearbyPoint[] | 0)[]>;

/** The kinds a city page answers "is there one in the city?" for - Yes
 *  with how many, or No with the distance to the nearest (2026-10-29, on
 *  request: in the city's border + 1 km, not within 5 km of the centre).
 *  The order of CityRecord.insideCounts / insideNearestKm and of an
 *  InsideChunkFile row (new kinds go at the end). */
export const INSIDE_KINDS = [
  "train",
  "metro",
  "tram",
  "bus",
  "port",
  "nursery",
  "school",
  "university",
  "careHome",
  "hospital",
  "intlAirport",
  "localAirport",
  "beach",
  "lakeBeach",
  "mountain",
  "forest",
] as const satisfies readonly NearbyKind[];
export type InsideKind = (typeof INSIDE_KINDS)[number];
/** "In the city" reaches this far past its outline: things just across
 *  the line, and the ~1 km roughness of built-up outlines (owner,
 *  2026-10-29). */
export const INSIDE_MARGIN_KM = 1;
/** A place with no outline: within this of its centre. */
export const INSIDE_NO_OUTLINE_KM = 5;
/** insideCounts value for "yes, a line runs through it, but no stop is
 *  mapped" (trams: Overture has the tracks, not the stops). */
export const INSIDE_TRACK_ONLY = -1;
/** waterStressPct value for WRI's "arid and low water use": too little
 *  water renewed for a meaningful share, and little drawn. */
export const WATER_STRESS_ARID = -1;
/** inside/<CC>-<n>.json: city id -> one item per INSIDE_KINDS kind: every
 *  one in the city (nearest the centre first), or 0. */
export type InsideChunkFile = Record<string, (NearbyPoint[] | 0)[]>;

export type CityValue = string | number | boolean | (number | null)[] | PhotoTuple | null;
export type CityRow = CityValue[];

export function encodeCity(record: CityRecord): CityRow {
  return CITY_FIELDS.map((key) => record[key] ?? null);
}

export function decodeCity(row: CityRow, countryCode: string): CityRecord {
  const out: Record<string, unknown> = {};
  CITY_FIELDS.forEach((key, i) => {
    out[key] = row[i] ?? null;
  });
  out.id = (out.customId as string | null) ?? cityIdFor(out.name as string, countryCode);
  return out as unknown as CityRecord;
}

/** One chunk file: cities/<CC>-<n>.json. */
export interface CityChunkFile {
  rows: CityRow[];
}

/** manifest.json - also bundled into the site at build time
 *  (lib/dataset/meta.generated.json), so the browser knows the version,
 *  chunk counts and POI tile list without an extra request. */
export interface DatasetManifest {
  schemaVersion: number;
  /** The published bundle is in this many pieces, bundle.json.gz.0, .1...
   *  (Supabase's free plan takes files up to 50 MB); absent: a single
   *  bundle.json.gz, as before 2026-10-01. */
  bundleParts?: number;
  version: string;
  generatedAt: string;
  cityCount: number;
  countryCount: number;
  /** Country code -> display name (search results need these). */
  countryNames: Record<string, string>;
  /** Country code -> number of city chunk files. */
  chunks: Record<string, number>;
  /** Keys of the POI tiles that exist (most of the ocean has none). */
  tiles: string[];
  /** Search index files that exist (search/<key>.json). */
  searchFiles: string[];
  /** Advanced Search criteria stored as per-city columns (adv/col/<key>.json);
   *  every other criterion is either country-level or derived from scores. */
  advCityColumns: string[];
  /** City chunks with an outline file (bounds/<CC>-<n>.json). Absent in
   *  datasets built before outlines existed - the map then draws the 5 km
   *  circle. */
  boundaryChunks?: string[];
  /** Chunks with a builtup/<CC>-<n>.json file: the built-up area outline
   *  (pipeline/builtup.ts) of towns with no border of their own. */
  builtUpChunks?: string[];
  /** Chunks with a nearby/<CC>-<n>.json file (NearbyChunkFile). */
  nearbyChunks?: string[];
  /** Chunks with an inside/<CC>-<n>.json file (InsideChunkFile). */
  insideChunks?: string[];
  /** City chunks with a photos file (photos/<CC>-<n>.json, GalleryChunkFile;
   *  datasets from 2026-11-21 on). */
  galleryChunks?: string[];
  /** leaderboards/<region>.json files, worked out at the default score
   *  settings (lib/leaderboards.ts) - absent before 2026-11-07. */
  leaderboards?: boolean;
  /** picks.json, the home page's places of the day (DailyPick[]) - absent before 2026-11-21. */
  picks?: boolean;
  /** Human-readable source + vintage notes, shown on /admin. */
  sources: Record<string, string>;
}

/** A city's outline (bounds/<CC>-<n>.json, keyed by city id, in the same
 *  chunk as the city's row): polygons -> rings -> [x0, y0, dx1, dy1, ...],
 *  integers in 1/BOUNDARY_PRECISION degrees (~11 m), each point relative
 *  to the one before - about a third of the size of plain coordinates. */
export type EncodedBoundary = number[][][];
export type BoundaryChunkFile = Record<string, EncodedBoundary>;
export const BOUNDARY_PRECISION = 1e4;

/** EncodedBoundary -> GeoJSON MultiPolygon coordinates. */
export function decodeBoundary(polygons: EncodedBoundary): number[][][][] {
  return polygons.map((rings) =>
    rings.map((flat) => {
      const ring: number[][] = [];
      let x = 0;
      let y = 0;
      for (let i = 0; i < flat.length; i += 2) {
        x += flat[i];
        y += flat[i + 1];
        ring.push([x / BOUNDARY_PRECISION, y / BOUNDARY_PRECISION]);
      }
      return ring;
    })
  );
}

/** Search-as-you-type index entries: [name, region, countryCode, lat, lng,
 *  customId?] (the id only when it isn't the plain one), largest first. Split by the first two characters of any word in
 *  the name (search/<2 chars>.json, a few KB each), plus the 300 largest
 *  places per first letter (search/<1 char>.json) for the first keystroke. */
export type SearchEntry = [string, string | null, string, number, number, string?];
export const SEARCH_TOP_PER_LETTER = 300;

/** Accent- and case-insensitive form used for search matching. */
export function normaliseSearchText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** The two-character index key of a normalised word or query: "lisbon" ->
 *  "li"; a one-letter word, or a query whose second character is a space,
 *  -> "a_". */
const safeKeyChar = (c: string | undefined) => (c && /[a-z0-9]/.test(c) ? c : "_");

export function searchKey(text: string): string {
  return safeKeyChar(text[0]) + safeKeyChar(text[1]);
}

/** A two-character file with more than this many places is split by a
 *  word's first three characters (search/<3 chars>.json); it then keeps
 *  only its largest places plus those with a word of exactly those two
 *  characters, for two-character queries. */
export const SEARCH_SPLIT_AT = 1000;

export function searchKey3(text: string): string {
  return searchKey(text) + safeKeyChar(text[2]);
}

/** Advanced Search scores (adv/scores.json): every city, grouped by country
 *  (runs of countryCounts[i] cities for countryCodes[i]), largest first
 *  within each country; section scores 0-100 with one decimal. Enough to
 *  filter and count - names only matter for the results shown. */
export interface AdvScores {
  countryCodes: string[];
  countryCounts: number[];
  economy: number[];
  safetyStability: number[];
  climate: number[];
  liveability: number[];
}

/** Advanced Search display data (adv/places.json), same order as AdvScores. */
export interface AdvPlaces {
  name: string[];
  region: (string | null)[];
  lat: number[];
  lng: number[];
  /** Position -> id, only where it isn't the plain cityIdFor one. */
  customIds?: Record<number, string>;
}

/** Advanced Search country file (adv/countries.json). */
export interface AdvCountries {
  /** Criteria whose value is the same for every city in a country:
   *  key -> countryCode -> value. */
  countryLevel: Record<string, Record<string, string | number | boolean | null>>;
  /** Country-scope results: each country's roll-up of its cities. */
  rollups: Record<
    string,
    {
      citiesTracked: number;
      lat: number;
      lng: number;
      sectionScores: { economy: number; safetyStability: number; climate: number; liveability: number };
      values: Record<string, string | number | boolean | null>;
    }
  >;
}

/** A home page place of the day: name, id, country code (picks.json). */
/** A place of the day; its four section scores (economy, safety,
 *  environment, quality of life - 2026-11-28) let each visitor's own score
 *  weights decide whether it still makes the cut. */
export type DailyPick = [name: string, id: string, countryCode: string, sections?: number[]];

/** Cities' photos (photos/<CC>-<n>.json, keyed by city id): up to 12,
 *  the first being the city's photo - only cities with more than one. */
export type GalleryChunkFile = Record<string, PhotoTuple[]>;
