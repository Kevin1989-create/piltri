import { readFileSync } from "fs";
import path from "path";
import { cached, downloadOnce, log } from "./util";

/**
 * Country tax rates (2026-11-21, owner): the combined statutory corporate
 * income tax rate (central plus sub-central government; OECD Corporate Tax
 * Statistics, ~160 jurisdictions) and the top statutory personal income
 * tax rate (OECD Taxing Wages, OECD members only). OECD data: commercial
 * use allowed with attribution. Each country's latest year.
 */

const CIT = "https://sdmx.oecd.org/public/rest/data/OECD.CTP.TPS,DSD_TAX_CIT@DF_CIT,/all?startPeriod=2020&format=csv";
const PIT = "https://sdmx.oecd.org/public/rest/data/OECD.CTP.TPS,DSD_TAX_PIT@DF_PIT_TOP_EARN_THRESH,/all?startPeriod=2020&format=csv";

export const CORPORATE_TAX_SOURCE = "OECD Corporate Tax Statistics - combined statutory corporate income tax rate (central and sub-central government)";
export const PERSONAL_TAX_SOURCE = "OECD Taxing Wages - top statutory personal income tax rate (central and sub-central government), OECD members";

export interface TaxRate { pct: number; year: number }

/** iso3 -> latest value of the rows passing `keep`. */
async function latestBy(url: string, file: string, keep: (row: Record<string, string>) => boolean): Promise<Record<string, TaxRate>> {
  const lines = readFileSync(await downloadOnce(url, file), "utf8").split(/\r?\n/).filter(Boolean);
  const head = lines[0].split(",");
  const out: Record<string, TaxRate> = {};
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    const row = Object.fromEntries(head.map((h, i) => [h, cells[i] ?? ""]));
    if (!keep(row)) continue;
    const pct = Number(row.OBS_VALUE);
    const year = Number(row.TIME_PERIOD);
    if (row.OBS_VALUE === "" || !Number.isFinite(pct) || !year) continue;
    if (!out[row.REF_AREA] || out[row.REF_AREA].year < year) out[row.REF_AREA] = { pct: Math.round(pct * 10) / 10, year };
  }
  return out;
}

export async function loadTaxRates(): Promise<{ corporate: Record<string, TaxRate>; personal: Record<string, TaxRate> }> {
  return cached("tax-rates-v1", async () => {
    try {
      const corporate = await latestBy(CIT, "oecd-corporate-tax.csv", (r) => r.MEASURE === "CIT_C" && r.TARGETING === "ST");
      const personal = await latestBy(PIT, "oecd-top-personal-tax.csv", (r) => r.MEASURE === "TS_PIT");
      log("tax", `corporate tax rate for ${Object.keys(corporate).length} countries, top personal rate for ${Object.keys(personal).length}`);
      return { corporate, personal };
    } catch (err) {
      // The OECD's API can refuse a cloud runner (2026-11-21: the refresh
      // stopped here). The rates change once a year: the last ones fetched
      // (pipeline/static/oecd-tax-rates.json, 2026-11-21) rather than no
      // dataset at all.
      const message = `OECD tax rates unavailable (${String(err).slice(0, 200)}) - using the saved 2026-11-21 copy`;
      log("tax", `WARNING: ${message}`);
      if (process.env.GITHUB_ACTIONS) console.log(`::warning title=Tax rates::${message.replace(/\s+/g, " ")}`);
      return JSON.parse(readFileSync(path.join(__dirname, "static", "oecd-tax-rates.json"), "utf8")) as { corporate: Record<string, TaxRate>; personal: Record<string, TaxRate> };
    }
  });
}

/**
 * The top income tax rate where the OECD has none (2026-12-05, owner): the
 * "Highest" individual income column of Wikipedia's List of countries by
 * tax rates (CC BY-SA 4.0 - commercial use with attribution). The rates
 * written in the cell itself, not inside brackets (a breakdown or a note),
 * less those for non-residents, expatriates or social security; the
 * highest of them. A cell with none ("N/a") is left out. Keyed by the
 * country's name, simplified (wikiName).
 */
const WIKI_TAX = "https://en.wikipedia.org/api/rest_v1/page/html/List_of_countries_by_tax_rates";
export const WIKI_TAX_SOURCE = "Wikipedia, List of countries by tax rates (CC BY-SA 4.0)";

/** A name as a key: no accents, case, "the", spaces or punctuation. */
export const wikiName = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z]/g, "");

const cellText = (html: string) =>
  html
    .replace(/<sup[\s\S]*?<\/sup>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<br\s*\/?>/g, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** The headline rates in a cell: outside brackets, each with the note in
 *  brackets right after it, if any. */
export function headlineRates(cell: string): number[] {
  const out: number[] = [];
  let depth = 0;
  for (let i = 0; i < cell.length; i++) {
    const c = cell[i];
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0 && /\d/.test(c) && (i === 0 || !/[\d.]/.test(cell[i - 1]))) {
      const m = cell.slice(i).match(/^(\d+(?:\.\d+)?)\s*%\s*(\(([^()]*))?/);
      if (!m) continue;
      i += m[1].length - 1;
      const note = (m[3] ?? "").toLowerCase();
      // A note on what the rate is ("non-residents") rules it out; one on
      // what comes on top ("+ 24% for social security") doesn't.
      if (!note.trim().startsWith("+") && /non-?resident|expatriate|social security/.test(note)) continue;
      out.push(Number(m[1]));
    }
  }
  return out;
}

export async function loadWikiTopTax(): Promise<Record<string, number>> {
  return cached("wiki-top-tax-v3", async () => {
    const html = readFileSync(await downloadOnce(WIKI_TAX, "wikipedia-tax-rates.html"), "utf8");
    const table = html.match(/<table[^>]*wikitable[\s\S]*?<\/table>/)?.[0] ?? "";
    const out: Record<string, number> = {};
    let skipped = 0;
    for (const row of table.split(/<tr[\s>]/).slice(1)) {
      // The row's cells, a cell spanning columns repeated.
      const cells: string[] = [];
      for (const m of row.matchAll(/<t[dh]([^>]*)>([\s\S]*?)(?=<t[dh][\s>]|<\/tr>|$)/g)) {
        const span = Number(m[1].match(/colspan="?(\d+)/)?.[1] ?? 1);
        for (let i = 0; i < span; i++) cells.push(m[2]);
      }
      if (cells.length < 9) continue;
      const name = cellText(cells[0]);
      const rates = headlineRates(cellText(cells[3]).replace(/\{\{[\s\S]*?\}\}/g, ""));
      const top = rates.length ? Math.max(...rates) : null;
      if (!name || top == null || top > 75) {
        if (name) skipped++;
        continue;
      }
      out[wikiName(name)] = top;
    }
    log("tax", `Wikipedia top income tax rate for ${Object.keys(out).length} jurisdictions (${skipped} rows without a rate)`);
    return out;
  });
}
