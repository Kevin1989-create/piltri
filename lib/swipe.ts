import { EMPTY_STATE, type FinderState } from "@/lib/advancedSearch/finder";
import { REGION_LABELS, REGION_ORDER } from "@/lib/regions";
import type { PhotoTuple } from "@/lib/placePhoto";
import type { SectionScores } from "@/lib/types";

/**
 * Swipe (2026-12-07, owner: in place of the quiz, "a tinder style swipe
 * left or right, or super like ... with picture and key info. Few
 * questions or filters at the beginning to tailor ... clean and
 * addictive"). Three taps to set the scene, then a deck of places: right
 * to like, left to pass, up to save. The deck learns as you go - every
 * like leans your taste towards what that place is good at, every pass a
 * little away - and the next cards are drawn from it.
 */

export interface SwipeOption {
  key: string;
  label: string;
  apply: (s: FinderState) => FinderState;
}

export interface SwipeQuestion {
  key: string;
  title: string;
  subtitle: string;
  /** How many may be picked (none = anything). */
  max: number;
  options: SwipeOption[];
}

const add = (field: "regions" | "sizes" | "climate" | "nearby" | "strong", value: string) => (s: FinderState): FinderState => ({
  ...s,
  [field]: [...new Set([...(s[field] as string[]), value])],
});

export const SWIPE_QUESTIONS: SwipeQuestion[] = [
  {
    key: "where",
    title: "Where in the world?",
    subtitle: "As many as you like - or none, for anywhere.",
    max: REGION_ORDER.length,
    options: REGION_ORDER.map((r) => ({ key: r, label: REGION_LABELS[r], apply: add("regions", r) })),
  },
  {
    key: "size",
    title: "How big a place?",
    subtitle: "One or a few - or none, for any size.",
    max: 4,
    options: [
      { key: "village", label: "A village", apply: add("sizes", "village") },
      { key: "town", label: "A town", apply: add("sizes", "town") },
      { key: "city", label: "A city", apply: (s) => add("sizes", "city")(add("sizes", "smallCity")(s)) },
      { key: "big", label: "A big city", apply: add("sizes", "big") },
    ],
  },
  {
    key: "love",
    title: "What can't you live without?",
    subtitle: "Up to two.",
    max: 2,
    options: [
      { key: "sunny", label: "Sunshine", apply: add("climate", "sunny") },
      { key: "beach", label: "The sea", apply: add("nearby", "beach") },
      { key: "mountains", label: "Mountains", apply: add("nearby", "mountains") },
      { key: "mildWinters", label: "Mild winters", apply: add("climate", "mildWinters") },
      { key: "safety", label: "Feeling safe", apply: add("strong", "safety") },
      { key: "life", label: "Lots to do", apply: add("strong", "life") },
      { key: "economy", label: "Good jobs", apply: add("strong", "economy") },
      { key: "cleanAir", label: "Clean air", apply: add("climate", "cleanAir") },
    ],
  },
];

/** Optional questions, offered after the three (2026-12-09, owner: "the
 *  option for user to add another question if they want to have it more
 *  filtered ... maybe we propose this option 2 times"). At most MAX_EXTRA. */
export const EXTRA_QUESTIONS: (SwipeQuestion & { teaser: string })[] = [
  {
    key: "weather",
    teaser: "Weather",
    title: "What weather suits you?",
    subtitle: "Up to two.",
    max: 2,
    options: [
      { key: "warm", label: "Warm all year", apply: add("climate", "warm") },
      { key: "eternalSpring", label: "Spring-like", apply: add("climate", "eternalSpring") },
      { key: "mildSummers", label: "Mild summers", apply: add("climate", "mildSummers") },
      { key: "dry", label: "Dry", apply: add("climate", "dry") },
      { key: "noSnow", label: "No snow", apply: add("climate", "noSnow") },
    ],
  },
  {
    key: "nearby",
    teaser: "Must-haves nearby",
    title: "What do you need close by?",
    subtitle: "Up to two.",
    max: 2,
    options: [
      { key: "intlAirport", label: "International airport", apply: add("nearby", "intlAirport") },
      { key: "train", label: "Train station", apply: add("nearby", "train") },
      { key: "university", label: "University", apply: add("nearby", "university") },
      { key: "hospital", label: "Hospital", apply: add("nearby", "hospital") },
      { key: "forest", label: "Forest", apply: add("nearby", "forest") },
      { key: "fastInternet", label: "Fast internet", apply: add("nearby", "fastInternet") },
    ],
  },
  {
    key: "language",
    teaser: "Language",
    title: "Which language around you?",
    subtitle: "Up to two - or none, for any.",
    max: 2,
    options: ["English", "Spanish", "French", "Portuguese", "German", "Italian"].map((l) => ({
      key: l,
      label: l,
      apply: (s: FinderState) => ({ ...s, languages: [...new Set([...s.languages, l])] }),
    })),
  },
];
export const MAX_EXTRA = 2;

/** The search for the answers given (question key -> option keys); the
 *  later ones dropped, one by one, while too few places are left. */
export function stateFor(answers: Record<string, string[]>, questions: SwipeQuestion[] = SWIPE_QUESTIONS, upTo = questions.length): FinderState {
  let s: FinderState = { ...EMPTY_STATE };
  for (const q of questions.slice(0, upTo)) {
    for (const key of answers[q.key] ?? []) {
      const option = q.options.find((o) => o.key === key);
      if (option) s = option.apply(s);
    }
  }
  return s;
}

export type Verdict = "like" | "pass" | "save";
const SECTIONS: (keyof SectionScores)[] = ["economy", "safetyStability", "climate", "liveability"];

/** Your taste: how much each section weighs, summing to 1. */
export type Taste = SectionScores;
export const EVEN_TASTE: Taste = { economy: 0.25, safetyStability: 0.25, climate: 0.25, liveability: 0.25 };

/** Your taste after a verdict on a place with these section scores: towards
 *  what it's better at than its own average (a like; a save twice as much),
 *  a little away (a pass). */
export function learn(taste: Taste, sections: SectionScores, verdict: Verdict): Taste {
  const step = verdict === "save" ? 0.5 : verdict === "like" ? 0.25 : -0.12;
  const mean = SECTIONS.reduce((sum, k) => sum + sections[k], 0) / SECTIONS.length;
  const next = { ...taste };
  for (const k of SECTIONS) next[k] = Math.max(0.04, taste[k] + (step * (sections[k] - mean)) / 100);
  const total = SECTIONS.reduce((sum, k) => sum + next[k], 0);
  for (const k of SECTIONS) next[k] /= total;
  return next;
}

/** A place's appeal for this taste, 0-100. */
export const appeal = (taste: Taste, sections: SectionScores) => SECTIONS.reduce((sum, k) => sum + taste[k] * sections[k], 0);

/** A place liked or saved, as kept in this browser. */
export interface Liked {
  id: string;
  cc: string;
  name: string;
  country: string;
  region: string | null;
  score: number;
  photo: PhotoTuple | null;
  verdict: "like" | "save";
  at: string;
}

const STORE = "piltri:swipe-v1";

export function readLikes(): Liked[] {
  try {
    const raw = window.localStorage.getItem(STORE);
    const all = raw ? (JSON.parse(raw) as Liked[]) : [];
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}

export function writeLikes(likes: Liked[]): void {
  try {
    window.localStorage.setItem(STORE, JSON.stringify(likes.slice(0, 200)));
  } catch {
    // Storage blocked or full: the likes last this visit only.
  }
}
