import { AIRPORT_REACH_KM, AMENITY_RATIOS, CRIME_VS_NATIONAL, NEARNESS, RANGES, residentsWithin5km, VISITOR_KINDS, visitorFactor } from "@/lib/dataset/assemble";
import { legendOf, TIER_CLASS, tierOf, type LegendLine, type NumericScale, type Tier } from "@/lib/colorScales";
import { formatCurrency, formatDistanceKm, formatTemperature, type UnitPreferences } from "@/lib/unitPreferences";
import { KOPPEN_LABELS } from "@/lib/data-sources/koppen";
import { SECTION_LABELS, type CityExploreData, type SectionKey } from "@/lib/types";
import { manifest } from "@/lib/dataset/files";
import { CLIMATE_SOURCE } from "@/lib/climateSource";
import { CRIME_COUNTRIES, CRIME_KINDS, CRIME_SOURCES, ECONOMY_SOURCES, CRIME_TOO_FEW, INSIDE_TRACK_ONLY, WATER_STRESS_ARID, type CrimeKind, type InsideKind, type NearbyKind } from "@/lib/dataset/schema";

/** Which tier a value describes: "country" (national statistics),
 *  "city" (a statistic for the place or the region it's in - regional
 *  GDP) or "pinned" (computed from this city's own coordinates). */
export type PrecisionTier = "country" | "city" | "pinned";

/** What the info popover explains about a row. `legend` is null for plain
 *  descriptive facts (shown in grey, no better or worse). */
export interface KpiInfo {
  definition: string;
  source: string;
  legend: LegendLine[] | null;
}

export type MapKind = NearbyKind | "capital";

/** The row, pointing at what it can show on the map - with the journey
 *  to it (a distance), or just where it is (a Yes). */
const onMap = (row: KpiRow | null, mapKind: MapKind, mapStyle: "journey" | "pin" = "journey"): KpiRow | null =>
  row ? { ...row, mapKind, mapStyle } : null;

export interface KpiRow {
  label: string;
  value: string;
  precision: PrecisionTier;
  /** Green / amber / red for metrics with a better and worse direction;
   *  grey (text-ink-500) for descriptive facts. */
  colorClass?: string;
  /** Smaller secondary text after the value, e.g. "(73.1%)". */
  valueSuffix?: string;
  /** A line under the label: a No's nearest one, an airport's count -
   *  so the figure's name comes before the distance (2026-10-30, on
   *  request: "Beach" read after "No · nearest 58 km · ~1 h 15 min"). */
  note?: string;
  /** The measured figure when `value` is a word for it ("Very high"):
   *  shown in the info popover (Environment, 2026-12-09). */
  exact?: string;
  /** The figure is a visitor's approved correction (lib/suggestions.ts). */
  corrected?: { credit: string | null };
  /** The source has no figure for this place: shown as "No data". */
  noData?: boolean;
  /** The place it's about can be shown on the city map: the nearest of
   *  this kind (see NEARBY_KINDS), or the country's capital. */
  mapKind?: MapKind;
  /** "journey": the dashed line from the centre and the distance (a
   *  distance row); "pin": a small flag where it is (a Yes). */
  mapStyle?: "journey" | "pin";
  info: KpiInfo;
}

type Described = { definition: string; source: string };

const NEUTRAL = "text-ink-500";

/** A coloured row: the scale decides both the colour and the colour guide. */
function scored(
  label: string,
  raw: number,
  value: string,
  precision: PrecisionTier,
  scale: NumericScale,
  fmt: (n: number) => string,
  about: Described,
  valueSuffix?: string
): KpiRow {
  return { label, value, precision, valueSuffix, colorClass: TIER_CLASS[tierOf(scale, raw)], info: { ...about, legend: legendOf(scale, fmt) } };
}

/** A coloured row whose colours are categories (Yes/No, Low/High...). */
function categorical(label: string, value: string, precision: PrecisionTier, tier: Tier, legend: LegendLine[], about: Described): KpiRow {
  return { label, value, precision, colorClass: TIER_CLASS[tier], info: { ...about, legend } };
}

/** A climate type, "Mediterranean (hot summer)": the type as the figure,
 *  the detail in brackets on the line under it - so it fits beside its
 *  pair (2026-12-05). */
function climateTypeRow(label: string, value: string, precision: PrecisionTier, about: Described): KpiRow {
  const m = value.match(/^(.*?)\s*\((.+)\)$/);
  const row = neutral(label, m ? m[1] : value, precision, about);
  return m ? { ...row, note: m[2].charAt(0).toUpperCase() + m[2].slice(1) } : row;
}

/** A figure as a share of the national one (174 = 174%), told as the gap
 *  to it - "74% above national", "18% below national", "about national"
 *  within 2% (2026-12-09, owner: "174% of national ... can look like an
 *  error"). */
function vsNationalText(pct: number): string {
  const gap = Math.round(pct - 100);
  return Math.abs(gap) < 2 ? "about national" : `${Math.abs(gap)}% ${gap > 0 ? "above" : "below"} national`;
}
/** For the colour guide: "+20% vs national". */
const vsNationalLegend = (pct: number) => `${pct >= 100 ? "+" : "−"}${Math.abs(Math.round(pct - 100))}% vs national`;
/** The same gap as a short figure ("+74%", "-18%") and its word. */
function vsNationalFigure(pct: number): string {
  const gap = Math.round(pct - 100);
  return Math.abs(gap) < 2 ? "National average" : `${gap > 0 ? "+" : "−"}${Math.abs(gap)}%`;
}
function vsNationalWord(pct: number): string | undefined {
  const gap = Math.round(pct - 100);
  return Math.abs(gap) < 2 ? undefined : gap > 0 ? "above national" : "below national";
}

/** Environment figures as words (2026-12-09, owner): each label's steps,
 *  [upper bound, word], the last word for anything above. The words say
 *  how much, not whether it's good - the colour still says that. */
const S7 = ["Extremely low", "Very low", "Low", "Moderate", "High", "Very high", "Extremely high"];
const steps = (bounds: number[], words: string[]) => (v: number) => {
  const i = bounds.findIndex((b) => v < b);
  return words[i === -1 ? bounds.length : i];
};
const WORDS: Record<string, (v: number) => string> = {
  "Avg annual temperature": steps([0, 6, 10, 14, 18, 22, 26], ["Freezing", "Very cold", "Cold", "Cool", "Mild", "Warm", "Hot", "Very hot"]),
  "Summer high": steps([15, 20, 25, 29, 33, 37, 41], ["Cold", "Cool", "Mild", "Warm", "Hot", "Very hot", "Scorching", "Extreme heat"]),
  "Winter low": steps([-20, -10, -3, 2, 6, 10, 15], ["Arctic", "Very cold", "Freezing", "Cold", "Chilly", "Cool", "Mild", "Warm"]),
  "Avg annual rainfall": steps([100, 300, 550, 850, 1200, 1700, 2500], ["Desert", "Very dry", "Dry", "Moderate", "Fairly wet", "Wet", "Very wet", "Extremely wet"]),
  "Avg annual sunshine": steps([1300, 1700, 2100, 2500, 2900, 3300], S7),
  "Avg annual snowfall": steps([1, 10, 30, 70, 150, 300], ["None", "Very light", "Light", "Moderate", "Heavy", "Very heavy", "Extreme"]),
  "Avg annual humidity": steps([30, 45, 60, 70, 78, 85], ["Very dry", "Dry", "Comfortable", "Humid", "Very humid", "Muggy", "Extremely humid"]),
  "Air pollution (PM2.5)": steps([5, 10, 15, 25, 35, 50], S7),
  "Avg UV index": steps([2, 3, 6, 8, 11], ["Very low", "Low", "Moderate", "High", "Very high", "Extreme"]),
  "Seismic activity": steps([1, 3, 6, 15, 30, 100], ["None", "Very low", "Low", "Moderate", "High", "Very high", "Extreme"]),
  "Distance to volcano": steps([10, 30, 60, 150, 400], ["Very close", "Close", "Nearby", "Far", "Very far", "Remote"]),
  "Longest day": steps([12.5, 13.5, 14.5, 15.5, 17, 19], ["Very short", "Short", "Moderate", "Long", "Very long", "Extremely long", "Midnight sun"]),
  "Shortest day": steps([5, 7, 8.5, 9.5, 10.5, 11.5], ["Polar night", "Very short", "Short", "Fairly short", "Moderate", "Long", "Very long"]),
  Elevation: steps([30, 150, 400, 800, 1500, 2500], ["Sea level", "Very low", "Low", "Moderate", "High", "Very high", "Extreme altitude"]),
  "Climate change readiness": steps([30, 38, 45, 52, 60, 68], S7),
};

/** The row with its figure as a word, the figure kept for the popover. */
function inWords(row: KpiRow, raw: number | null | undefined): KpiRow {
  const word = WORDS[row.label];
  if (!word || raw == null || row.noData) return row;
  return { ...row, value: word(raw), exact: row.valueSuffix ? `${row.value} ${row.valueSuffix}` : row.value, valueSuffix: undefined };
}

/** A grey, descriptive row. */
function neutral(label: string, value: string, precision: PrecisionTier, about: Described, valueSuffix?: string): KpiRow {
  return { label, value, precision, valueSuffix, colorClass: NEUTRAL, info: { ...about, legend: null } };
}

/** A figure the source has no value for here - "No data" in grey (and
 *  left out of the section score), never a stand-in number. */
function missing(label: string, precision: PrecisionTier, about: Described): KpiRow {
  return { label, value: "No data", precision, colorClass: NEUTRAL, noData: true, info: { ...about, legend: null } };
}

/** scored(), or a "No data" row when `raw` is missing. */
function scoredOrMissing(
  label: string,
  raw: number | null,
  value: (n: number) => string,
  precision: PrecisionTier,
  scale: NumericScale,
  fmt: (n: number) => string,
  about: Described,
  valueSuffix?: string
): KpiRow {
  return raw == null ? missing(label, precision, about) : scored(label, raw, value(raw), precision, scale, fmt, about, valueSuffix);
}

// ---- Formatting helpers -----------------------------------------------------

const num = (n: number, digits = 0) => (Math.round(n * 10 ** digits) / 10 ** digits).toLocaleString(undefined, { maximumFractionDigits: digits });
const withUnit = (unit: string, digits = 0) => (n: number) => `${num(n, digits)}${unit}`;
const signedPct = (n: number) => `${n > 0 ? "+" : ""}${num(n, 1)}%`;
/** "2.1 million" / "6,800" - a population estimate, not a census count. */
const roughPeople = (n: number) => (n >= 1e6 ? `${num(n / 1e6, 1)} million` : num(Math.round(n / 100) * 100));

/** "$4.0 trillion" / "$312.5 billion" - GDP is always quoted in US dollars. */
function formatGdpUsd(value: number): string {
  if (value >= 1e12) return `$${(value / 1e12).toFixed(1)} trillion`;
  if (value >= 1e9) return `$${(value / 1e9).toFixed(1)} billion`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)} million`;
  return `$${value.toFixed(0)}`;
}

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

// ---- Colour scales -------------------------------------------------------------
// Where a field feeds a section score, its scale matches lib/dataset/assemble.ts's
// RANGES - except PM2.5 and the homicide rate, coloured by fixed bands that
// match how they're usually judged. The others are disclosed judgement calls
// for comparing places (a comfortable ~20 °C year, ~50% humidity, UV ~3...).

const SCALES = {
  gdp: { kind: "log", minLog: 9, maxLog: 13.5 }, // $1bn to ~$30tn
  gdpRank: { kind: "rank", of: 214 },
  gdpGrowth: { kind: "higher", ...RANGES.gdpGrowth },
  // averageSalaryGbp is GNI per capita x 0.79 - the scoring range, converted.
  salaryGbp: { kind: "higher", min: 1580, max: 71100 },
  unemployment: { kind: "lower", ...RANGES.unemployment },
  inflation: { kind: "ideal", ...RANGES.inflation },
  // Under 2 per 100k is Western Europe / East Asia; above 10 is among the
  // world's most violent (the global average is ~6).
  homicide: { kind: "bands", goodMax: 2, moderateMax: 10 },
  temperature: { kind: "ideal", ideal: 20, range: RANGES.temperatureDistanceFrom20C.max },
  summerHigh: { kind: "ideal", ideal: 25, range: 15 },
  winterLow: { kind: "ideal", ideal: 8, range: 20 },
  rainfall: { kind: "ideal", ideal: 1000, range: RANGES.rainfallDistanceFromIdeal.max, floor: 0 },
  sunshine: { kind: "higher", ...RANGES.sunshineHrs },
  snowfall: { kind: "lower", ...RANGES.snowfallCm },
  humidity: { kind: "ideal", ideal: 50, range: 50, floor: 0 },
  // After the WHO's interim targets: 10 (target 4) and 25 (target 2) µg/m³.
  pm25: { kind: "bands", goodMax: 10, moderateMax: 25 },
  uv: { kind: "ideal", ideal: 3, range: 8, floor: 0 },
  // Half of all places have had 2 or fewer; above 30 is about the most
  // active fifth (Tokyo 841, Santiago 563, Athens 106, Los Angeles 80;
  // San Francisco's 27 is amber).
  earthquakes: { kind: "bands", goodMax: 5, moderateMax: 30, integer: true },
  volcanoKm: { kind: "higher", min: 0, max: 50 },
  lifeExpectancy: { kind: "higher", min: 50, max: 85 },
  internetUsers: { kind: "higher", min: 0, max: 100 },
  broadband: { kind: "higher", min: 10, max: 300 },
  mobile: { kind: "higher", min: 5, max: 150 },
  pisa: { kind: "higher", ...RANGES.pisaScore },
  score: { kind: "score" },
  regionGrowth: { kind: "higher", ...RANGES.regionGrowth },
  regionWealth: { kind: "higher", ...RANGES.regionWealth },
  newBusinesses: { kind: "higher", ...RANGES.newBusinesses },
  affluence: { kind: "higher", min: 35, max: 85 },
  crimeVsNational: { kind: "lower", ...CRIME_VS_NATIONAL },
  corporateTax: { kind: "lower", ...RANGES.corporateTax },
  personalTax: { kind: "lower", ...RANGES.personalTax },
  costOfLiving: { kind: "higher", min: 0, max: 100 },
  taxRevenue: { kind: "lower", ...RANGES.taxRevenue },
} satisfies Record<string, NumericScale>;


const WB = (code: string) => `World Bank, World Development Indicators (${code}), latest year available`;
const WGI = "World Bank, Worldwide Governance Indicators";
const WORLDCLIM = CLIMATE_SOURCE;
const OVERTURE = "Overture Maps places (OpenStreetMap and other open sources)";
const REGION_GDP_SOURCE = "OECD Regional Database, GDP per person by region (current prices) - US counties from the Bureau of Economic Analysis";
const REGION_GROWTH_SOURCE = "OECD Regional Database - real GDP by region (constant prices) as national statistics offices report it (US counties: Bureau of Economic Analysis); regions linked through GeoNames, Wikidata and Eurostat's municipality table";
// The years match pipeline/conflict.ts (GED 26.1: 2021-2025).
const UCDP = "Uppsala Conflict Data Program, Georeferenced Event Dataset 26.1 (CC BY 4.0)";
const AQUEDUCT = "WRI Aqueduct 4.0, World Resources Institute (2023, CC BY 4.0) - baseline, modelled from rainfall, river flows and water use";
/** Water figures are WRI's for the river basin, cut by province and
 *  aquifer (median ~370 km²) - not measured for the town itself. */
const BASIN_NOTE = "For its river basin";

/** Whether the dataset being served has a source's figures (a
 *  manifest.sources key: "age", "populationGrowth", "conflict",
 *  "inside"). The local figures added on 2026-10-24 - "No data" rows
 *  included - show only then: an older dataset, or one built in a month
 *  the source failed, has none of them. */
/** Recorded crime by town (2026-11-21, owner: "more criteria at city
 *  level"): each kind per 1,000 residents a year, coloured by how it
 *  compares with the country's own rate - recording differs between
 *  countries, so a town is judged against its own. "Too few to publish"
 *  where the source withholds small counts; "No data" for a town of a
 *  country with figures but none of its own; nothing elsewhere. */
const CRIME_ROWS: Record<CrimeKind, { label: string; definition: string }> = {
  violent: { label: "Violent crime", definition: "Physical assaults outside the home recorded by the police, per 1,000 residents a year." },
  burglary: { label: "Burglaries", definition: "Break-ins into homes recorded by the police, per 1,000 residents a year." },
  theft: { label: "Theft from people", definition: "Thefts from people without violence (pickpocketing, bag snatching without force...) recorded by the police, per 1,000 residents a year." },
  vehicle: { label: "Vehicle crime", definition: "Vehicles stolen or broken into, recorded by the police, per 1,000 residents a year." },
  vandalism: { label: "Vandalism", definition: "Deliberate damage to property recorded by the police, per 1,000 residents a year." },
};
/** Where a country's police count differently from the definitions above,
 *  and what "national" covers. */
const CRIME_BY_SOURCE: Record<string, { area: string; definitions?: Partial<Record<CrimeKind, string>>; versus?: string }> = {
  FR: { area: "France" },
  US: {
    area: "Reporting US cities",
    definitions: {
      violent: "Murders, rapes, robberies and aggravated assaults known to the city's police, per 1,000 residents a year.",
      burglary: "Break-ins into homes and businesses known to the city's police, per 1,000 residents a year.",
      theft: "Thefts without force or break-in (shoplifting, pickpocketing, thefts from cars and bicycles...) known to the city's police, per 1,000 residents a year.",
      vehicle: "Cars and other motor vehicles stolen, known to the city's police, per 1,000 residents a year.",
      vandalism: "Deliberate damage to property - not in the FBI's city figures.",
    },
  },
  NL: {
    area: "The Netherlands",
    definitions: {
      violent: "Violent and sexual crimes (assault, threats, stalking, sexual offences...) registered by the police, per 1,000 residents a year.",
      burglary: "Break-ins and thefts from homes registered by the police, per 1,000 residents a year.",
      theft: "Pickpocketing and bicycle thefts registered by the police, per 1,000 residents a year.",
      vehicle: "Cars, motorbikes and scooters stolen, and thefts from cars, registered by the police, per 1,000 residents a year.",
      vandalism: "Destruction and damage to property registered by the police, per 1,000 residents a year.",
    },
  },
  CA: {
    area: "Canada",
    definitions: {
      violent: "Violent Criminal Code offences (assaults, sexual assaults, robberies, threats, homicides...) reported by the town's police, per 1,000 residents a year.",
      burglary: "Break-ins into homes and businesses reported by the town's police, per 1,000 residents a year.",
      theft: "Thefts other than of motor vehicles (from people, shops, cars, bicycles...) reported by the town's police, per 1,000 residents a year.",
      vehicle: "Motor vehicles stolen, reported by the town's police, per 1,000 residents a year.",
      vandalism: "Mischief - deliberate damage to property - reported by the town's police, per 1,000 residents a year.",
    },
  },
  ES: {
    area: "Spain",
    definitions: {
      violent: "Homicides and attempts, assaults, sexual offences and violent robberies known to the police, per 1,000 residents a year.",
      burglary: "Break-ins into homes known to the police, per 1,000 residents a year.",
      theft: "Thefts without force or violence (pickpocketing, bag snatching...) known to the police, per 1,000 residents a year.",
      vehicle: "Vehicles stolen, known to the police, per 1,000 residents a year.",
      vandalism: "Deliberate damage to property - not in Spain's municipal figures.",
    },
  },
  // Australia (2026-12-01): by state, each beside its own state's rate.
  "AU-NSW": { area: "New South Wales", versus: "state", definitions: {
      violent: "Homicides, assaults (domestic violence included), sexual offences and robberies recorded by NSW Police, per 1,000 residents a year.",
      burglary: "Break-ins into homes recorded by NSW Police, per 1,000 residents a year.",
      theft: "Thefts other than from shops, homes and vehicles (from people, bicycles...) recorded by NSW Police, per 1,000 residents a year.",
      vehicle: "Vehicles stolen or broken into, recorded by NSW Police, per 1,000 residents a year.",
      vandalism: "Property damage and arson recorded by NSW Police, per 1,000 residents a year.",
    } },
  "AU-VIC": { area: "Victoria", versus: "state", definitions: {
      violent: "Homicides, assaults (domestic violence included), sexual offences and robberies recorded by Victoria Police, per 1,000 residents a year.",
      burglary: "Break-ins into homes recorded by Victoria Police, per 1,000 residents a year.",
      theft: "Thefts other than from shops, homes and vehicles (from people, bicycles...) recorded by Victoria Police, per 1,000 residents a year.",
      vehicle: "Vehicles stolen or broken into, recorded by Victoria Police, per 1,000 residents a year.",
      vandalism: "Property damage and arson recorded by Victoria Police, per 1,000 residents a year.",
    } },
  "AU-QLD": { area: "Queensland", versus: "state", definitions: {
      violent: "Homicides, assaults (domestic violence included), sexual offences and robberies recorded by Queensland Police, per 1,000 residents a year.",
      burglary: "Break-ins into homes recorded by Queensland Police, per 1,000 residents a year.",
      theft: "Thefts other than from shops, homes and vehicles (from people, bicycles...) recorded by Queensland Police, per 1,000 residents a year.",
      vehicle: "Vehicles stolen or broken into, recorded by Queensland Police, per 1,000 residents a year.",
      vandalism: "Property damage and arson recorded by Queensland Police, per 1,000 residents a year.",
    } },
  AU: { area: "Its state" },
  GB: {
    area: "England and Wales",
    definitions: {
      violent: "Violence against the person (assaults, harassment, domestic violence included), sexual offences and robbery recorded by the police, per 1,000 residents a year.",
      burglary: "Break-ins into homes and businesses recorded by the police, per 1,000 residents a year.",
      theft: "Thefts from people, bicycle thefts and other thefts (not shoplifting) recorded by the police, per 1,000 residents a year.",
      vehicle: "Thefts of and from vehicles, and tampering with them, recorded by the police, per 1,000 residents a year.",
      vandalism: "Criminal damage and arson recorded by the police, per 1,000 residents a year.",
    },
  },
};

function crimeRows(countryCode: string, s: CityExploreData["safetyStability"], visitors = 1): KpiRow[] {
  const sourceKey = s.crimeSource ?? CRIME_COUNTRIES[countryCode];
  if (!sourceKey || !hasSource("crime")) return [];
  return CRIME_KINDS.map((kind, k) => {
    const { label } = CRIME_ROWS[kind];
    const bySource = CRIME_BY_SOURCE[sourceKey];
    const definition = bySource?.definitions?.[kind] ?? CRIME_ROWS[kind].definition;
    const rate = s.crimeRates?.[k] ?? null;
    const nat = s.crimeNationalRates?.[k] ?? null;
    const about = {
      definition:
        definition +
        (s.crimeYears ? ` Average of ${s.crimeYears}.` : "") +
        (nat != null ? ` ${bySource?.area ?? "The whole country"}: ${num(nat, 1)}.` : "") +
        " Only crimes reported to and recorded by the police are counted, and a town centre with many visitors counts their thefts too.",
      source: CRIME_SOURCES[sourceKey] ?? sourceKey,
    };
    if (s.crimeArea) about.definition += ` The town has no figure of its own: these are for ${s.crimeArea}.`;
    const v = VISITOR_KINDS.has(k) ? visitors : 1;
    if (v > 1.05)
      about.definition += ` Many visitors come here (its restaurants and bars, for its residents): the colour and the score count the rate as if ${Math.round((1 - 1 / v) * 100)}% lower.`;
    if (rate == null || nat == null) return missing(label, "city", about);
    if (rate === CRIME_TOO_FEW) return neutral(label, "Too few to publish", "city", { ...about, definition: about.definition + " Too few were recorded here for the figure to be published." });
    const pct = Math.round((rate / nat) * 100);
    const versus = bySource?.versus ?? "national";
    const row = scored(label, pct / v, `${num(rate, 1)} per 1,000`, "city", SCALES.crimeVsNational, (n) => `${num(n)}% of the ${versus} rate`, about, `(${num(rate / nat, 1)}× ${versus})`);
    return s.crimeArea ? { ...row, note: `For ${s.crimeArea}` } : row;
  });
}

/** Unemployment and median household income, each beside the country's -
 *  "For <area>" when the town has no figure of its own; nothing for a
 *  country without local figures. */
/** Local affluence (2026-12-12, owner: wealth signals): where the place
 *  stands in its country for wealth-linked businesses (and private pools
 *  where pools are rare), in words; its percentile in the info. No row
 *  where there's too little to rank - never an estimate. */
const AFFLUENCE_WORDS: [number, string][] = [
  [95, "Very high"],
  [85, "High"],
  [65, "Above average"],
  [35, "Average"],
  [0, "Below average"],
];
function affluenceRow(e: CityExploreData["economy"], country: string): KpiRow | null {
  const p = e.affluencePct;
  if (p == null) return null;
  const word = AFFLUENCE_WORDS.find(([min]) => p >= min)![1];
  const top = Math.max(1, 100 - p);
  return {
    ...scored(
      "Local affluence",
      p,
      word,
      "city",
      SCALES.affluence,
      (n) => `top ${Math.max(1, 100 - n)}%`,
      {
        definition: `How the area near the centre compares with the rest of ${country} for signs of wealth: private banks and wealth managers, marinas and yacht clubs, golf, polo and country clubs, private schools, luxury brands, fine dining - and, in countries where they're rare, private swimming pools. Ranked only among ${country}'s places with enough of these to measure.`,
        source: "Overture Maps places and base water (CDLA Permissive 2.0), Piltri's ranking",
      }
    ),
    exact: p >= 50 ? `Top ${top}% in ${country}` : `${p}th percentile in ${country}`,
  };
}

function localEconomyRows(e: CityExploreData["economy"], countryCode: string): KpiRow[] {
  const src = ECONOMY_SOURCES[e.economySource ?? ""] ?? (hasSource("economy") ? ECONOMY_SOURCES[countryCode] : undefined);
  if (!src) return [];
  const rows: KpiRow[] = [];
  const uAbout = {
    definition:
      (src.unemploymentDefinition ?? "The share of people in the labour force - working or looking for work - who are out of a job and looking for one.") +
      (e.unemploymentYear ? ` ${e.unemploymentYear}.` : "") +
      (e.unemploymentNationalPct != null ? ` ${src.area}: ${e.unemploymentNationalPct}%.` : "") +
      (e.unemploymentArea ? ` The town has no figure of its own: this is ${e.unemploymentArea}'s.` : ""),
    source: src.text,
  };
  // A country without local unemployment figures (Spain) shows no row for it.
  if (src.noUnemployment) {
    // nothing
  } else if (e.unemploymentPct == null || !e.unemploymentNationalPct) rows.push(missing("Unemployment", "city", uAbout));
  else {
    const ratio = (e.unemploymentPct / e.unemploymentNationalPct) * 100;
    const row = scored("Unemployment", ratio, `${num(e.unemploymentPct, 1)}%`, "city", SCALES.crimeVsNational, (n) => `${num(n / 100, 1)}× national`, uAbout, `(${num(e.unemploymentPct / e.unemploymentNationalPct, 1)}× national)`);
    rows.push(e.unemploymentArea ? { ...row, note: `For ${e.unemploymentArea}` } : row);
  }
  const money = (n: number) => new Intl.NumberFormat("en-GB", { style: "currency", currency: src.currency, currencyDisplay: "narrowSymbol", maximumFractionDigits: 0 }).format(n);
  const iAbout = {
    definition:
      (src.incomeDefinition ?? "The household income in the middle: half of the households earn more, half less - before tax, all its members together.") +
      (e.incomeYear ? ` ${e.incomeYear}.` : "") +
      (e.incomeArea ? ` The town has no figure of its own: this is ${e.incomeArea}'s.` : ""),
    source: src.text,
  };
  if (e.incomeMedian == null || e.incomeVsNationalPct == null) rows.push(missing(src.incomeLabel ?? "Household income", "city", iAbout));
  else {
    const row = scored(src.incomeLabel ?? "Household income", e.incomeVsNationalPct, money(e.incomeMedian), "city", SCALES.regionWealth, vsNationalLegend, iAbout, `(${vsNationalText(e.incomeVsNationalPct)})`);
    rows.push(e.incomeArea ? { ...row, note: `For ${e.incomeArea}` } : row);
  }
  // Poverty (2026-11-28), for the countries with local figures.
  if (src.povertyDefinition) {
    const pAbout = {
      definition:
        src.povertyDefinition +
        (e.povertyYear ? ` ${e.povertyYear}.` : "") +
        (e.povertyNationalPct != null ? ` ${src.area}: ${e.povertyNationalPct}%.` : "") +
        (e.povertyArea ? ` The town has no figure of its own: this is ${e.povertyArea}'s.` : ""),
      source: src.text,
    };
    const label = src.povertyLabel ?? "Poverty rate";
    if (e.povertyPct == null || !e.povertyNationalPct) rows.push(missing(label, "city", pAbout));
    else {
      const ratio = (e.povertyPct / e.povertyNationalPct) * 100;
      const row = scored(label, ratio, `${num(e.povertyPct, 1)}%`, "city", SCALES.crimeVsNational, (n) => `${num(n / 100, 1)}× national`, pAbout, `(${num(e.povertyPct / e.povertyNationalPct, 1)}× national)`);
      rows.push(e.povertyArea ? { ...row, note: `For ${e.povertyArea}` } : row);
    }
  }
  // New businesses (2026-11-29), for the countries with local figures.
  if (src.newBusinessesDefinition) {
    const bLabel = src.newBusinessesLabel ?? "New businesses";
    const bAbout = {
      definition:
        src.newBusinessesDefinition +
        (e.newBusinessesYear ? ` ${e.newBusinessesYear}.` : "") +
        (e.newBusinessesNationalPer1k != null ? ` ${src.area}: ${num(e.newBusinessesNationalPer1k, 1)} per 1,000.` : "") +
        (e.newBusinessesArea ? ` The town has no figure of its own: this is ${e.newBusinessesArea}'s.` : ""),
      source: src.text,
    };
    if (e.newBusinessesPer1k == null || !e.newBusinessesNationalPer1k) rows.push(missing(bLabel, "city", bAbout));
    else {
      const ratio = (e.newBusinessesPer1k / e.newBusinessesNationalPer1k) * 100;
      const row = scored(bLabel, ratio, `${num(e.newBusinessesPer1k, 1)} per 1,000`, "city", SCALES.newBusinesses, (n) => `${num(n / 100, 1)}× national`, bAbout, `(${num(e.newBusinessesPer1k / e.newBusinessesNationalPer1k, 1)}× national)`);
      rows.push(e.newBusinessesArea ? { ...row, note: `For ${e.newBusinessesArea}` } : row);
    }
  }
  return rows;
}

export function hasSource(key: string): boolean {
  return key in manifest.sources;
}

/** Whether a kind's Yes counts airports within AIRPORT_REACH_KM of the
 *  centre rather than in the city: datasets from 2026-10-30 (their source
 *  says so); before, airports were counted in the city like the rest. */
export function airportsByReach(kind: string): boolean {
  return (kind === "intlAirport" || kind === "localAirport") && /airports within/.test(manifest.sources.inside ?? "");
}

/** Water stress for the river basin: WRI's level, with the share used
 *  (2026-11-07). Colours follow WRI's categories, as the score does
 *  (waterStressScore in lib/dataset/assemble.ts). */
function waterStressRow(pct: number | null): KpiRow {
  const about = {
    definition:
      "How much of the water renewed each year - rain, rivers, groundwater recharge - is drawn by homes, farms and industry, for the river basin the place is in (not the town alone). Over 40% is high: a dry year can bring shortages. Over 100% means more is drawn than is renewed. Arid basins have little water to share at all.",
    source: AQUEDUCT,
  };
  if (pct == null) return { ...missing("Water stress", "city", about), note: BASIN_NOTE };
  const [level, tier]: [string, Tier] =
    pct === WATER_STRESS_ARID
      ? ["Arid, little used", "poor"]
      : pct < 10
        ? ["Low", "good"]
        : pct < 20
          ? ["Low-medium", "good"]
          : pct < 40
            ? ["Medium-high", "moderate"]
            : pct < 80
              ? ["High", "poor"]
              : ["Extremely high", "poor"];
  const share = pct === WATER_STRESS_ARID ? undefined : pct >= 100 ? "(over 100% used)" : `(${num(pct, 1)}% used)`;
  return {
    ...categorical("Water stress", level, "city", tier, [
      { tier: "good", text: "Low - under 20% of the renewed water used" },
      { tier: "moderate", text: "Medium-high - 20% to 40%" },
      { tier: "poor", text: "High - 40% or more, or an arid basin" },
    ], about),
    valueSuffix: share,
    note: BASIN_NOTE,
  };
}

/** Groundwater for the river basin and aquifer: stable, rising, or falling
 *  so many cm (inches) a year (2026-11-07; groundwaterScore). */
function groundwaterRow(cmPerYear: number | null, prefs: UnitPreferences): KpiRow {
  const about = {
    definition:
      "Whether the water table - the level of the water underground - is rising or falling, for the river basin and aquifer the place is in. Falling year after year means more is pumped than rain refills: wells run deeper and can dry up, and the ground can sink.",
    source: AQUEDUCT,
  };
  if (cmPerYear == null) return { ...missing("Groundwater", "city", about), note: BASIN_NOTE };
  const imperial = prefs.distance === "imperial";
  const rate = (cm: number) => (imperial ? `${num(Math.abs(cm) / 2.54, 1)} in` : `${num(Math.abs(cm), 1)} cm`);
  const level = cmPerYear === 0 ? "Stable" : cmPerYear < 0 ? "Rising" : cmPerYear <= 2 ? "Falling slowly" : cmPerYear <= 4 ? "Falling" : "Falling fast";
  const tier: Tier = cmPerYear <= 2 ? "good" : cmPerYear <= 4 ? "moderate" : "poor";
  return {
    ...categorical("Groundwater", level, "city", tier, [
      { tier: "good", text: `Stable, rising, or falling under ${rate(2)} a year` },
      { tier: "moderate", text: `Falling ${rate(2)} to ${rate(4)} a year` },
      { tier: "poor", text: `Falling more than ${rate(4)} a year` },
    ], about),
    // The rate under the figure, so the card fits beside Water stress
    // (2026-12-05); the river basin is in the "i".
    note: cmPerYear === 0 ? BASIN_NOTE : `${rate(cmPerYear)} a year`,
  };
}

/** Each section's KPI list - shared by the results page's detail panel,
 *  the Compare page and the printable report, so they never drift apart. */
export function buildKpiRows(section: SectionKey, data: CityExploreData, prefs: UnitPreferences): KpiRow[] {
  const temp = (c: number) => formatTemperature(c, prefs);
  const distance = (km: number) => formatDistanceKm(km, prefs);
  switch (section) {
    case "economy": {
      const e = data.economy;
      const costOfLivingAbout = {
        definition:
          "How expensive everyday goods and services are, rescaled 0-100 (higher is more expensive). Scored higher-is-better: dear prices usually go with high incomes and in-demand places.",
        source: WB("PA.NUS.PRVT.PLI, price level index"),
      };
      // Two per line on the results page: GDP | rank, growth | inflation,
      // salary | unemployment, cost of living | purchasing power, tax |
      // currency, the three GDP sectors.
      const inflationRow =
        // Datasets from 2026-11-06 (before, the field isn't there at all).
        e.inflationPct === undefined
          ? null
          : scoredOrMissing("Inflation", e.inflationPct, (n) => `${n.toFixed(1)}%`, "country", SCALES.inflation, withUnit("%", 1), {
              definition:
                "How much consumer prices rose over the latest year. Around 2% is what most central banks aim for; much higher eats into savings and salaries, and falling prices (deflation) usually go with a weak economy.",
              source: WB("FP.CPI.TOTL.ZG"),
            });
      // The region's own wealth, first (2026-11-17, owner: local economy).
      const regionAbout = {
        definition:
          "GDP per person of the region this place is in (a small region - a county, département or province - where reported, else the larger region), compared with the country's figure for the same year." +
          (e.regionGdpPerHeadPpp != null
            ? ` In ${e.regionGdpYear}: ${e.regionGdpPerHeadPpp.toLocaleString("en-GB")} international dollars a person at purchasing-power parity${e.regionGdpVsNationalPct != null ? `, ${vsNationalText(e.regionGdpVsNationalPct).replace("national", `${data.country}'s figure`)}` : ""}. Output is counted where people work, so a region that draws commuters reads high.`
            : ` ${data.country} doesn't publish one recent enough (2021 or later), so none is shown - the country's figures are below.`),
        source: REGION_GDP_SOURCE,
      };
      // The region's real growth (2026-11-20, owner: total growth, recent, one method).
      const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)}%/yr`;
      const growthAbout = {
        definition:
          "How fast the economy of the region this place is in has grown: real GDP (after inflation), average change a year over ten years, as the country's statistics office reports it." +
          (e.regionGrowthPctYr != null
            ? ` Region: ${e.regionGrowthArea}, ${e.regionGrowthFromYear}-${e.regionGrowthToYear}.${e.regionGrowthNationalPctYr != null ? ` ${data.country} as a whole: ${signed(e.regionGrowthNationalPctYr)} over the same years.` : ""}`
            : e.regionGrowthNationalPctYr != null
              ? ` This place couldn't be tied to one of ${data.country}'s reported regions. ${data.country} as a whole: ${signed(e.regionGrowthNationalPctYr)} over the last ten reported years.`
              : ` ${data.country} doesn't report regional figures to the OECD - the country's figures are below.`),
        source: REGION_GROWTH_SOURCE,
      };
      const rows: (KpiRow | null)[] = [
        !hasSource("regionGrowth")
          ? null
          : e.regionGrowthPctYr == null
            ? missing("Economic growth", "city", growthAbout)
            : scored("Economic growth", e.regionGrowthPctYr, signed(e.regionGrowthPctYr), "city", SCALES.regionGrowth, signed, growthAbout, `(${e.regionGrowthArea}, ${e.regionGrowthFromYear}-${e.regionGrowthToYear})`),
        !hasSource("regionGdp")
          ? null
          : e.regionGdpPerHeadPpp == null
            ? missing("Regional wealth", "city", regionAbout)
            : e.regionGdpVsNationalPct != null
              ? {
                  // The gap to the national average, not "174% of national"
                  // (2026-12-09, owner: it read like an error): +74%,
                  // "above national"; the region and year under it.
                  ...scored("Regional wealth", e.regionGdpVsNationalPct, vsNationalFigure(e.regionGdpVsNationalPct), "city", SCALES.regionWealth, vsNationalLegend, regionAbout, vsNationalWord(e.regionGdpVsNationalPct)),
                  note: e.regionGdpArea ? `${e.regionGdpArea}, ${e.regionGdpYear}` : String(e.regionGdpYear),
                }
              : neutral("Regional wealth", `${e.regionGdpPerHeadPpp.toLocaleString("en-GB")} PPP`, "city", regionAbout, `(${e.regionGdpYear})`),
        // Businesses near the centre (2026-11-21, owner), like restaurants per 1,000.
        // The local economy (2026-11-22, owner: "flagging whether the economy is thriving").
        ...localEconomyRows(e, data.countryCode),
        affluenceRow(e, data.country),
        e.businessesWithin5km == null
          ? null
          : (() => {
              const about = {
                definition:
                  "Shops, cafés and restaurants, offices and services (banks, lawyers, hairdressers, garages...), hotels and private health practices within 5 km of the centre, per 1,000 people living in those 5 km" +
                  (e.businessesPer1k != null ? ` - ${e.businessesWithin5km.toLocaleString("en-GB")} listed.` : ".") +
                  " Counted from open map listings, which are thinner in some countries (China, much of Africa), so compare places within a country first.",
                source: `${OVERTURE}; residents from GHS-POP 2025 (EC JRC)`,
              };
              return e.businessesPer1k == null
                ? missing("Businesses", "city", about)
                : scored("Businesses", e.businessesPer1k, num(e.businessesPer1k, 1), "city", { kind: "ratio", cap: AMENITY_RATIOS.businesses.cap }, (n) => `${num(n, 1)} per 1,000 residents`, about, "per 1k people");
            })(),
        e.gdpUsd != null
          ? scored("GDP", e.gdpUsd, formatGdpUsd(e.gdpUsd), "country", SCALES.gdp, formatGdpUsd, {
              definition: "The total value of everything the country produces in a year, in US dollars. Larger economies tend to offer more jobs and services.",
              source: WB("NY.GDP.MKTP.CD"),
            })
          : null,
        e.gdpWorldRank != null
          ? scored("GDP world rank", e.gdpWorldRank, ordinal(e.gdpWorldRank), "country", SCALES.gdpRank, (n) => ordinal(Math.round(n)), {
              definition: "The country's position by GDP among 214 economies (1st is the largest).",
              source: WB("NY.GDP.MKTP.CD"),
            })
          : null,
        scoredOrMissing("GDP growth (5 yrs)", e.economicGrowth5yrGdpPct, signedPct, "country", SCALES.gdpGrowth, signedPct, {
          definition: "How much the economy has grown over roughly the last five years, after inflation.",
          source: WB("NY.GDP.MKTP.KD, constant 2015 US$"),
        }),
        inflationRow,
        scoredOrMissing("Average salary", e.averageSalaryGbp, (n) => formatCurrency(n, prefs), "country", SCALES.salaryGbp, (n) => formatCurrency(n, prefs), {
          definition: "Gross national income per person per year, in your currency - a guide to average income rather than a measured wage.",
          source: WB("NY.GNP.PCAP.CD"),
        }, "/ year"),
        scoredOrMissing("Unemployment rate", e.unemploymentRatePct, (n) => `${n.toFixed(1)}%`, "country", SCALES.unemployment, withUnit("%", 1), {
          definition: "Share of people who want to work but have no job (International Labour Organization estimate).",
          source: WB("SL.UEM.TOTL.ZS"),
        }),
        e.costOfLivingIndex != null
          ? scored("Cost of living index", e.costOfLivingIndex, `${e.costOfLivingIndex}`, "country", SCALES.costOfLiving, String, costOfLivingAbout)
          : missing("Cost of living index", "country", costOfLivingAbout),
        e.taxRevenuePctGdp != null
          ? scored("Tax revenue", e.taxRevenuePctGdp, `${e.taxRevenuePctGdp.toFixed(1)}% of GDP`, "country", SCALES.taxRevenue, (n) => `${num(n, 0)}% of GDP`, {
              definition: "Taxes collected by central government as a share of GDP. Lower scores better: a lighter overall tax burden.",
              source: WB("GC.TAX.TOTL.GD.ZS"),
            })
          : null,
        // Tax rates (2026-11-21, owner). Datasets before then don't have them.
        e.corporateTaxPct === undefined
          ? null
          : (() => {
              const about = {
                definition:
                  "The headline rate companies pay on their profits, central and local government combined." +
                  (e.corporateTaxPct != null ? ` Rate for ${e.corporateTaxYear}. Lower rates for small firms or special zones aren't shown.` : ` The OECD doesn't publish one for ${data.country}.`),
                source: "OECD Corporate Tax Statistics (combined statutory corporate income tax rate)",
              };
              return e.corporateTaxPct == null
                ? missing("Corporate tax", "country", about)
                : scored("Corporate tax", e.corporateTaxPct, `${num(e.corporateTaxPct, 1)}%`, "country", SCALES.corporateTax, withUnit("%", 1), about, `(${e.corporateTaxYear})`);
            })(),
        e.personalTopTaxPct === undefined
          ? null
          : (() => {
              // The OECD's rate, else Wikipedia's (2026-12-05, owner).
              const wiki = e.personalTopTaxSource === "wikipedia";
              const about = {
                definition:
                  "The highest rate of income tax on salaries, central and local government combined - what the top earners pay on each extra unit of income." +
                  (e.personalTopTaxPct == null
                    ? ` Neither the OECD nor Wikipedia gives a single rate for ${data.country}.`
                    : wiki
                      ? " The OECD only publishes it for its 38 members, so this is the highest rate in Wikipedia's list of countries by tax rates - a community-kept figure, not an official one. Most people pay a lower average rate."
                      : ` Rate for ${e.personalTopTaxYear}. Most people pay a lower average rate.`),
                source: wiki
                  ? "Wikipedia, List of countries by tax rates (CC BY-SA 4.0)"
                  : "OECD Taxing Wages (top statutory personal income tax rate)",
              };
              return e.personalTopTaxPct == null
                ? missing("Top income tax rate", "country", about)
                : scored("Top income tax rate", e.personalTopTaxPct, `${num(e.personalTopTaxPct, 1)}%`, "country", SCALES.personalTax, withUnit("%", 1), about, wiki ? "(Wikipedia)" : `(${e.personalTopTaxYear})`);
            })(),
        e.currency
          ? neutral("Currency", `${e.currency.name} (${e.currency.code})`, "country", {
              definition: "The country's official currency.",
              source: "GeoNames country information",
            })
          : null,
        ...gdpSectorRows(data),
      ];
      return rows.filter((r): r is KpiRow => r != null);
    }
    case "safetyStability": {
      const s = data.safetyStability;
      const trendAbout = { definition: "The direction of the political stability score over roughly the last five years.", source: WGI };
      const events = s.conflictEvents5yr;
      const conflictRow =
        events == null
          ? null
          : categorical(
              "Armed conflict nearby",
              events === 0 ? "None" : `${events.toLocaleString()} deadly ${events === 1 ? "event" : "events"}`,
              "pinned",
              events === 0 ? "good" : events <= 5 ? "moderate" : "poor",
              [
                { tier: "good", text: "None within 50 km in 2021-2025" },
                { tier: "moderate", text: "1 to 5 deadly events" },
                { tier: "poor", text: "More than 5" },
              ],
              {
                definition:
                  "Deadly events of organised violence - fighting between states or armed groups, and their attacks on civilians - within 50 km of the centre in 2021-2025. Each event is individually recorded from news and local sources; ordinary crime isn't included." +
                  (events ? ` Together they killed about ${(s.conflictDeaths5yr ?? 0).toLocaleString()} people.` : ""),
                source: UCDP,
              }
            );
      return [
        ...(conflictRow ? [conflictRow] : []),
        ...crimeRows(data.countryCode, s, visitorFactor(data.liveability.restaurantsBarsPer1k)),
        scoredOrMissing("Political stability score", s.politicalStabilityScore, String, "country", SCALES.score, String, {
          definition: "How unlikely political instability or politically motivated violence is, as a 0-100 rank among countries (higher is more stable).",
          source: WGI,
        }),
        scoredOrMissing("Rule of law score", s.ruleOfLawScore, String, "country", SCALES.score, String, {
          definition: "Confidence in the rules of society - contracts, property rights, police and courts - as a 0-100 rank among countries.",
          source: WGI,
        }),
        scoredOrMissing("Homicide rate", s.homicideRatePer100k, (n) => `${n.toFixed(1)} / 100k`, "country", SCALES.homicide, withUnit(" per 100k", 1), {
          definition: "Intentional homicides per 100,000 people per year - the most comparable crime statistic between countries.",
          source: "UNODC, via " + WB("VC.IHR.PSRC.P5"),
        }),
        s.safetyTrend
          ? categorical(
              "Safety trend",
              s.safetyTrend,
              "country",
              s.safetyTrend === "Improving" ? "good" : s.safetyTrend === "Worsening" ? "poor" : "moderate",
              [
                { tier: "good", text: "Improving - political stability up 5% or more" },
                { tier: "moderate", text: "Stable - within 5% either way" },
                { tier: "poor", text: "Worsening - down 5% or more" },
              ],
              trendAbout
            )
          : missing("Safety trend", "country", trendAbout),
      ];
    }
    case "climate": {
      const c = data.climate;
      const rows: (KpiRow | null)[] = [
        scoredOrMissing("Avg annual temperature", c.avgAnnualTemperatureC, temp, "pinned", SCALES.temperature, temp, {
          definition: "The average of day and night temperatures across the whole year.",
          source: WORLDCLIM,
        }),
        c.hottestMonthHighC != null
          ? scored("Summer high", c.hottestMonthHighC, temp(c.hottestMonthHighC), "pinned", SCALES.summerHigh, temp, {
              definition: "The average daytime high in the hottest month.",
              source: WORLDCLIM,
            })
          : null,
        c.coldestMonthLowC != null
          ? scored("Winter low", c.coldestMonthLowC, temp(c.coldestMonthLowC), "pinned", SCALES.winterLow, temp, {
              definition: "The average night-time low in the coldest month.",
              source: WORLDCLIM,
            })
          : null,
        scoredOrMissing("Avg annual rainfall", c.avgAnnualRainfallMm, (n) => `${n} mm`, "pinned", SCALES.rainfall, withUnit(" mm"), {
          definition: "Total rain and snow (measured as water) in an average year.",
          source: WORLDCLIM,
        }),
        scoredOrMissing("Avg annual sunshine", c.avgAnnualSunshineHrs, (n) => `${n} hrs`, "pinned", SCALES.sunshine, withUnit(" hrs"), {
          definition: "Hours of direct sunshine in a year - an estimate derived from solar radiation, not a measured count.",
          source: `${WORLDCLIM}; FAO-56 sunshine estimate`,
        }),
        scoredOrMissing("Avg annual snowfall", c.avgAnnualSnowfallCm, (n) => `${n} cm`, "pinned", SCALES.snowfall, withUnit(" cm"), {
          definition: "Snow in a year - an estimate from the precipitation falling in months cold enough for snow.",
          source: WORLDCLIM,
        }),
        scoredOrMissing("Avg annual humidity", c.avgAnnualHumidityPct, (n) => `${n}%`, "pinned", SCALES.humidity, withUnit("%"), {
          definition: "Average relative humidity across the year. Around 50% is usually the most comfortable.",
          source: WORLDCLIM,
        }),
        c.avgAnnualPm25 != null
          ? scored("Air pollution (PM2.5)", c.avgAnnualPm25, `${c.avgAnnualPm25} µg/m³`, "pinned", SCALES.pm25, withUnit(" µg/m³"), {
              definition:
                "Average yearly level of fine particles in the air, the pollutant most linked to health effects. The WHO guideline is 5 µg/m³." +
                (c.avgAnnualPm25IsNational ? ` This place is outside the satellite map, so this is ${data.country}'s national estimate.` : ""),
              source: c.avgAnnualPm25IsNational
                ? "World Health Organization, data.who.int (national estimate, 2023)"
                : "Satellite-derived estimates, Atmospheric Composition Analysis Group, Washington University (2024)",
            })
          : null,
        c.avgAnnualUvIndexMax != null
          ? scored("Avg UV index", c.avgAnnualUvIndexMax, `${c.avgAnnualUvIndexMax}`, "pinned", SCALES.uv, (n) => num(n, 1), {
              definition: "The average midday UV index across the year, including cloud. Higher means more sunburn risk; very low means little sun.",
              source: "NASA POWER, 2001-2020 averages, converted to the midday value",
            })
          : null,
        hasSource("water") ? waterStressRow(c.waterStressPct ?? null) : null,
        hasSource("water") ? groundwaterRow(c.groundwaterTrendCmYr ?? null, prefs) : null,
        c.earthquakeCount50yr != null
          ? scored("Seismic activity", c.earthquakeCount50yr, `${c.earthquakeCount50yr} quakes`, "pinned", SCALES.earthquakes, withUnit(" quakes"), {
              definition: "The number of magnitude 5+ earthquakes within 200 km since 1970 - a real count, not a risk model.",
              source: "US Geological Survey earthquake catalogue",
            })
          : null,
        c.distanceToVolcanoKm != null
          ? scored("Distance to volcano", c.distanceToVolcanoKm, distance(c.distanceToVolcanoKm), "pinned", SCALES.volcanoKm, distance, {
              definition: "Straight-line distance to the nearest volcano. Further is safer.",
              source: "GeoNames",
            })
          : null,
        c.coastalFloodExposure
          ? categorical(
              "Coastal flood exposure",
              c.coastalFloodExposure,
              "pinned",
              c.coastalFloodExposure === "Low" ? "good" : c.coastalFloodExposure === "Moderate" ? "moderate" : "poor",
              [
                { tier: "good", text: "Low - higher ground or further inland" },
                { tier: "moderate", text: "Moderate - 15 m or lower, within 10 km of the coast" },
                { tier: "poor", text: "High - 5 m or lower, within 2 km of the coast" },
              ],
              { definition: "A simple proxy from elevation and distance to the sea - not a flood model.", source: "Natural Earth coastline, GeoNames elevation" }
            )
          : null,
        c.seaLevelRiseExposure
          ? categorical(
              "Sea level rise exposure",
              c.seaLevelRiseExposure,
              "pinned",
              c.seaLevelRiseExposure === "Low" ? "good" : c.seaLevelRiseExposure === "Moderate" ? "moderate" : "poor",
              [
                { tier: "good", text: "Low - higher ground or further inland" },
                { tier: "moderate", text: "Moderate - 10 m or lower, within 25 km of the coast" },
                { tier: "poor", text: "High - 2 m or lower, within 10 km of the coast" },
              ],
              {
                definition: "A long-term proxy from elevation and distance to the sea, set against the IPCC's high-end projection of about 1 m by 2100 - not an inundation model.",
                source: "Natural Earth coastline, GeoNames elevation",
              }
            )
          : null,
        neutral("Longest day", `${c.longestDayHours} hrs`, "pinned", {
          definition: "Hours from sunrise to sunset on the longest day of the year.",
          source: "Calculated from latitude",
        }),
        neutral("Shortest day", `${c.shortestDayHours} hrs`, "pinned", {
          definition: "Hours from sunrise to sunset on the shortest day of the year.",
          source: "Calculated from latitude",
        }),
        c.koppenCode
          ? climateTypeRow("Climate type", KOPPEN_LABELS[c.koppenCode] ?? c.koppenCode, "pinned", {
              definition: `The Köppen-Geiger climate classification for 1991-2020 (${c.koppenCode}).`,
              source: "Beck et al. (2023), 1 km Köppen-Geiger maps",
            })
          : null,
        c.koppenCode2085
          ? climateTypeRow("Climate by 2085", c.koppenCode2085 === c.koppenCode ? "Unchanged" : KOPPEN_LABELS[c.koppenCode2085] ?? c.koppenCode2085, "pinned", {
              definition: `The projected climate type for 2071-2099 (${c.koppenCode2085}) under a middle-of-the-road emissions scenario (SSP2-4.5).`,
              source: "Beck et al. (2023), 1 km Köppen-Geiger maps",
            })
          : null,
        c.elevationM != null
          ? neutral("Elevation", `${c.elevationM.toLocaleString()} m`, "pinned", {
              definition: "Height above sea level at the city centre.",
              source: "GeoNames (SRTM elevation)",
            })
          : null,
        c.climateReadinessScore != null
          ? scored("Climate change readiness", c.climateReadinessScore, `${c.climateReadinessScore}`, "country", SCALES.score, String, {
              definition: "How well the country could cope with and adapt to climate change, 0-100 (higher is better prepared).",
              source: "Notre Dame Global Adaptation Initiative (ND-GAIN)",
            })
          : null,
      ];
      // Words, not figures (2026-12-09, owner: "translate all criteria to
      // High, very high, medium, low... the exact score in the information").
      const raw: Record<string, number | null | undefined> = {
        "Avg annual temperature": c.avgAnnualTemperatureC,
        "Summer high": c.hottestMonthHighC,
        "Winter low": c.coldestMonthLowC,
        "Avg annual rainfall": c.avgAnnualRainfallMm,
        "Avg annual sunshine": c.avgAnnualSunshineHrs,
        "Avg annual snowfall": c.avgAnnualSnowfallCm,
        "Avg annual humidity": c.avgAnnualHumidityPct,
        "Air pollution (PM2.5)": c.avgAnnualPm25,
        "Avg UV index": c.avgAnnualUvIndexMax,
        "Seismic activity": c.earthquakeCount50yr,
        "Distance to volcano": c.distanceToVolcanoKm,
        "Longest day": c.longestDayHours,
        "Shortest day": c.shortestDayHours,
        Elevation: c.elevationM,
        "Climate change readiness": c.climateReadinessScore,
      };
      return rows.filter((r): r is KpiRow => r != null).map((r) => inWords(r, raw[r.label]));
    }
    case "liveability": {
      const l = data.liveability;
      // Places within 5 km of the centre per resident of those 5 km -
      // coloured on the score's log scale; the raw count is in the popover.
      const residents = residentsWithin5km(data.demographics.cityDensityPerKm2);
      const ratioRow = (label: string, ratio: number | null, count: number | null, ratioOf: keyof typeof AMENITY_RATIOS, what: string): KpiRow | null => {
        if (count == null) return null;
        const { per, cap } = AMENITY_RATIOS[ratioOf];
        const perText = `per ${per.toLocaleString()} residents`;
        // Short in the card, so it fits on one line (2026-12-05).
        const perShort = `per ${per >= 1000 ? `${per / 1000}k` : per} people`;
        const about = {
          definition:
            `${what} within 5 km of the centre, ${perText} of those 5 km` +
            (residents != null ? ` - ${count.toLocaleString()} places for about ${roughPeople(residents)} people.` : "."),
          source: `${OVERTURE}; residents from GHS-POP 2025 (EC JRC)`,
        };
        return ratio == null
          ? missing(label, "pinned", about)
          : scored(label, ratio, num(ratio, 1), "pinned", { kind: "ratio", cap }, (n) => `${num(n, 1)} ${perText}`, about, perShort);
      };
      const speedRow = (label: string, mbps: number | null, radiusKm: number | null, scale: NumericScale, kind: string): KpiRow | null => {
        if (mbps == null) return null;
        const radius = radiusKm ?? 5;
        return scored(
          label,
          mbps,
          `${mbps.toLocaleString()} Mbps`,
          "pinned",
          scale,
          withUnit(" Mbps"),
          {
            definition:
              `Average ${kind} download speed from Speedtest results within ${radius} km of the centre.` +
              (radius > 5 ? " Widened from 5 km because few tests were taken closer in." : ""),
            source: "Speedtest by Ookla, Global Fixed and Mobile Network Performance Maps (latest quarter)",
          },
          radius > 5 ? `(${radius} km)` : undefined
        );
      };
      const pisaRow = (label: string, score: number | null, subject: string): KpiRow | null =>
        score == null
          ? null
          : scored(label, score, `${Math.round(score)}`, "country", SCALES.pisa, (n) => num(n), {
              definition: `The average ${subject} score of 15-year-olds in the OECD's PISA test. Only countries that take part have a score.`,
              source: "OECD PISA, via " + WB(`LO.PISA.${subject === "mathematics" ? "MAT" : subject === "reading" ? "REA" : "SCI"}`),
            });
      // Distances only - the time by car or on foot is on the map, by road
      // (2026-12-05, owner: "only keep the distance, not the time").
      const distanceRow = (label: string, km: number | null, definition: string, source: string, mapKind: MapKind): KpiRow | null =>
        km == null
          ? null
          : onMap(neutral(
              label,
              distance(km),
              "pinned",
              { definition: `${definition} Whether closer is better depends on you, so it's shown in grey.`, source }
            ), mapKind);
      /** "Is there one in the city?" (2026-10-29, on request): Yes - in the
       *  city or within 1 km of its edge, or within 5 km of the centre where
       *  it has no mapped edge - its places all on the map; or No with the
       *  distance to the nearest (on a line under the name), its journey on
       *  the map. No count: the open data lists a university's departments
       *  and the odd language school as universities. Airports are "within
       *  80 km" - they sit outside towns - with how many and the nearest.
       *  Nature and airports are coloured by how near (NEARNESS; owner,
       *  2026-10-30: "should be a positive"), the rest Yes green, No red. */
      const insideRows = (inside: NonNullable<typeof l.inside>): KpiRow[] =>
        INSIDE_ROWS.flatMap(({ kind, label, what, source }) => {
          const figure = inside[kind];
          if (!figure) return [];
          const { count, nearestKm } = figure;
          // A lake beach only shows where there's one within reach.
          if (kind === "lakeBeach" && count === 0 && nearestKm == null) return [];
          const airport = airportsByReach(kind);
          const yes = count !== 0;
          const where = airport
            ? `within ${distance(AIRPORT_REACH_KM)} of the centre (about an hour by car)`
            : "in the city or within 1 km of its edge (within 5 km of the centre for a place without a mapped edge)";
          // How many, not Yes/No (2026-11-21, owner: "the actual number").
          const definition =
            `How many there are of ${what} ${where}.` +
            ` If there are none, the straight-line distance from the centre to the nearest one.` +
            (kind === "university" ? " Open map data sometimes lists a university's separate campuses or faculties as several." : "");
          const nearest = nearestKm != null ? `nearest ${distance(nearestKm)}` : `none within ${distance(500)}`;
          // A Yes from the line alone (a tram with no stop mapped - London's
          // Tramlink): nothing to show on the map yet (2026-11-06).
          const trackOnly = count === INSIDE_TRACK_ONLY;
          const note = trackOnly
            ? "the line runs through it; its stops aren't mapped yet"
            : airport && yes
              ? `within ${distance(AIRPORT_REACH_KM)} · nearest ${distance(nearestKm ?? 0)}`
              : yes
                ? undefined
                : nearest;
          const near = NEARNESS[kind];
          const tier: Tier = near
            ? (() => {
                const km = !airport && yes ? 0 : (nearestKm ?? Infinity);
                return km <= near.goodKm ? "good" : km <= near.okKm ? "moderate" : "poor";
              })()
            : yes
              ? "good"
              : "poor";
          const legend: LegendLine[] = near
            ? [
                { tier: "good", text: `${airport ? "" : "In the city or "}within ${distance(near.goodKm)}` },
                { tier: "moderate", text: `Within ${distance(near.okKm)}` },
                { tier: "poor", text: `Further than ${distance(near.okKm)}` },
              ]
            : [
                { tier: "good", text: "At least one in the city or within 1 km of it" },
                { tier: "poor", text: "None - the nearest one is further" },
              ];
          const value = trackOnly ? "Line only" : count.toLocaleString("en-GB");
          const row: KpiRow = { ...categorical(label, value, "pinned", tier, legend, { definition, source }), note };
          // A Yes shows every one on the map; a No, the journey to the
          // nearest (none to show when there's none within reach, or only
          // the line).
          return [trackOnly ? row : yes ? onMap(row, kind, "pin")! : nearestKm != null ? onMap(row, kind, "journey")! : row];
        });
      const rows: (KpiRow | null)[] = [
        ratioRow("Food & drink", l.restaurantsBarsPer1k, l.restaurantsBarsWithin5km, "restaurantsBars", "Restaurants, bars and cafés"),
        ratioRow("Parks", l.parksPer10k, l.parksWithin5km, "parks", "Parks and public gardens"),
        ratioRow("Cultural venues", l.culturalVenuesPer10k, l.culturalVenuesWithin5km, "cultural", "Museums, galleries, theatres and cinemas"),
        ratioRow("Family activities", l.familyActivitiesPer10k, l.familyActivitiesWithin5km, "family", "Playgrounds, zoos, aquariums and amusement or water parks"),
        speedRow("Broadband speed", l.broadbandDownloadMbps, l.broadbandRadiusKm, SCALES.broadband, "home broadband"),
        speedRow("Mobile speed", l.mobileDownloadMbps, l.mobileRadiusKm, SCALES.mobile, "mobile"),
        ...(l.inside ? insideRows(l.inside) : presenceRows(data)),
        scoredOrMissing("Healthcare quality score", l.healthcareQualityScore, String, "country", SCALES.score, String, {
          definition: "How well essential health services reach the population - mother and child care, infectious and chronic diseases, access - on a 0-100 index.",
          source: "World Health Organization (UHC service coverage index), via the World Bank",
        }),
        l.lifeExpectancyYears != null
          ? scored("Life expectancy", l.lifeExpectancyYears, `${l.lifeExpectancyYears.toFixed(1)} yrs`, "country", SCALES.lifeExpectancy, withUnit(" yrs", 1), {
              definition: "How many years a newborn can expect to live, on average.",
              source: WB("SP.DYN.LE00.IN"),
            })
          : null,
        l.internetUsersPct != null
          ? scored("Internet access", l.internetUsersPct, `${l.internetUsersPct.toFixed(1)}%`, "country", SCALES.internetUsers, withUnit("%"), {
              definition: "Share of the population using the internet.",
              source: WB("IT.NET.USER.ZS"),
            })
          : null,
        pisaRow("PISA maths score", l.pisaMathScore, "mathematics"),
        pisaRow("PISA reading score", l.pisaReadingScore, "reading"),
        pisaRow("PISA science score", l.pisaScienceScore, "science"),
        // With "is there one in the city?" (above), these distances are its
        // No's (2026-10-29).
        ...(l.inside ? [] : [
        distanceRow("Nearest hospital", l.distanceToHospitalKm ?? null, "Straight-line distance to the nearest hospital or emergency department (clinics and surgeries aren't counted).", OVERTURE, "hospital"),
        distanceRow("Distance to beach", l.distanceToBeachKm, "Straight-line distance to the nearest beach on the sea or ocean (not a river or estuary bank).", "GeoNames and OpenStreetMap beaches, Natural Earth coastline and rivers", "beach"),
        l.distanceToLakeBeachKm != null
          ? distanceRow("Distance to lake beach", l.distanceToLakeBeachKm, "Straight-line distance to the nearest beach on a lake or reservoir, up to 100 km.", "GeoNames and OpenStreetMap beaches, Natural Earth lakes and rivers", "lakeBeach")
          : null,
        distanceRow("Distance to mountain", l.distanceToMountainKm, "Straight-line distance to the nearest peak of 1,000 m or more that rises at least 500 m above the city.", "GeoNames", "mountain"),
        distanceRow("Distance to forest", l.distanceToForestKm, "Straight-line distance to the nearest mapped forest or woodland.", "GeoNames", "forest"),
        ...(l.distanceToIntlAirportKm != null || l.distanceToLocalAirportKm != null
          ? [
              distanceRow("Nearest international airport", l.distanceToIntlAirportKm ?? null, "Straight-line distance to the nearest international airport: a large airport, or one with scheduled flights named International.", "OurAirports", "intlAirport"),
              distanceRow("Nearest local airport", l.distanceToLocalAirportKm ?? null, "Straight-line distance to the nearest other airport with scheduled passenger flights (airfields without them aren't counted).", "OurAirports", "localAirport"),
            ]
          : [distanceRow("Nearest airport", l.distanceToAirportKm, "Straight-line distance to the nearest airport.", "GeoNames", "airport")]),
        distanceRow("Nearest train station", l.distanceToTrainStationKm, "Straight-line distance to the nearest railway station.", "GeoNames and Overture Maps", "train"),
        ]),
        // No "Nearest large city" (2026-12-05, owner: removed).
        distanceRow("Distance to capital city", l.distanceToCapitalKm, "Straight-line distance to the national capital.", "GeoNames", "capital"),
      ];
      return rows.filter((r): r is KpiRow => r != null);
    }
  }
}

/** The explanation shown in a section without enough figures to score
 *  (hasEnoughFigures; null when it has them) - shared by the results page
 *  and report. */
export function noSectionDataNote(section: SectionKey, data: CityExploreData): string | null {
  if (!data.sectionsWithoutData.includes(section)) return null;
  const where = section === "economy" || section === "safetyStability" ? data.country : data.cityName;
  return `Too few ${SECTION_LABELS[section].toLowerCase()} figures are available for ${where} to score this section (it needs at least half of them). A neutral 50 is used in the overall Piltri score, so it neither helps nor hurts it.`;
}

/** Whose figures a section's country rows are, when not the country's own
 *  (Safety and Economy in a French overseas department: France's). */
export function borrowedFiguresFrom(section: SectionKey, data: CityExploreData): string | null {
  return section === "economy" || section === "safetyStability" ? data.countryFiguresFrom ?? null : null;
}

/** Figures that belong side by side (2026-12-05, owner: "2 fields that are
 *  linked should be on the same line") - each side lists the names the
 *  figure goes by (a local figure's name depends on its source). */
const PAIRS: [string[], string[]][] = [
  // Safety
  [["Political stability score"], ["Rule of law score"]],
  [["Homicide rate"], ["Safety trend"]],
  [["Violent crime"], ["Theft from people"]],
  [["Burglaries"], ["Vehicle crime"]],
  // Economy
  [["GDP"], ["GDP world rank"]],
  [["GDP growth (5 yrs)"], ["Inflation"]],
  [["Economic growth"], ["Inflation"]],
  [["Average salary"], ["Unemployment rate"]],
  [["Cost of living index"], ["Purchasing power index"]],
  [["Corporate tax"], ["Top income tax rate"]],
  [["Tax revenue"], ["Currency"]],
  [["1st GDP sector"], ["2nd GDP sector"]],
  [["Unemployment"], ["Poverty rate", "On social assistance"]],
  [["Household income", "Median income", "Median pay", "Median standard of living"], ["Regional wealth"]],
  [["Businesses"], ["New businesses", "New business applications"]],
  // Environment
  [["Summer high"], ["Winter low"]],
  [["Avg annual temperature"], ["Avg annual humidity"]],
  [["Avg annual rainfall"], ["Avg annual snowfall"]],
  [["Avg annual sunshine"], ["Avg UV index"]],
  [["Longest day"], ["Shortest day"]],
  [["Air pollution (PM2.5)"], ["Elevation"]],
  [["Water stress"], ["Groundwater"]],
  [["Seismic activity"], ["Distance to volcano"]],
  [["Coastal flood exposure"], ["Sea level rise exposure"]],
  [["Climate type"], ["Climate by 2085"]],
  // Quality of life
  [["Food & drink"], ["Cultural venues"]],
  [["Parks"], ["Family activities"]],
  [["Broadband speed"], ["Mobile speed"]],
  [["Train station"], ["Metro"]],
  [["Tram / light rail"], ["Bus stop"]],
  [["Nursery / day care"], ["School"]],
  [["University"], ["Port / ferry"]],
  [["Hospital"], ["Care home (elderly)"]],
  [["Nearest hospital"], ["Nearest train station"]],
  [["International airport", "Nearest international airport"], ["Local airport", "Nearest local airport"]],
  [["Beach", "Distance to beach"], ["Lake beach", "Distance to lake beach"]],
  [["Mountain", "Distance to mountain"], ["Forest", "Distance to forest"]],
  [["Healthcare quality score"], ["Life expectancy"]],
  [["PISA maths score"], ["PISA reading score"]],
  [["PISA science score"], ["Internet access"]],
];

/** The rows two by two, for the cards: a linked pair (PAIRS) always on one
 *  line, in the order its first figure comes; the others two by two in
 *  their own order, a figure on its own waiting for the next one free. */
export function pairKpiRows(rows: KpiRow[]): KpiRow[][] {
  const partnerOf = (row: KpiRow): KpiRow | undefined => {
    for (const [a, b] of PAIRS) {
      const other = a.includes(row.label) ? b : b.includes(row.label) ? a : null;
      if (other) {
        const found = rows.find((r) => r !== row && other.includes(r.label));
        if (found) return found;
      }
    }
    return undefined;
  };
  const lines: KpiRow[][] = [];
  const placed = new Set<KpiRow>();
  let waiting: KpiRow[] | null = null;
  for (const row of rows) {
    if (placed.has(row)) continue;
    placed.add(row);
    const partner = partnerOf(row);
    if (partner && !placed.has(partner)) {
      placed.add(partner);
      lines.push([row, partner]);
    } else if (waiting) {
      waiting.push(row);
      waiting = null;
    } else {
      waiting = [row];
      lines.push(waiting);
    }
  }
  return lines;
}

/** Splits rows into the city's own values and its country's. */
export function splitKpiRowsByTier(rows: KpiRow[]): { countryRows: KpiRow[]; cityRows: KpiRow[] } {
  return {
    countryRows: rows.filter((r) => r.precision === "country"),
    cityRows: rows.filter((r) => r.precision !== "country"),
  };
}

/** The "is there one in the city?" rows, in order (insideRows). */
const INSIDE_ROWS: { kind: InsideKind; label: string; what: string; source: string }[] = [
  { kind: "train", label: "Train station", what: "a railway station", source: "GeoNames and Overture Maps" },
  { kind: "metro", label: "Metro", what: "a metro or subway station or line", source: "GeoNames and Overture Maps (stations; OpenStreetMap rail lines)" },
  { kind: "tram", label: "Tram / light rail", what: "tram or light rail track", source: "Overture Maps (OpenStreetMap rail lines)" },
  { kind: "bus", label: "Bus stop", what: "a bus stop or station", source: "OpenStreetMap (via Overture Maps) and GeoNames" },
  { kind: "port", label: "Port / ferry", what: "a sea or river port, or a ferry terminal,", source: "GeoNames" },
  { kind: "nursery", label: "Nursery / day care", what: "a nursery, day care or preschool", source: OVERTURE },
  { kind: "school", label: "School", what: "a school", source: "GeoNames and Overture Maps" },
  { kind: "university", label: "University", what: "a university", source: "GeoNames and Overture Maps" },
  { kind: "careHome", label: "Care home (elderly)", what: "a care home for older people (nursing, retirement or assisted living)", source: OVERTURE },
  { kind: "hospital", label: "Hospital", what: "a hospital or emergency department (clinics and surgeries aren't counted)", source: OVERTURE },
  { kind: "intlAirport", label: "International airport", what: "an international airport (a large one, or one with scheduled flights named International)", source: "OurAirports" },
  { kind: "localAirport", label: "Local airport", what: "another airport with scheduled passenger flights", source: "OurAirports" },
  { kind: "beach", label: "Beach", what: "a beach on the sea or ocean (not a river or estuary bank)", source: "GeoNames and OpenStreetMap beaches, Natural Earth coastline and rivers" },
  { kind: "lakeBeach", label: "Lake beach", what: "a beach on a lake or reservoir", source: "GeoNames and OpenStreetMap beaches, Natural Earth lakes and rivers" },
  { kind: "mountain", label: "Mountain", what: "a peak of 1,000 m or more that rises at least 500 m above the city", source: "GeoNames" },
  { kind: "forest", label: "Forest", what: "a mapped forest or woodland", source: "GeoNames" },
];

/** Transport, education and care presence within 5 km of the centre (10 km
 *  for ports), from Overture Maps / OpenStreetMap and GeoNames. Airports sit
 *  outside towns, so they get their distance only (Nearest airport). */
function presenceRows(data: CityExploreData): KpiRow[] {
  const l = data.liveability;
  // A Yes shows where it is on the map (a small flag); a No shows nothing
  // (2026-10-12, on request: no journey to one further away).
  const flag = (label: string, value: boolean | null, what: string, km: number, source: string, mapKind: MapKind): KpiRow | null => {
    if (value == null) return null;
    const row = categorical(
          label,
          value ? "Yes" : "No",
          "pinned",
          value ? "good" : "poor",
          [
            { tier: "good", text: `Yes - within ${km} km of the centre` },
            { tier: "poor", text: `No - none within ${km} km` },
          ],
          { definition: `Whether there is ${what} within ${km} km of the city centre.`, source }
        );
    return value ? onMap(row, mapKind, "pin") : row;
  };
  const rows: (KpiRow | null)[] = [
    flag("Train station", l.hasTrainStation, "a railway station", 5, "GeoNames and Overture Maps", "train"),
    flag("Metro", l.hasSubway, "a metro or subway line or station", 5, "Overture Maps (OpenStreetMap rail lines) and GeoNames", "metro"),
    flag("Tram / light rail", l.hasTramway, "tram or light rail track", 5, "Overture Maps (OpenStreetMap rail lines)", "tram"),
    flag("Bus stop", l.hasBusStation, "a bus stop or station", 5, "OpenStreetMap (via Overture Maps) and GeoNames", "bus"),
    flag("Port / ferry", l.hasPort, "a sea or river port, or a ferry terminal,", 10, "GeoNames", "port"),
    flag("Nursery / day care", l.hasNursery, "a nursery, day care or preschool", 5, OVERTURE, "nursery"),
    flag("School", l.hasSchool, "a school", 5, "GeoNames and Overture Maps", "school"),
    flag("University", l.hasUniversity, "a university", 5, "GeoNames and Overture Maps", "university"),
    flag("Care home (elderly)", l.hasCareHome, "a care home for older people (nursing, retirement or assisted living)", 5, OVERTURE, "careHome"),
  ];
  return rows.filter((r): r is KpiRow => r != null);
}

const GDP_SECTOR_RANK_LABELS = ["1st GDP sector", "2nd GDP sector", "3rd GDP sector"] as const;

/** Agriculture/Industry/Services ranked by share of GDP - only sectors
 *  World Bank has a value for. */
function gdpSectorRows(data: CityExploreData): KpiRow[] {
  return data.economy.gdpSectorRanking.slice(0, 3).map((entry, i) =>
    neutral(
      GDP_SECTOR_RANK_LABELS[i],
      entry.sector,
      "country",
      {
        definition: "The largest parts of the economy by share of GDP: services, industry (including construction and energy) and agriculture.",
        source: WB("NV.SRV / NV.IND / NV.AGR.TOTL.ZS"),
      },
      `(${entry.sharePct.toFixed(1)}%)`
    )
  );
}
