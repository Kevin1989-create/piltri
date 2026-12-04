"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { DATA_BASE, manifest } from "@/lib/dataset/files";
import type { DailyPick } from "@/lib/dataset/schema";
import { cityUrl } from "@/lib/urls";
import { computePiltriScore } from "@/lib/aggregation/scoring";
import { useScoreWeights, weightPercentagesToScores } from "@/lib/scoreWeights";

/** "Today, let's try" - hidden gems (2026-11-22, owner: "cities 75 and +,
 *  which also are a bit special", with their proper borders on the map).
 *  The pool is the dataset's picks.json (pipeline/output.ts: towns of
 *  15,000-200,000 scoring 75+, with a photo, their own border, among the
 *  fifth best covered, not a capital, district or suburb); until a dataset
 *  has one, the same rule applied to the 2026-11-16 dataset (FALLBACK).
 *  Five a day from five countries, the next five at the visitor's
 *  midnight, in a fixed shuffle so everyone sees the same ones. */
const FALLBACK: DailyPick[] = [
  ["Klagenfurt am Wörthersee","klagenfurt-am-wörthersee-at","AT",[61,90,76,80]], ["Wiener Neustadt","wiener-neustadt-at","AT",[61,90,73,81]],
  ["Gympie","gympie-au","AU",[64,90,83,86]], ["Grafton","grafton-au","AU",[64,90,91,78]],
  ["Cairns","cairns-au","AU",[64,90,76,91]], ["Mandurah","mandurah-au","AU",[64,90,85,80]],
  ["Launceston","launceston-au","AU",[64,90,82,84]], ["Taree","taree-au","AU",[64,90,91,74]],
  ["Koksijde","koksijde-be","BE",[64,86,68,89]], ["Brugge","brugge-be","BE",[64,86,59,91]],
  ["Nanaimo","nanaimo-ca","CA",[63,89,77,83]], ["Campbell River","campbell-river-ca","CA",[63,89,70,88]],
  ["Niagara Falls","niagara-falls-ca","CA",[63,89,65,92]], ["Squamish","squamish-ca","CA",[63,89,62,93]],
  ["Courtenay","courtenay-ca","CA",[63,89,73,80]], ["Sooke","sooke-ca","CA",[63,89,76,77]],
  ["Nyon","nyon-ch","CH",[66,93,82,80]], ["Winterthur","winterthur-ch","CH",[66,93,77,83]],
  ["Chur","chur-ch","CH",[66,93,78,81]], ["Montreux","montreux-ch","CH",[66,93,78,79]],
  ["Lugano","lugano-ch","CH",[66,93,74,82]], ["Luzern","luzern-ch","CH",[66,93,76,79]],
  ["Paphos","paphos-cy","CY",[66,85,72,74]], ["Kyrenia","kyrenia-cy","CY",[66,85,71,73]],
  ["Mórfou","mórfou-cy","CY",[66,85,71,72]], ["Tábor","tábor-cz","CZ",[61,90,65,86]],
  ["Strakonice","strakonice-cz","CZ",[61,90,68,82]], ["Jindřichův Hradec","jindřichův-hradec-cz","CZ",[61,90,64,85]],
  ["Pilsen","pilsen-cz","CZ",[61,90,67,81]], ["Benešov","benešov-cz","CZ",[61,90,63,86]],
  ["Karlovy Vary","karlovy-vary-cz","CZ",[61,90,62,86]], ["Füssen","füssen-de","DE",[64,88,68,88]],
  ["Garmisch-Partenkirchen","garmisch-partenkirchen-de","DE",[64,88,69,86]], ["Baden-Baden","baden-baden-de","DE",[64,88,76,77]],
  ["Burghausen","burghausen-de","DE",[64,88,74,78]], ["Neustadt in Holstein","neustadt-in-holstein-de","DE",[64,88,66,84]],
  ["Cuxhaven","cuxhaven-de","DE",[64,88,71,78]], ["Frederikshavn","frederikshavn-dk","DK",[67,92,71,87]],
  ["Hjørring","hjørring-dk","DK",[67,92,70,87]], ["Esbjerg","esbjerg-dk","DK",[67,92,71,84]],
  ["Roskilde","roskilde-dk","DK",[67,92,69,87]], ["Herning","herning-dk","DK",[67,92,69,85]],
  ["Viborg","viborg-dk","DK",[67,92,70,84]], ["Ayamonte","ayamonte-es","ES",[60,85,80,83]],
  ["La Orotava","la-orotava-es","ES",[60,85,78,83]], ["Arona","arona-es","ES",[60,85,76,84]],
  ["Ferrol","ferrol-es","ES",[60,85,81,77]], ["Vilagarcía de Arousa","vilagarcía-de-arousa-es","ES",[60,85,75,83]],
  ["Figueres","figueres-es","ES",[60,85,75,80]], ["Antibes","antibes-fr","FR",[59,84,81,87]],
  ["La Teste-de-Buch","la-teste-de-buch-fr","FR",[59,84,81,86]], ["Ajaccio","ajaccio-fr","FR",[59,84,85,80]],
  ["Fréjus","fréjus-fr","FR",[59,84,81,85]], ["Agde","agde-fr","FR",[59,84,78,88]],
  ["Sète","sète-fr","FR",[59,84,80,85]], ["Chester","chester-gb","GB",[60,87,72,91]],
  ["Colwyn Bay","colwyn-bay-gb","GB",[60,87,77,85]], ["Newquay","newquay-gb","GB",[60,87,75,87]],
  ["Blackpool","blackpool-gb","GB",[60,87,75,86]], ["Weston-super-Mare","weston-super-mare-gb","GB",[60,87,75,86]],
  ["Bangor","bangor-wales-gb","GB",[60,87,77,83]], ["Dubrovnik","dubrovnik-hr","HR",[63,86,83,83]],
  ["Pula","pula-hr","HR",[63,86,77,83]], ["Zadar","zadar-hr","HR",[63,86,81,76]],
  ["Bjelovar","bjelovar-hr","HR",[63,86,72,76]], ["Galway","galway-ie","IE",[83,90,71,87]],
  ["Kilkenny","kilkenny-ie","IE",[83,90,71,83]], ["Limerick","limerick-ie","IE",[83,90,73,80]],
  ["Sligo","sligo-ie","IE",[83,90,69,82]], ["Ennis","ennis-ie","IE",[83,90,72,78]],
  ["Drogheda","drogheda-ie","IE",[83,90,71,78]], ["Verbania","verbania-it","IT",[62,85,78,87]],
  ["Albenga","albenga-it","IT",[62,85,76,81]], ["Mantua","mantua-it","IT",[62,85,75,79]],
  ["Alghero","alghero-it","IT",[62,85,71,82]], ["Acqui Terme","acqui-terme-it","IT",[62,85,72,81]],
  ["Ōarai","ōarai-jp","JP",[58,93,68,90]], ["Fujikawaguchiko","fujikawaguchiko-jp","JP",[58,93,67,90]],
  ["Noboribetsu","noboribetsu-jp","JP",[58,93,66,90]], ["Kariya","kariya-hyōgo-jp","JP",[58,93,72,82]],
  ["Marugame","marugame-jp","JP",[58,93,75,77]], ["Ishinomaki","ishinomaki-jp","JP",[58,93,76,76]],
  ["Yangp'yŏng","yangp'yŏng-kr","KR",[64,90,64,83]], ["Esch-sur-Alzette","esch-sur-alzette-lu","LU",[72,92,63,72]],
  ["Middelburg","middelburg-nl","NL",[68,90,73,85]], ["Sneek","sneek-nl","NL",[68,90,71,84]],
  ["Hilversum","hilversum-nl","NL",[68,90,71,85]], ["Breda","breda-nl","NL",[68,90,69,84]],
  ["Leiden","leiden-nl","NL",[68,90,71,83]], ["Hoogezand","hoogezand-nl","NL",[68,90,71,83]],
  ["Skien","skien-no","NO",[71,94,75,78]], ["Stavanger","stavanger-no","NO",[71,94,73,79]],
  ["Tønsberg","tønsberg-no","NO",[71,94,72,80]], ["Sandefjord","sandefjord-no","NO",[71,94,74,78]],
  ["Bodø","bodø-no","NO",[71,94,70,81]], ["Ålesund","ålesund-no","NO",[71,94,71,80]],
  ["Masterton","masterton-nz","NZ",[57,92,84,80]], ["Napier","napier-nz","NZ",[57,92,86,78]],
  ["Dunedin","dunedin-nz","NZ",[57,92,81,83]], ["Nelson","nelson-nz","NZ",[57,92,84,78]],
  ["Taupo","taupo-nz","NZ",[57,92,80,82]], ["Rotorua","rotorua-nz","NZ",[57,92,80,82]],
  ["Santarém","santarém-pt","PT",[61,88,82,79]], ["Aveiro","aveiro-pt","PT",[61,88,77,83]],
  ["Figueira da Foz","figueira-da-foz-pt","PT",[61,88,75,85]], ["Coimbra","coimbra-pt","PT",[61,88,76,79]],
  ["Guimarães","guimarães-pt","PT",[61,88,73,82]], ["Lagos","lagos-pt","PT",[61,88,68,86]],
  ["Lund","lund-se","SE",[59,91,67,80]], ["Maribor","maribor-si","SI",[63,88,72,78]],
  ["Celje","celje-si","SI",[63,88,68,78]], ["Santa Cruz","santa-cruz-us","US",[71,78,85,89]],
  ["Sevierville","sevierville-us","US",[71,78,82,89]], ["Key West","key-west-us","US",[71,78,79,89]],
  ["San Rafael","san-rafael-us","US",[71,78,83,84]], ["Knoxville","knoxville-us","US",[71,78,79,88]],
  ["Bellingham","bellingham-us","US",[71,78,79,87]],
];
const PER_DAY = 5;
/** Never a place scoring under this - with the visitor's own score weights
 *  (2026-11-28, owner: "it has to be 70 at least"). */
const MIN_SCORE = 70;

/** A fixed shuffle (mulberry32, constant seed): the same order for everyone. */
function shuffled<T>(items: T[]): T[] {
  let seed = 20261121;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Today's five: from the day's place in the shuffled pool, the next ones
 *  from countries not yet in the five. */
function todaysPicks(pool: DailyPick[], now: Date): DailyPick[] {
  if (!pool.length) return [];
  const order = shuffled(pool);
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000);
  const out: DailyPick[] = [];
  const countries = new Set<string>();
  for (let k = 0; k < order.length && out.length < PER_DAY; k++) {
    const pick = order[(day * PER_DAY + k) % order.length];
    if (countries.has(pick[2])) continue;
    countries.add(pick[2]);
    out.push(pick);
  }
  // Always five (2026-12-04, owner): from countries already in, if need be.
  for (let k = 0; k < order.length && out.length < PER_DAY; k++) {
    const pick = order[(day * PER_DAY + k) % order.length];
    if (!out.includes(pick)) out.push(pick);
  }
  return out;
}

export function DailyPicks({ chipClassName, lastClassName }: { chipClassName: string; lastClassName?: string }) {
  // Picked in the browser, after the first paint: the page is built once on
  // the server, and the day is the visitor's.
  const [picks, setPicks] = useState<DailyPick[] | null>(null);
  const { weights, loaded } = useScoreWeights();
  useEffect(() => {
    if (!loaded) return;
    let cancelled = false;
    const scoreWeights = weightPercentagesToScores(weights);
    const good = (pick: DailyPick) => {
      const s = pick[3];
      return !s || computePiltriScore({ economy: s[0], safetyStability: s[1], climate: s[2], liveability: s[3] }, scoreWeights) >= MIN_SCORE;
    };
    // Your weights leaving fewer than five at 70+: the best of the rest fill in.
    const scoreOf = (pick: DailyPick) => {
      const s = pick[3];
      return s ? computePiltriScore({ economy: s[0], safetyStability: s[1], climate: s[2], liveability: s[3] }, scoreWeights) : 0;
    };
    const choose = (pool: DailyPick[]) => {
      if (cancelled) return;
      const goodOnes = pool.filter(good);
      const enough = goodOnes.length >= PER_DAY ? goodOnes : [...pool].sort((a, b) => scoreOf(b) - scoreOf(a)).slice(0, Math.max(PER_DAY * 4, goodOnes.length));
      setPicks(todaysPicks(enough, new Date()));
    };
    if (manifest.picks)
      fetch(`${DATA_BASE}/picks.json`)
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((pool: DailyPick[]) => choose(pool.length >= PER_DAY ? pool : FALLBACK))
        .catch(() => choose(FALLBACK));
    else choose(FALLBACK);
    return () => {
      cancelled = true;
    };
  }, [weights, loaded]);
  const extra = (k: number) => (k === PER_DAY - 1 && lastClassName ? ` ${lastClassName}` : "");
  return (
    <>
      {picks
        ? picks.map(([name, id], k) => (
            <Link key={id} href={cityUrl(id)} className={chipClassName + extra(k)}>
              {name}
            </Link>
          ))
        : // Same size while the day's picks load, so nothing below moves.
          Array.from({ length: PER_DAY }, (_, k) => (
            <span key={k} aria-hidden className={`${chipClassName} invisible w-16${extra(k)}`}>
              &nbsp;
            </span>
          ))}
    </>
  );
}
