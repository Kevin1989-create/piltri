// The wealth signal, one set of rules for the checks and the world list.
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { DuckDBInstance } = require("@duckdb/node-api");

export const GROUPS = {
  money: { w: 2, cats: ["investment_management_company", "private_equity_firm", "wealth_management", "trusts", "tax_law", "estate_planning_law", "wills_trusts_and_probate", "real_estate_investment"] },
  jewels: { w: 1.5, cats: ["jewelry_store", "watch_store"] },
  art: { w: 1.5, cats: ["art_gallery", "antique_store", "auction_house", "fashion_boutique"] },
  boats: { w: 2.5, cats: ["marina", "yacht_club", "boat_dealer", "boat_charter", "boat_storage_facility"] },
  clubs: { w: 1.5, cats: ["golf_course", "golf_club", "country_club", "polo_club", "equestrian_facility", "horse_boarding", "horse_riding", "tennis_club"] },
  school: { w: 2, cats: ["private_school", "boarding_school"] },
  jets: { w: 3, cats: ["private_jet_charter", "heliport"] },
  looks: { w: 1.5, cats: ["medical_spa", "cosmetic_surgery", "cosmetic_dentistry", "concierge_medicine", "plastic_surgeon"] },
  treats: { w: 1, cats: ["wine_bar", "champagne_bar", "cigar_bar", "cigar_shop", "chocolatier", "delicatessen", "tailor"] },
  staff: { w: 2, cats: ["nanny_service", "security_service", "home_security", "butler_service", "concierge", "chauffeur", "limousine_service"] },
  design: { w: 1.5, cats: ["interior_design", "landscape_architect", "architect"] },
  dining: { w: 0.5, cats: ["french_restaurant", "steakhouse", "sushi_restaurant", "japanese_restaurant"] },
  lux: { w: 6, cats: [] },
};

// Where a luxury name counts: the kind of business that brand is.
const RETAIL = "regexp_matches(cat, 'cloth|fashion|boutique|shoe|jewel|watch|accessor|leather|cosmetic|fragrance|shopping|store|department')";
const CARS = "regexp_matches(cat, 'car_dealer|automotive_dealer|auto_dealer|car_')";
const PROPERTY = "regexp_matches(cat, 'real_estate')";
const MONEY = "regexp_matches(cat, 'bank|financ|invest|wealth|private_equity|broker')";
const STAY = "regexp_matches(cat, 'hotel|resort|spa')";
const FOOD = "regexp_matches(cat, 'restaurant|bar|club|lounge|cafe|food')";
const BOATS = "regexp_matches(cat, 'boat|yacht|marina|charter')";
const nameHas = (list) => `regexp_matches(lower(coalesce(name,'') || ' ' || coalesce(brand,'')), '(^|[^a-z])(${list.join("|").replace(/'/g, "''")})([^a-z]|$)')`;
const brandHas = (list) => `regexp_matches(lower(coalesce(brand,'')), '(^|[^a-z])(${list.join("|").replace(/'/g, "''")})([^a-z]|$)')`;

const FASHION = ["herm[eè]s","chanel","louis vuitton","dior","gucci","prada","cartier","van cleef","bulgari","bvlgari","rolex","patek philippe","audemars piguet","vacheron","tiffany","graff","chopard","harry winston","loro piana","brunello cucinelli","bottega veneta","saint laurent","balenciaga","celine","moncler","berluti","zegna","valentino","fendi","givenchy","breguet","richard mille","hublot","piaget","boucheron","chaumet","de beers","buccellati","dolce ?& ?gabbana","versace","burberry","max mara","tom ford","manolo blahnik","jimmy choo","christian louboutin"];
const CARMAKERS = ["ferrari","lamborghini","rolls-?royce","bentley","aston martin","mclaren","bugatti","maserati","porsche","pagani","koenigsegg"];
const AGENTS = ["sotheby'?s","knight frank","savills","christie'?s international","engel ?& ?v[oö]lkers","barnes international","douglas elliman","strutt ?& ?parker","chestertons","john taylor"];
const BANKS = ["coutts","julius b[aä]er","pictet","lombard odier","rothschild","c\\. hoare","edmond de rothschild","ubs wealth","j\\.?p\\.? ?morgan private","goldman sachs private","banque havilland","weatherbys","arbuthnot","kleinwort hambros","brown shipley"];
const HOTELS = ["four seasons","aman","ritz-?carlton","the ritz","mandarin oriental","rosewood","peninsula","belmond","six senses","st\\.? regis","bulgari hotels?","cheval blanc","le bristol","claridge'?s","the savoy","the dorchester","raffles","oetker","one&only","waldorf astoria"];
const DINING = ["nobu","cipriani","zuma","hakkasan","sexy fish","novikov","coya","gordon ramsay","alain ducasse","robuchon","le bernardin","annabel'?s","loulou","sketch","bagatelle","nammos","cecconi","soho house","mark'?s club","harry'?s bar","nikki beach","club 55","casa tua","carbone","caviar kaspia","petrossian","la petite maison","sushisamba","roka","amazonico","gymkhana"];
const YACHTS = ["burgess","fraser yachts","edmiston","camper ?& ?nicholsons","northrop ?& ?johnson","yachting partners","ocean independence","sunseeker","riva","azimut","benetti","princess yachts"];

export const LUX_SQL = `NOT regexp_matches(lower(coalesce(name,'') || ' ' || cat), 'outlet') AND (
  (${RETAIL} AND ${nameHas(FASHION)}) OR (${CARS} AND ${nameHas(CARMAKERS)}) OR (${PROPERTY} AND ${nameHas(AGENTS)}) OR
  (${MONEY} AND ${nameHas(BANKS)}) OR (${STAY} AND ${brandHas(HOTELS)}) OR (${FOOD} AND ${nameHas(DINING)}) OR (${BOATS} AND ${nameHas(YACHTS)})
)`;

const groupOf = {};
for (const [g, { cats }] of Object.entries(GROUPS)) for (const c of cats) groupOf[c] = g;

/** Per cell: weighted signal, signal count per group; total places. */
export async function loadCells(dir) {
  const con = await (await DuckDBInstance.create(":memory:")).connect();
  const rows = (
    await con.runAndReadAll(`
    SELECT CAST(floor(lng*100) AS INTEGER) cx, CAST(floor(lat*100) AS INTEGER) cy, CASE WHEN ${LUX_SQL} THEN 'LUX' ELSE cat END k, count(*)::INTEGER n
    FROM read_parquet('${dir}/signals.parquet') GROUP BY 1,2,3`)
  ).getRowObjects();
  const cells = new Map();
  for (const r of rows) {
    const g = r.k === "LUX" ? "lux" : groupOf[r.k];
    if (!g) continue;
    const key = `${r.cx},${r.cy}`;
    if (!cells.has(key)) cells.set(key, {});
    cells.get(key)[g] = (cells.get(key)[g] ?? 0) + r.n;
  }
  const totals = new Map();
  for (const r of (await con.runAndReadAll(`SELECT cx, cy, n FROM read_parquet('${dir}/signals-cells.parquet')`)).getRowObjects()) totals.set(`${r.cx},${r.cy}`, r.n);
  return { cells, totals };
}

export const OPTS = { floor: 150, R: 2, k: 0.85, minGroups: 3, power: Number(process.env.POWER ?? 0.7) };

function block({ cells, totals }, cx, cy, r, power = 1) {
  const by = {};
  let total = 0;
  for (let dx = -r; dx <= r; dx++)
    for (let dy = -r; dy <= r; dy++) {
      const key = `${cx + dx},${cy + dy}`;
      total += totals.get(key) ?? 0;
      for (const [g, n] of Object.entries(cells.get(key) ?? {})) by[g] = (by[g] ?? 0) + n;
    }
  // Luxury brand shops capped per block (a mall or an outlet village is a
  // row of them); no one kind worth more than all the others together (a
  // gem-trade town is all jewellers).
  if (by.lux) by.lux = Math.min(by.lux, Number(process.env.LUX_CAP ?? 6) * (2 * r + 1));
  const terms = Object.entries(by).map(([g, n]) => GROUPS[g].w * Math.pow(n, power));
  const all = terms.reduce((a, b) => a + b, 0);
  const weighted = process.env.NO_DOMINANCE === "0" ? all : terms.reduce((s, t) => s + Math.min(t, all - t), 0);
  const groups = Object.keys(by).length;
  return { weighted, groups, total };
}

/** The wealth signal at a point, with the weighted mass and signal types. */
export function wealthAt(data, lat, lng, o = OPTS) {
  const cx = Math.floor(lng * 100), cy = Math.floor(lat * 100);
  const near = block(data, cx, cy, 1, o.power);
  const wide = block(data, cx, cy, o.R, o.power);
  const shareOf = (b) => (b.weighted / Math.pow(Math.max(b.total, o.floor), o.power)) * Math.min(1, b.groups / o.minGroups);
  return { v: Math.max(shareOf(near), o.k * shareOf(wide)), mass: near.weighted, groups: near.groups };
}

export function auc(scored) {
  const rich = scored.filter((x) => x.rich), poor = scored.filter((x) => !x.rich);
  let wins = 0;
  for (const a of rich) for (const b of poor) wins += a.v > b.v ? 1 : a.v === b.v ? 0.5 : 0;
  return wins / (rich.length * poor.length);
}
