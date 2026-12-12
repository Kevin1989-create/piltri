/**
 * Piltri — Explore data model.
 *
 * 4 scored sections (Economy, Safety, Environment, Quality of Life - see
 * SECTION_LABELS; the SectionKey identifiers keep their original
 * economy/safetyStability/climate/liveability names) + Demographics as
 * supplementary, unscored info. There's no Real Estate section: no free,
 * reliable, global price source exists.
 *
 * Every value comes from the offline dataset (pipeline/, see its README
 * for sources). Country-level fields are identical for every city in a
 * country; city-level fields are computed from the city's own coordinates.
 * A field is null when its source has no value for that place - it's then
 * left out of the UI and the scores, never shown as a made-up default.
 */

import type { InsideKind } from "@/lib/dataset/schema";
import type { PhotoTuple } from "@/lib/placePhoto";

/** Direction of a metric's recent trend (Safety's political stability). */
export type TrendDirection = "Improving" | "Stable" | "Worsening";

export interface DemographicsFields {
  /** World Bank SP.POP.TOTL. */
  countryPopulation: number | null;
  /** World Bank EN.POP.DNST. */
  countryPopulationDensityPerKm2: number | null;
  /** World Bank AG.LND.TOTL.K2. */
  countryLandAreaKm2: number | null;
  /** UN World Population Prospects 2024, median age. */
  countryAverageAge: number | null;
  /** World Bank SP.POP.TOTL, change over the last ~5 years. */
  countryPopulationTrend5yrPct: number | null;
  /** Official languages, alphabetical (Unicode CLDR - see
   *  pipeline/sources/languages.ts for the rules). Absent in datasets
   *  built before 2026-09-28. */
  countryOfficialLanguages?: string[] | null;
  /** The largest religious group - "No religion" where that is the largest
   *  (CIA World Factbook, pipeline/sources/mainReligion.ts). Absent in
   *  datasets built before 2026-11-14. */
  countryMainReligion?: { name: string; pct: number | null; year: string | null } | null;

  /** GeoNames population of the place itself (city proper, or a district
   *  of a larger city). */
  cityPopulation: number | null;
  /** People per km² within 5 km of the centre (GHS-POP 2025 1 km grid) -
   *  the same fixed area for every place, so directly comparable, unlike
   *  densities over arbitrary administrative boundaries. */
  cityDensityPerKm2: number | null;
  /** IANA time zone, e.g. "Europe/Lisbon" (GeoNames). */
  timezone: string | null;
  /** Within 5 km of the centre: median age (WorldPop 2025) and population
   *  change 2020-2025, % (GHS-POP) - absent in datasets built before
   *  2026-10-24. */
  cityMedianAge?: number | null;
  cityPopulationGrowth5yrPct?: number | null;
}

export type GdpSector = "Agriculture" | "Industry" | "Services";

export interface GdpSectorShare {
  sector: GdpSector;
  sharePct: number; // 0-100, % of GDP
}

/** Country-level (World Bank unless noted), except the region* figures. */
export interface EconomyFields {
  /** Real GDP change over ~5 years (constant 2015 US$). */
  economicGrowth5yrGdpPct: number | null;
  /** GNI per capita converted to GBP - an average-income proxy. */
  averageSalaryGbp: number | null;
  unemploymentRatePct: number | null;
  /** Consumer price inflation over the latest year, % (FP.CPI.TOTL.ZG) -
   *  absent from datasets before 2026-11-06. */
  inflationPct?: number | null;
  /** Combined statutory corporate income tax rate, % (OECD) - absent before 2026-11-21. */
  corporateTaxPct?: number | null;
  corporateTaxYear?: number | null;
  /** Top statutory personal income tax rate, % (OECD, members only) - absent before 2026-11-21. */
  personalTopTaxPct?: number | null;
  personalTopTaxYear?: number | null;
  /** Whose rate: the OECD's, or Wikipedia's where the OECD has none (2026-12-05). */
  personalTopTaxSource?: "oecd" | "wikipedia" | null;
  /** Businesses listed within 5 km of the centre, and per 1,000 residents of those 5 km (Overture) - absent before 2026-11-21. */
  businessesWithin5km?: number | null;
  businessesPer1k?: number | null;
  /** Agriculture/Industry/Services by share of GDP, largest first (0-3
   *  entries - only sectors World Bank has a value for). */
  gdpSectorRanking: GdpSectorShare[];
  /** Price level index (PA.NUS.PRVT.PLI) normalised to 0-100. */
  costOfLivingIndex: number | null;
  /** GDP per capita PPP normalised to 0-100. */
  purchasingPowerIndex: number | null;
  /** GDP, current US$. */
  gdpUsd: number | null;
  /** Rank by gdpUsd among ~214 economies (1 = largest). */
  gdpWorldRank: number | null;
  taxRevenuePctGdp: number | null;
  /** Local currency (GeoNames countryInfo.txt). */
  currency: { code: string; name: string } | null;
  /** GDP per head of the city's region as the country reports it (PPP
   *  international $), the year, and its share of the national figure -
   *  absent before 2026-10-24, null where no regional figure is reported. */
  regionGdpPerHeadPpp?: number | null;
  regionGdpYear?: number | null;
  regionGdpVsNationalPct?: number | null;
  regionGdpArea?: string | null;
  /** The local economy (2026-11-22): unemployment and median household
   *  income beside the country's; *Area when the figure is for a wider area. */
  unemploymentPct?: number | null;
  unemploymentNationalPct?: number | null;
  unemploymentYear?: string | null;
  unemploymentArea?: string | null;
  incomeMedian?: number | null;
  incomeVsNationalPct?: number | null;
  incomeYear?: string | null;
  incomeArea?: string | null;
  economySource?: string | null;
  /** The share of residents in poverty (2026-11-28), beside the country's. */
  povertyPct?: number | null;
  povertyNationalPct?: number | null;
  povertyYear?: string | null;
  povertyArea?: string | null;
  /** New businesses a year per 1,000 residents (2026-11-29), beside the country's. */
  newBusinessesPer1k?: number | null;
  newBusinessesNationalPer1k?: number | null;
  newBusinessesYear?: string | null;
  newBusinessesArea?: string | null;
  /** Local affluence, 0-100 within the country (2026-12-12): wealth-linked businesses, and pools where they're rare. */
  affluencePct?: number | null;
  /** Real GDP growth of the region, % a year (OECD) - absent before 2026-11-20. */
  regionGrowthPctYr?: number | null;
  regionGrowthFromYear?: number | null;
  regionGrowthToYear?: number | null;
  regionGrowthArea?: string | null;
  regionGrowthNationalPctYr?: number | null;
}

/** World Bank Worldwide Governance Indicators (0-100) and UNODC homicide
 *  rate - national by nature. */
export interface SafetyStabilityFields {
  politicalStabilityScore: number | null;
  ruleOfLawScore: number | null;
  safetyTrend: TrendDirection | null;
  homicideRatePer100k: number | null;
  /** Per city: deadly events of organised violence within 50 km over the
   *  last 5 years, and their deaths (UCDP GED) - absent before 2026-10-24. */
  conflictEvents5yr?: number | null;
  conflictDeaths5yr?: number | null;
  /** Per city: recorded crime by kind (CRIME_KINDS), per 1,000 residents a
   *  year, the country's rates, the years and whose figures - absent where
   *  the town has no official figure (2026-11-21). */
  crimeRates?: (number | null)[] | null;
  crimeNationalRates?: (number | null)[] | null;
  crimeYears?: string | null;
  crimeSource?: string | null;
  crimeArea?: string | null;
}

/** Climate normals are TerraClimate's 1991-2020 averages (WorldClim 2.1
 *  1970-2000 until 2026-11-13) at the city's coordinates (null for a few
 *  remote islands off its land grid); hazards and air
 *  quality are also per city. */
export interface ClimateFields {
  avgAnnualTemperatureC: number | null;
  avgAnnualRainfallMm: number | null;
  /** Estimated from solar radiation (FAO-56 Angström-Prescott). */
  avgAnnualSunshineHrs: number | null;
  /** Estimated from precipitation in below-freezing months. */
  avgAnnualSnowfallCm: number | null;
  /** Köppen-Geiger climate type, e.g. "Cfb" (temperate oceanic) - Beck et
   *  al. (2023) map, 1991-2020 - and its projection for 2071-2099 under a
   *  middle-of-the-road emissions scenario (SSP2-4.5). */
  koppenCode: string | null;
  koppenCode2085: string | null;
  avgAnnualHumidityPct: number | null;
  /** Average daily high of the warmest month / low of the coldest month. */
  hottestMonthHighC: number | null;
  coldestMonthLowC: number | null;
  /** Month-by-month normals (January first), for the climate chart. */
  monthly: { highC: number[]; lowC: number[]; rainMm: number[] } | null;
  elevationM: number | null;
  /** Annual mean PM2.5, µg/m³ (ACAG satellite-derived, 2024) - or, for
   *  small island nations the satellite map doesn't cover, WHO's national
   *  estimate (avgAnnualPm25IsNational). */
  avgAnnualPm25: number | null;
  avgAnnualPm25IsNational: boolean;
  /** Average noon UV index across the year, including cloud (from NASA
   *  POWER's 2001-2020 all-sky UV climatology). */
  avgAnnualUvIndexMax: number | null;
  /** For the river basin (and aquifer) the place is in, WRI Aqueduct 4.0
   *  (2026-11-07): the share of the water renewed each year that is used,
   *  % (or WATER_STRESS_ARID), and how many cm a year the water table falls
   *  (negative: rises; 0: no significant trend). */
  waterStressPct?: number | null;
  groundwaterTrendCmYr?: number | null;
  /** Magnitude-5+ earthquakes within 200 km since 1970 (USGS). */
  earthquakeCount50yr: number | null;
  distanceToVolcanoKm: number | null;
  /** Disclosed proxies from elevation + distance to the coastline, not
   *  inundation models: coastal flood = High (≤5 m, ≤2 km) / Moderate
   *  (≤15 m, ≤10 km); sea level rise = High (≤2 m, ≤10 km) / Moderate
   *  (≤10 m, ≤25 km), after IPCC AR6's ~1 m high-end 2100 projection. Null
   *  when an input is missing - never read as "safe". */
  coastalFloodExposure: "High" | "Moderate" | "Low" | null;
  seaLevelRiseExposure: "High" | "Moderate" | "Low" | null;
  /** ND-GAIN country index, 0-100 (country-level). */
  climateReadinessScore: number | null;
  /** Solstice day lengths - pure astronomy from latitude. */
  longestDayHours: number;
  shortestDayHours: number;
}

/** Amenity counts, transport, internet and distances are per city;
 *  healthcare, life expectancy, internet access and PISA are national. */
export interface LiveabilityFields {
  /** Overture Maps places within 5 km of the centre. */
  restaurantsBarsWithin5km: number | null;
  parksWithin5km: number | null;
  culturalVenuesWithin5km: number | null;
  familyActivitiesWithin5km: number | null;
  /** The same per resident within those 5 km (GHS-POP) - what the page
   *  shows and scores: per 1,000 for places to eat, per 10,000 for the
   *  rarer kinds (see AMENITY_RATIOS). */
  restaurantsBarsPer1k: number | null;
  parksPer10k: number | null;
  culturalVenuesPer10k: number | null;
  familyActivitiesPer10k: number | null;
  /** WHO UHC service coverage index (0-100). */
  healthcareQualityScore: number | null;
  /** Within 5 km of the centre (40 km for airports). Metro = subway or
   *  monorail line or station; tram = tram or light rail track (Overture
   *  Maps / OpenStreetMap). */
  hasTrainStation: boolean | null;
  hasSubway: boolean | null;
  hasTramway: boolean | null;
  hasAirport: boolean | null;
  hasBusStation: boolean | null;
  hasSchool: boolean | null;
  hasUniversity: boolean | null;
  /** A nursery, day care or preschool (Overture Maps). */
  hasNursery: boolean | null;
  /** A care home for older people - nursing, retirement or assisted
   *  living (Overture Maps). */
  hasCareHome: boolean | null;
  /** A sea or river port, or a ferry terminal, within 10 km (GeoNames). */
  hasPort: boolean | null;
  /** The has* above mean "in the city or within 1 km of it" in datasets
   *  from 2026-10-29 (within 5 km of the centre, 10 for a port, before);
   *  a hospital is only counted from then. */
  hasHospital?: boolean | null;
  /** Average download speed of Speedtest results (Ookla open data, latest
   *  quarter), in Mbps, over the given radius: 5 km, widened to 15 or 30 km
   *  where too few tests were taken closer in. */
  broadbandDownloadMbps: number | null;
  broadbandRadiusKm: number | null;
  mobileDownloadMbps: number | null;
  mobileRadiusKm: number | null;
  /** Straight-line distances. */
  /** Nearest sea or ocean beach (river and lake beaches aren't). */
  distanceToBeachKm: number | null;
  /** Nearest lake (or reservoir) beach, up to 100 km - absent in datasets
   *  built before 2026-10-14. */
  distanceToLakeBeachKm?: number | null;
  distanceToMountainKm: number | null;
  distanceToForestKm: number | null;
  distanceToCapitalKm: number | null;
  distanceToAirportKm: number | null;
  /** Nearest international airport / other airport with scheduled flights
   *  (OurAirports) - absent in datasets built before 2026-10-17. */
  distanceToIntlAirportKm?: number | null;
  distanceToLocalAirportKm?: number | null;
  distanceToTrainStationKm: number | null;
  /** Nearest hospital or emergency department (Overture Maps) - absent
   *  before 2026-10-24. */
  distanceToHospitalKm?: number | null;
  /** Is there one in the city (or within 1 km of it)? Per kind: how many
   *  (-1: only a line runs through it - tram track), and km from the
   *  centre to the nearest one anywhere. Absent before 2026-10-29. */
  inside?: Partial<Record<InsideKind, { count: number; nearestKm: number | null }>>;
  /** Nearest other city of 500,000+ people (null for those cities). */
  nearestLargeCity: { name: string; km: number } | null;
  lifeExpectancyYears: number | null;
  internetUsersPct: number | null;
  /** OECD PISA mean scores via World Bank - participating countries only. */
  pisaMathScore: number | null;
  pisaReadingScore: number | null;
  pisaScienceScore: number | null;
}

/** The 4 scored sections. */
export type SectionKey = "economy" | "safetyStability" | "climate" | "liveability";

/** Resources - a small, hand-curated set of external links per country
 *  (curated in /admin, stored in Supabase's country_resource_links table,
 *  fetched separately from the dataset so edits show up immediately). */
export type ResourceLinkCategory = "home" | "immigration" | "health" | "jobs";

export const RESOURCE_LINK_CATEGORIES: ResourceLinkCategory[] = ["home", "immigration", "health", "jobs"];

/** Shown to end users; "health" is kept in the DB and /admin but hidden. */
export const DISPLAYED_RESOURCE_LINK_CATEGORIES: ResourceLinkCategory[] = ["immigration", "home", "jobs"];

export const RESOURCE_LINK_CATEGORY_LABELS: Record<ResourceLinkCategory, string> = {
  home: "Property",
  immigration: "Visa and immigration",
  health: "Health system",
  jobs: "Jobs",
};

export interface ResourceLink {
  id: string;
  category: ResourceLinkCategory;
  title: string;
  url: string;
}

export type ResourceLinksByCategory = Record<ResourceLinkCategory, ResourceLink[]>;

export const SECTION_WEIGHTS: Record<SectionKey, number> = {
  safetyStability: 0.3,
  economy: 0.25,
  climate: 0.25,
  liveability: 0.2,
};

export const SECTION_LABELS: Record<SectionKey, string> = {
  safetyStability: "Safety",
  economy: "Economy",
  climate: "Environment",
  liveability: "Quality of Life",
};

/** The order sections are shown in, everywhere. */
export const SECTION_ORDER: SectionKey[] = ["safetyStability", "economy", "climate", "liveability"];

export interface SectionScores {
  economy: number;
  safetyStability: number;
  climate: number;
  liveability: number;
}

export interface CityExploreData {
  cityId: string;
  cityName: string;
  region: string | null;
  country: string;
  countryCode: string;
  /** Whose Safety and Economy figures these are, when not the country's
   *  own (CountryRecord.figuresFrom). */
  countryFiguresFrom?: string | null;
  lat: number;
  lng: number;

  demographics: DemographicsFields;
  economy: EconomyFields;
  safetyStability: SafetyStabilityFields;
  climate: ClimateFields;
  liveability: LiveabilityFields;

  sectionScores: SectionScores;
  /** Sections without enough figures to score (under half - see
   *  hasEnoughFigures) - shown as "No data"; their score is a neutral 50
   *  so the overall score isn't skewed. */
  sectionsWithoutData: SectionKey[];
  piltriScore: number; // 0-100 weighted average
  lastUpdated: string; // ISO date the dataset was built
  /** World rank among every city in the dataset (1 = best), overall at the
   *  default weighting and per section. */
  ranks?: CityRanks;
  /** Its photo on Wikimedia Commons (lib/placePhoto.ts), null where none -
   *  absent before 2026-11-14. */
  photo?: PhotoTuple | null;
}

export interface CityRanks {
  piltri: number;
  economy: number;
  safetyStability: number;
  climate: number;
  liveability: number;
  outOf: number;
}

/** Pin mode directions - straight-line estimates (there's no routing
 *  engine, by design). */
export interface TravelTimes {
  car: { minutes: number; km: number };
  walkingMinutes: number | null;
}

/** A pin mode "nearest X": the matched place and a travel-time estimate.
 *  All null when nothing was found in range. */
export interface NearbyPlace {
  minutes: number | null;
  name: string | null;
  lat: number | null;
  lng: number | null;
}

export interface PinnedLocationData {
  lat: number;
  lng: number;
  neighbourhoodName: string | null;
  nearestBeach: NearbyPlace;
  nearestMountain: NearbyPlace;
  nearestTrainStation: NearbyPlace;
  nearestAirport: NearbyPlace;
}

export interface CitySearchResult {
  cityId: string;
  cityName: string;
  region: string | null;
  country: string;
  countryCode: string;
  lat: number;
  lng: number;
}

/* ------------------------------------------------------------------------
 * Advanced search (/search). Two scopes:
 *  - "city": individual cities.
 *  - "country": countries, each a roll-up of its tracked cities (mean for
 *    numbers, "any" for Yes/No) - disclosed via citiesTracked, not
 *    presented as an official national statistic.
 * ---------------------------------------------------------------------- */

export type AdvancedSearchScope = "city" | "country";

export type CriterionValue = number | boolean | string | null;

export interface AdvancedSearchCountryResult {
  country: string;
  countryCode: string;
  /** How many shortlisted cities the roll-up is based on. */
  citiesTracked: number;
  /** Mean position of the tracked cities (a map pin, not a centroid). */
  lat: number;
  lng: number;
  sectionScores: SectionScores;
  piltriScore: number;
  /** Every criterion's rolled-up value, for the country report page. */
  allValues: Record<string, CriterionValue>;
}
