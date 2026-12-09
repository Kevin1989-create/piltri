"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavBar } from "@/components/ui/NavBar";
import { Flag } from "@/components/ui/Flag";
import { getPlaceTable, type PlaceTable } from "@/lib/advancedSearch/engine";
import { columnsFor, runFinder } from "@/lib/advancedSearch/finder";
import { normaliseWeights } from "@/lib/aggregation/scoring";
import { cn } from "@/lib/cn";
import { getCityExploreData, getCityGallery, getCountries } from "@/lib/dataset/cities";
import { placePhoto, type PlacePhoto } from "@/lib/placePhoto";
import { isPlaceSaved, togglePlace } from "@/lib/savedPlaces";
import { useScoreWeights, weightPercentagesToScores } from "@/lib/scoreWeights";
import {
  appeal,
  EVEN_TASTE,
  EXTRA_QUESTIONS,
  learn,
  MAX_EXTRA,
  readLikes,
  stateFor,
  SWIPE_QUESTIONS,
  writeLikes,
  type Liked,
  type SwipeQuestion,
  type Taste,
  type Verdict,
} from "@/lib/swipe";
import { formatTemperature, useUnitPreferences, type UnitPreferences } from "@/lib/unitPreferences";
import { cityUrl } from "@/lib/urls";
import type { CityExploreData, CriterionValue, SectionKey } from "@/lib/types";
import { track } from "@/lib/analytics";

type Column = (i: number) => CriterionValue;

/** A card ready to show: its row in the place table, its data and photos
 *  (the place's own first). */
interface Card {
  i: number;
  data: CityExploreData;
  photos: PlacePhoto[];
}

/** A verdict given, so it can be undone. */
interface Past {
  card: Card;
  verdict: Verdict;
  taste: Taste;
  likes: Liked[];
}

/** How far (px) a card must be dragged to count - or flicked faster than
 *  FLICK px/ms past FLICK_MIN px. */
const THROW_PX = 110;
const FLICK = 0.55;
const FLICK_MIN = 36;
const FLY_MS = 340;
/** Cards kept loaded ahead of the one on top. */
const AHEAD = 3;
/** Places drawn on - the best for the answers, one per neighbourhood. */
const POOL = 500;
/** The cards under the top one: how far down and how much smaller. */
const STACK_Y = 12;
const STACK_SCALE = 0.05;
const EASE_FLY = "cubic-bezier(.3,.5,.4,1)";
const EASE_SPRING = "cubic-bezier(.2,1.35,.35,1)";

const TASTE_LABELS: { key: SectionKey; label: string }[] = [
  { key: "safetyStability", label: "Safety" },
  { key: "economy", label: "Economy" },
  { key: "climate", label: "Environment" },
  { key: "liveability", label: "Life" },
];

function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

/** Three key figures for the card. */
function keyFacts(d: CityExploreData, prefs: UnitPreferences): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const pop = d.demographics.cityPopulation;
  if (pop) out.push({ label: "People", value: compact(pop) });
  const hi = d.climate.hottestMonthHighC;
  const lo = d.climate.coldestMonthLowC;
  if (hi != null && lo != null) out.push({ label: "Summer · winter", value: `${formatTemperature(hi, prefs)} · ${formatTemperature(lo, prefs)}` });
  const sun = d.climate.avgAnnualSunshineHrs;
  if (sun) out.push({ label: "Sunshine", value: `${Math.round(sun).toLocaleString("en-GB")} h` });
  else if (d.liveability.distanceToBeachKm != null) out.push({ label: "Beach", value: `${Math.round(d.liveability.distanceToBeachKm)} km` });
  return out.slice(0, 3);
}

export default function SwipePage() {
  const { weights } = useScoreWeights();
  const { prefs } = useUnitPreferences();
  const userWeights = useMemo(() => normaliseWeights(weightPercentagesToScores(weights)), [weights]);

  // Set the scene (three questions, and up to two more if wanted), then the deck.
  const [stage, setStage] = useState<"questions" | "deck">("questions");
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [extras, setExtras] = useState<string[]>([]);
  const questions: SwipeQuestion[] = useMemo(
    () => [...SWIPE_QUESTIONS, ...extras.map((k) => EXTRA_QUESTIONS.find((q) => q.key === k)!).filter(Boolean)],
    [extras]
  );

  const [table, setTable] = useState<PlaceTable | null>(null);
  const languagesOf = useRef<Record<string, string[]>>({});
  const columns = useRef<Record<string, Column>>({});
  const [failed, setFailed] = useState(false);

  const pool = useRef<number[]>([]);
  const seen = useRef<Set<number>>(new Set());
  const [taste, setTaste] = useState<Taste>(EVEN_TASTE);
  const tasteRef = useRef(taste);
  tasteRef.current = taste;
  const [cards, setCards] = useState<Card[]>([]);
  const [exhausted, setExhausted] = useState(false);
  const [history, setHistory] = useState<Past[]>([]);
  const [likes, setLikes] = useState<Liked[]>([]);
  const [showMatches, setShowMatches] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const loading = useRef(false);
  const deckRef = useRef<HTMLDivElement>(null);

  useEffect(() => setLikes(readLikes()), []);
  useEffect(() => {
    let cancelled = false;
    Promise.all([getPlaceTable(), getCountries()])
      .then(([t, countries]) => {
        if (cancelled) return;
        languagesOf.current = Object.fromEntries(Object.entries(countries).map(([cc, c]) => [cc, c.demographics?.countryOfficialLanguages ?? []]));
        setTable(t);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  // The places for the answers - dropping the last answers while fewer than
  // 30 are left.
  const buildPool = useCallback(async () => {
    if (!table) return;
    const col = (key: string): Column => columns.current[key] ?? (() => null);
    for (let upTo = questions.length; upTo >= 0; upTo--) {
      const state = stateFor(answers, questions, upTo);
      const missing = columnsFor(state).filter((key) => !columns.current[key]);
      for (const [key, values] of await Promise.all(missing.map(async (key) => [key, await table.values(key)] as const))) columns.current[key] = values;
      const result = runFinder(table, col, languagesOf.current, userWeights, state);
      if (result.heads.length >= 30 || upTo === 0) {
        pool.current = result.heads.slice(0, POOL);
        break;
      }
    }
  }, [table, answers, questions, userWeights]);

  /** The next place for this taste: the most appealing not seen yet, give
   *  or take a little chance, and not a third in a row from one country. */
  const pickNext = useCallback(
    (recent: number[]): number | null => {
      if (!table) return null;
      const lastCountries = recent.slice(-2).map((i) => table.cc[i]);
      let best: number | null = null;
      let bestScore = -Infinity;
      for (const i of pool.current) {
        if (seen.current.has(i)) continue;
        let score = appeal(tasteRef.current, table.sections(i)) + Math.random() * 8;
        if (lastCountries.length === 2 && lastCountries.every((c) => c === table.cc[i])) score -= 15;
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
      return best;
    },
    [table]
  );

  // Keeps AHEAD cards loaded beneath the top one - with photos where they
  // can be found among the next few, decoded before they're shown.
  const topUp = useCallback(
    async (current: Card[]) => {
      if (!table || loading.current) return;
      loading.current = true;
      try {
        const next = [...current];
        while (next.length < AHEAD + 1) {
          let placed = false;
          let fallback: Card | null = null;
          for (let tries = 0; tries < 5 && !placed; tries++) {
            const i = pickNext(next.map((c) => c.i));
            if (i == null) break;
            seen.current.add(i);
            const data = await getCityExploreData(table.cc[i], table.id(i)).catch(() => null);
            if (!data) continue;
            const main = placePhoto(data.photo ?? null);
            if (main) {
              const gallery = await getCityGallery(table.cc[i], data.cityId).catch(() => null);
              const photos = [main, ...(gallery ?? []).map((t) => placePhoto(t)).filter((p): p is PlacePhoto => !!p && p.src(960) !== main.src(960))].slice(0, 6);
              await decodeImage(main.src(960));
              next.push({ i, data, photos });
              placed = true;
            } else if (!fallback) fallback = { i, data, photos: [] };
          }
          if (!placed && fallback) next.push(fallback);
          if (!placed && !fallback) break;
          setCards([...next]);
        }
        if (next.length === 0) setExhausted(true);
      } finally {
        loading.current = false;
      }
    },
    [table, pickNext]
  );

  async function startDeck() {
    setStage("deck");
    setCards([]);
    setExhausted(false);
    setHistory([]);
    seen.current = new Set();
    setTaste(userWeights as Taste);
    tasteRef.current = userWeights as Taste;
    await buildPool();
    await topUp([]);
  }

  // Started once the table is there, if the questions are done.
  useEffect(() => {
    if (stage === "deck" && table && cards.length === 0 && !exhausted && pool.current.length === 0) void startDeck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, stage]);

  function choose(q: SwipeQuestion, key: string) {
    setAnswers((a) => {
      const now = a[q.key] ?? [];
      const has = now.includes(key);
      const next = has ? now.filter((k) => k !== key) : now.length >= q.max ? [...now.slice(1), key] : [...now, key];
      return { ...a, [q.key]: next };
    });
  }

  function nextQuestion() {
    if (step < questions.length - 1) setStep(step + 1);
    else {
      setStage("deck");
      if (table) void startDeck();
    }
  }

  function addQuestion(key: string) {
    setExtras((e) => [...e, key]);
    setStep(questions.length);
  }

  function back() {
    // Stepping back from an added question takes it away again.
    const q = questions[step];
    if (q && extras.includes(q.key)) {
      setExtras((e) => e.filter((k) => k !== q.key));
      setAnswers((a) => ({ ...a, [q.key]: [] }));
    }
    setStep(step - 1);
  }

  const setProgress = useCallback((p: number) => deckRef.current?.style.setProperty("--p", p.toFixed(3)), []);

  // A verdict on the top card.
  const decide = useCallback(
    (verdict: Verdict) => {
      const top = cards[0];
      if (!top) return;
      const d = top.data;
      const past: Past = { card: top, verdict, taste: tasteRef.current, likes };
      setHistory((h) => [...h.slice(-30), past]);
      const nextTaste = learn(tasteRef.current, d.sectionScores, verdict);
      tasteRef.current = nextTaste;
      setTaste(nextTaste);
      track("swipe", { place: d.cityId, detail: verdict });
      if (verdict !== "pass") {
        const liked: Liked = {
          id: d.cityId,
          cc: d.countryCode,
          name: d.cityName,
          country: d.country,
          region: d.region,
          score: d.piltriScore,
          photo: d.photo ?? null,
          verdict,
          at: new Date().toISOString(),
        };
        const nextLikes = [liked, ...likes.filter((l) => l.id !== d.cityId)];
        setLikes(nextLikes);
        writeLikes(nextLikes);
        if (verdict === "save") {
          if (!isPlaceSaved(d.cityId)) togglePlace({ id: d.cityId, name: d.cityName, country: d.country, lat: d.lat, lng: d.lng });
          setToast(`${d.cityName} saved`);
        }
      }
      const rest = cards.slice(1);
      setProgress(0);
      setCards(rest);
      void topUp(rest);
    },
    [cards, likes, topUp, setProgress]
  );

  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    tasteRef.current = last.taste;
    setTaste(last.taste);
    setLikes(last.likes);
    writeLikes(last.likes);
    setProgress(0);
    setCards((c) => [last.card, ...c]);
  }

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 1800);
    return () => clearTimeout(t);
  }, [toast]);

  // The top card's handle, for the buttons and keys to throw it.
  const thrower = useRef<((v: Verdict) => void) | null>(null);
  const throwTop = (v: Verdict) => (thrower.current ? thrower.current(v) : decide(v));

  useEffect(() => {
    if (stage !== "deck") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === "ArrowLeft") throwTop("pass");
      else if (e.key === "ArrowRight") throwTop("like");
      else if (e.key === "ArrowUp") throwTop("save");
      else if (e.key === "Backspace" || e.key.toLowerCase() === "z") undo();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const question = questions[step];
  const picked = answers[question?.key ?? ""] ?? [];
  const isLast = step === questions.length - 1;
  const canAdd = isLast && extras.length < MAX_EXTRA;
  const extraLeft = EXTRA_QUESTIONS.filter((q) => !extras.includes(q.key));
  const ambient = cards[0]?.photos[0];

  return (
    <main className="fixed inset-0 flex flex-col overflow-hidden overscroll-none bg-[#F3EEE6]">
      {/* The top card's photo, blurred, as the room's light. */}
      {stage === "deck" && ambient && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={ambient.src(330)}
          src={ambient.src(330)}
          alt=""
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-[70px] saturate-[1.4] [animation:swipe-fade_.7s_ease-out]"
        />
      )}
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_60%_at_50%_45%,rgba(255,255,255,0.55),rgba(243,238,230,0.85))]" />
      <div className="relative z-20">
        <NavBar />
      </div>

      {stage === "questions" && question && (
        <section key={question.key} className="relative mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-5 pb-10 text-center [animation:swipe-rise_.45s_cubic-bezier(.2,.8,.2,1)]">
          <div className="flex items-center gap-1.5" aria-label={`Question ${step + 1} of ${questions.length}`}>
            {questions.map((q, k) => (
              <span key={q.key} className={cn("h-1 rounded-full transition-all duration-300", k === step ? "w-7 bg-piltri-amber" : k < step ? "w-3 bg-piltri-amber/50" : "w-3 bg-ink-900/10")} />
            ))}
          </div>
          <p className="mt-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-piltri-amber">
            Swipe away{step >= SWIPE_QUESTIONS.length ? " · extra question" : ""}
          </p>
          <h1 className="mt-2 font-serif text-[length:min(9vw,44px)] leading-tight text-ink-900">{question.title}</h1>
          <p className="mt-2 text-sm text-ink-500">{question.subtitle}</p>
          <div className="mt-7 flex flex-wrap justify-center gap-2.5">
            {question.options.map((o) => {
              const on = picked.includes(o.key);
              return (
                <button
                  key={o.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => choose(question, o.key)}
                  className={cn(
                    "rounded-full border px-4 py-2.5 text-[15px] transition-all duration-200 active:scale-95",
                    on
                      ? "border-piltri-amber bg-piltri-amber text-white shadow-[0_10px_24px_-10px_rgba(150,96,15,0.8)]"
                      : "border-ink-900/10 bg-white/80 text-ink-900 backdrop-blur hover:-translate-y-px hover:border-piltri-amber/50"
                  )}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
          <div className="mt-9 flex items-center gap-3">
            {step > 0 && (
              <button type="button" onClick={back} className="rounded-full px-4 py-2.5 text-sm text-ink-500 hover:text-ink-900">
                Back
              </button>
            )}
            <button
              type="button"
              onClick={nextQuestion}
              className="rounded-full bg-ink-900 px-7 py-3 text-[15px] font-medium text-white shadow-[0_14px_30px_-14px_rgba(30,26,22,0.85)] transition-transform hover:scale-[1.03] active:scale-95"
            >
              {isLast ? "Start swiping" : picked.length ? "Next" : "Anything is fine"}
            </button>
          </div>
          {canAdd && extraLeft.length > 0 && (
            <div className="mt-8 w-full max-w-md rounded-2xl border border-dashed border-ink-900/15 bg-white/50 px-4 py-3.5 backdrop-blur">
              <p className="text-[13px] text-ink-700">
                Want it sharper? <span className="text-ink-500">Add {extras.length === 0 ? "a question" : "one last question"}:</span>
              </p>
              <div className="mt-2.5 flex flex-wrap justify-center gap-2">
                {extraLeft.map((q) => (
                  <button
                    key={q.key}
                    type="button"
                    onClick={() => addQuestion(q.key)}
                    className="rounded-full bg-white px-3.5 py-1.5 text-[13px] font-medium text-ink-900 shadow-sm ring-1 ring-ink-900/[0.07] transition-all hover:-translate-y-px hover:ring-piltri-amber/50 active:scale-95"
                  >
                    + {q.teaser}
                  </button>
                ))}
              </div>
            </div>
          )}
          {likes.length > 0 && (
            <button type="button" onClick={() => setShowMatches(true)} className="mt-6 text-sm text-ink-500 underline-offset-2 hover:text-ink-900 hover:underline">
              Your {likes.length} {likes.length === 1 ? "match" : "matches"} so far
            </button>
          )}
        </section>
      )}

      {stage === "deck" && (
        <section className="relative mx-auto flex w-full max-w-5xl flex-1 min-h-0 gap-8 px-4 pb-4 pt-1 sm:px-6 lg:pt-4">
          <div className="flex min-h-0 flex-1 flex-col items-center">
            {/* Your taste, as it learns. */}
            <div className="mb-3 flex w-full max-w-[420px] items-center justify-between gap-3">
              <div className="flex flex-1 items-end gap-2" aria-label="Your taste so far">
                {TASTE_LABELS.map(({ key, label }) => (
                  <div key={key} className="min-w-0 flex-1" title={`${label}: ${Math.round(taste[key] * 100)}%`}>
                    <div className="h-1 overflow-hidden rounded-full bg-ink-900/[0.08]">
                      <div className="h-full rounded-full bg-piltri-amber transition-[width] duration-700 ease-out" style={{ width: `${Math.min(100, taste[key] * 200)}%` }} />
                    </div>
                    <p className="mt-1 truncate text-[10px] text-ink-500">{label}</p>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowMatches(true)}
                className="relative flex-shrink-0 rounded-full bg-white/80 px-3 py-1.5 text-xs font-medium text-ink-900 shadow-sm ring-1 ring-ink-900/[0.07] backdrop-blur lg:hidden"
              >
                Matches <span className="ml-1 rounded-full bg-piltri-amber px-1.5 py-px text-[10px] text-white">{likes.length}</span>
              </button>
            </div>

            {/* The deck. --p: how far the top card has gone (0-1), so the
                ones beneath rise to meet it. */}
            <div ref={deckRef} className="relative w-full max-w-[420px] flex-1 min-h-0 max-h-[640px] [--p:0]">
              {failed && <p className="absolute inset-0 grid place-items-center text-sm text-ink-500">The places couldn&apos;t be loaded. Try again in a moment.</p>}
              {!failed && cards.length === 0 && !exhausted && <div className="absolute inset-0 animate-pulse rounded-[30px] bg-gradient-to-b from-white/70 to-white/30" />}
              {exhausted && cards.length === 0 && (
                <div className="absolute inset-0 grid place-items-center rounded-[30px] border border-dashed border-ink-900/15 bg-white/40 p-8 text-center backdrop-blur">
                  <div>
                    <p className="font-serif text-2xl text-ink-900">That&apos;s every place for your answers.</p>
                    <button
                      type="button"
                      onClick={() => {
                        setStage("questions");
                        setStep(0);
                        pool.current = [];
                      }}
                      className="mt-5 rounded-full bg-ink-900 px-6 py-2.5 text-sm font-medium text-white"
                    >
                      Change my answers
                    </button>
                  </div>
                </div>
              )}
              {cards
                .slice(0, 3)
                .map((card, depth) => (
                  <SwipeCard
                    key={card.data.cityId}
                    card={card}
                    depth={depth}
                    prefs={prefs}
                    onDecide={decide}
                    onProgress={depth === 0 ? setProgress : undefined}
                    registerThrow={depth === 0 ? (fn) => (thrower.current = fn) : undefined}
                  />
                ))
                .reverse()}
            </div>

            {/* The buttons. */}
            <div className="mt-5 flex items-center justify-center gap-4 sm:gap-5">
              <RoundButton label="Undo (Z)" size="sm" disabled={history.length === 0} onClick={undo} tone="neutral">
                <path d="M9 14L4 9l5-5" />
                <path d="M4 9h10.5a5.5 5.5 0 010 11H11" />
              </RoundButton>
              <RoundButton label="Pass (←)" size="lg" disabled={!cards.length} onClick={() => throwTop("pass")} tone="pass">
                <path d="M18 6L6 18M6 6l12 12" />
              </RoundButton>
              <RoundButton label="Save (↑)" size="md" disabled={!cards.length} onClick={() => throwTop("save")} tone="save">
                <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
              </RoundButton>
              <RoundButton label="Like (→)" size="lg" disabled={!cards.length} onClick={() => throwTop("like")} tone="like">
                <path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z" />
              </RoundButton>
            </div>
            <p className="mt-2.5 hidden text-[11px] text-ink-500/70 sm:block">Drag or flick · tap the photo for more · ← pass · → like · ↑ save · Z undo</p>
          </div>

          {/* Laptop: the matches beside the deck. */}
          <aside className="hidden w-72 flex-shrink-0 flex-col rounded-3xl bg-white/45 p-4 ring-1 ring-ink-900/[0.05] backdrop-blur-xl lg:flex">
            <MatchesList likes={likes} />
          </aside>
        </section>
      )}

      {/* Phone (and the questions): the matches as a sheet. */}
      {showMatches && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink-900/30 backdrop-blur-[2px] sm:items-center" onClick={() => setShowMatches(false)}>
          <div
            className="max-h-[80dvh] w-full max-w-md overflow-hidden rounded-t-3xl bg-surface-muted p-5 shadow-2xl [animation:swipe-rise_.35s_cubic-bezier(.2,.8,.2,1)] sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <MatchesList likes={likes} onClose={() => setShowMatches(false)} />
          </div>
        </div>
      )}

      {toast && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink-900 px-4 py-2 text-sm text-white shadow-lg [animation:swipe-rise_.3s_ease-out]">
          ★ {toast}
        </div>
      )}
    </main>
  );
}

/** Loads and decodes an image, so a card never appears half-drawn (gives
 *  up after 2.5 s rather than holding the deck). */
function decodeImage(src: string): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  const img = new Image();
  img.src = src;
  return Promise.race([img.decode().catch(() => undefined), new Promise<void>((r) => setTimeout(r, 2500))]);
}

const TONES = {
  neutral: "text-ink-500 hover:bg-ink-900 hover:text-white",
  pass: "text-[#D2533F] hover:bg-[#D2533F] hover:text-white hover:shadow-[0_14px_30px_-10px_rgba(210,83,63,0.7)]",
  save: "text-piltri-amber hover:bg-piltri-amber hover:text-white hover:shadow-[0_14px_30px_-10px_rgba(186,117,23,0.7)]",
  like: "text-[#2F9E63] hover:bg-[#2F9E63] hover:text-white hover:shadow-[0_14px_30px_-10px_rgba(47,158,99,0.7)]",
};

function RoundButton({
  label,
  size,
  tone,
  disabled,
  onClick,
  children,
}: {
  label: string;
  size: "sm" | "md" | "lg";
  tone: keyof typeof TONES;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const box = size === "lg" ? "h-[62px] w-[62px]" : size === "md" ? "h-[50px] w-[50px]" : "h-10 w-10";
  const icon = size === "lg" ? "h-7 w-7" : size === "md" ? "h-6 w-6" : "h-[18px] w-[18px]";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "grid place-items-center rounded-full bg-white/90 shadow-[0_12px_28px_-14px_rgba(30,26,22,0.5)] ring-1 ring-ink-900/[0.05] backdrop-blur transition-all duration-200 hover:scale-110 active:scale-90 disabled:opacity-40 disabled:hover:scale-100 disabled:hover:bg-white/90",
        box,
        TONES[tone]
      )}
    >
      <svg viewBox="0 0 24 24" className={icon} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    </button>
  );
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** One card: the photo full bleed, the place and its key facts over it. The
 *  top one follows the finger (or mouse) - moved straight on the page, not
 *  through React, so it keeps up at every frame - and is thrown past
 *  THROW_PX or by a flick; let go short, it springs back. A tap on its left
 *  or right half steps through the place's photos. */
function SwipeCard({
  card,
  depth,
  prefs,
  onDecide,
  onProgress,
  registerThrow,
}: {
  card: Card;
  depth: number;
  prefs: UnitPreferences;
  onDecide: (v: Verdict) => void;
  onProgress?: (p: number) => void;
  registerThrow?: (fn: (v: Verdict) => void) => void;
}) {
  const { data, photos } = card;
  const el = useRef<HTMLDivElement>(null);
  const pos = useRef({ x: 0, y: 0 });
  const drag = useRef<{ dx: number; dy: number; id: number; lx: number; ly: number; lt: number; vx: number; vy: number; moved: boolean } | null>(null);
  const frame = useRef(0);
  const gone = useRef(false);
  const [shot, setShot] = useState(0);
  const top = depth === 0;

  /** Puts the card at x, y (and the verdict it's heading for on show). */
  const paint = useCallback(
    (x: number, y: number, transition = "none") => {
      pos.current = { x, y };
      const e = el.current;
      if (!e) return;
      e.style.transition = transition;
      e.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${x * 0.055}deg)`;
      e.style.setProperty("--like", clamp01(x / THROW_PX).toFixed(3));
      e.style.setProperty("--pass", clamp01(-x / THROW_PX).toFixed(3));
      e.style.setProperty("--save", (Math.abs(x) < THROW_PX ? clamp01(-y / THROW_PX) : 0).toFixed(3));
      onProgress?.(clamp01(Math.hypot(x, y) / (THROW_PX * 1.4)));
    },
    [onProgress]
  );

  const fly = useCallback(
    (v: Verdict, vx = 0, vy = 0) => {
      if (gone.current) return;
      gone.current = true;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const { x, y } = pos.current;
      const target =
        v === "save"
          ? { x: x + vx * 120, y: -h - 200 }
          : { x: (v === "like" ? 1 : -1) * (w * 0.75 + 320), y: y + Math.max(-300, Math.min(300, vy * 220)) + (x === 0 && y === 0 ? 60 : 0) };
      // A button or key throw first leans the card so its verdict shows.
      if (x === 0 && y === 0) paint(v === "save" ? 0 : v === "like" ? THROW_PX : -THROW_PX, v === "save" ? -THROW_PX : 0, `transform 120ms ease-out`);
      const delay = x === 0 && y === 0 ? 110 : 0;
      setTimeout(() => {
        paint(target.x, target.y, `transform ${FLY_MS}ms ${EASE_FLY}`);
        onProgress?.(1);
      }, delay);
      try {
        navigator.vibrate?.(8);
      } catch {
        // no vibration
      }
      setTimeout(() => onDecide(v), delay + FLY_MS - 60);
    },
    [onDecide, onProgress, paint]
  );

  useEffect(() => {
    if (registerThrow) registerThrow(fly);
  }, [registerThrow, fly]);

  // The next photo, fetched before it's asked for.
  useEffect(() => {
    if (!top || photos.length < 2) return;
    const img = new Image();
    img.src = photos[(shot + 1) % photos.length].src(960);
  }, [top, shot, photos]);

  const facts = useMemo(() => keyFacts(data, prefs), [data, prefs]);
  const photo = photos[shot] ?? null;

  const onPointerDown = (e: React.PointerEvent) => {
    if (!top || gone.current) return;
    if ((e.target as HTMLElement).closest("a")) return;
    drag.current = { dx: e.clientX - pos.current.x, dy: e.clientY - pos.current.y, id: e.pointerId, lx: e.clientX, ly: e.clientY, lt: e.timeStamp, vx: 0, vy: 0, moved: false };
    try {
      el.current?.setPointerCapture(e.pointerId);
    } catch {
      // No pointer to hold (a pen lifted already): the drag still follows.
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    const dt = Math.max(1, e.timeStamp - g.lt);
    // Velocity, smoothed, for flicks.
    g.vx = 0.7 * ((e.clientX - g.lx) / dt) + 0.3 * g.vx;
    g.vy = 0.7 * ((e.clientY - g.ly) / dt) + 0.3 * g.vy;
    g.lx = e.clientX;
    g.ly = e.clientY;
    g.lt = e.timeStamp;
    const x = e.clientX - g.dx;
    const y = e.clientY - g.dy;
    if (!g.moved && Math.hypot(x, y) > 6) g.moved = true;
    if (!g.moved) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => paint(x, y));
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    drag.current = null;
    cancelAnimationFrame(frame.current);
    if (!g.moved) {
      // A tap: the left half goes back a photo, the right half on.
      const r = el.current?.getBoundingClientRect();
      if (r && photos.length > 1 && e.clientY < r.bottom - 150) {
        setShot((s) => (e.clientX < r.left + r.width / 2 ? (s - 1 + photos.length) % photos.length : (s + 1) % photos.length));
      }
      return;
    }
    const { x, y } = pos.current;
    const fresh = e.timeStamp - g.lt < 80;
    const vx = fresh ? g.vx : 0;
    const vy = fresh ? g.vy : 0;
    if (x > THROW_PX || (vx > FLICK && x > FLICK_MIN)) fly("like", vx, vy);
    else if (x < -THROW_PX || (vx < -FLICK && x < -FLICK_MIN)) fly("pass", vx, vy);
    else if (Math.abs(x) < THROW_PX && (y < -THROW_PX || (vy < -FLICK && y < -FLICK_MIN))) fly("save", vx, vy);
    else paint(0, 0, `transform 520ms ${EASE_SPRING}`);
  };
  const onPointerCancel = () => {
    drag.current = null;
    paint(0, 0, `transform 520ms ${EASE_SPRING}`);
  };

  // The cards beneath: lower and smaller, rising as the top one goes.
  const stackStyle: React.CSSProperties = top
    ? { zIndex: 10, transform: "translate3d(0,0,0)", transition: `transform 450ms ${EASE_SPRING}` }
    : {
        zIndex: 10 - depth,
        transform: `translate3d(0, calc(${depth * STACK_Y}px - ${STACK_Y}px * var(--p)), 0) scale(calc(${1 - depth * STACK_SCALE} + ${STACK_SCALE} * var(--p)))`,
        transition: `transform 450ms ${EASE_SPRING}`,
        filter: `brightness(calc(${1 - depth * 0.12} + 0.12 * var(--p)))`,
      };

  return (
    <div
      ref={el}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      className={cn(
        "absolute inset-0 select-none overflow-hidden rounded-[30px] bg-ink-900 shadow-[0_30px_70px_-28px_rgba(30,26,22,0.6)] ring-1 ring-black/5 touch-none will-change-transform [--like:0] [--pass:0] [--save:0]",
        top ? "cursor-grab active:cursor-grabbing" : "pointer-events-none"
      )}
      style={stackStyle}
    >
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={photo.src(960)}
          src={photo.src(960)}
          srcSet={photo.srcSet}
          sizes="(max-width: 480px) 100vw, 420px"
          alt=""
          draggable={false}
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover [animation:swipe-fade_.35s_ease-out]"
        />
      ) : (
        <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_30%_20%,#E9B866,#9A5C10_55%,#3D2A12)]" />
      )}
      {/* Light for the type: a soft top and a deeper foot. */}
      <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(0,0,0,0.3)_0%,rgba(0,0,0,0)_18%,rgba(0,0,0,0)_54%,rgba(0,0,0,0.5)_74%,rgba(0,0,0,0.85)_100%)]" />
      {/* The verdict's colour washing in from its side. */}
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_left,rgba(47,158,99,0.55),rgba(47,158,99,0)_60%)]" style={{ opacity: "var(--like)" }} />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(210,83,63,0.55),rgba(210,83,63,0)_60%)]" style={{ opacity: "var(--pass)" }} />
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgba(242,184,75,0.55),rgba(242,184,75,0)_60%)]" style={{ opacity: "var(--save)" }} />

      {/* The photos, as bars to step through. */}
      {photos.length > 1 && (
        <div className="absolute inset-x-3 top-2.5 flex gap-1">
          {photos.map((p, k) => (
            <span key={k} className={cn("h-[3px] flex-1 rounded-full transition-colors duration-300", k === shot ? "bg-white" : "bg-white/35")} />
          ))}
        </div>
      )}

      {/* Where, and the score. */}
      <div className="absolute inset-x-0 top-0 flex items-start justify-between p-4 pt-6">
        <span className="flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1 text-xs font-medium text-white ring-1 ring-white/15 backdrop-blur-md">
          <Flag code={data.countryCode} className="shadow-none" />
          {data.country}
        </span>
        <span className="flex flex-col items-center rounded-2xl bg-white/90 px-2.5 py-1.5 shadow-lg ring-1 ring-black/5 backdrop-blur">
          <span className="font-serif text-[26px] leading-none text-piltri-amber">{Math.round(data.piltriScore)}</span>
          <span className="mt-0.5 text-[8.5px] font-semibold uppercase tracking-[0.14em] text-ink-500">Score</span>
        </span>
      </div>

      {/* The verdict, as you drag: a badge that grows in. */}
      <VerdictBadge v="like" className="left-6 top-20 -rotate-[10deg] bg-[#2F9E63]" />
      <VerdictBadge v="pass" className="right-6 top-20 rotate-[10deg] bg-[#D2533F]" />
      <VerdictBadge v="save" className="left-1/2 top-[38%] -translate-x-1/2 bg-[#E0A232]" />

      {/* The place. */}
      <div className="absolute inset-x-0 bottom-0 p-5 pb-4 text-white">
        <h2 className="font-serif text-[36px] leading-[1.02] tracking-[-0.01em] [text-shadow:0_2px_16px_rgba(0,0,0,0.35)]">{data.cityName}</h2>
        {data.region && <p className="mt-1 text-sm text-white/75">{data.region}</p>}
        {facts.length > 0 && (
          <dl className="mt-4 grid grid-cols-3 gap-1.5">
            {facts.map((f) => (
              <div key={f.label} className="min-w-0 rounded-xl bg-white/[0.12] px-2.5 py-2 ring-1 ring-white/10 backdrop-blur-md">
                <dt className="truncate text-[9.5px] font-medium uppercase tracking-wider text-white/60">{f.label}</dt>
                <dd className="mt-0.5 truncate text-[13.5px] font-semibold">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-3 flex items-center justify-between gap-3 text-[10px] text-white/50">
          {photo ? (
            <a href={photo.page} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate hover:text-white/80">
              Photo: {photo.author} · {photo.licence}
            </a>
          ) : (
            <span />
          )}
          <Link
            href={cityUrl(data.cityId)}
            target="_blank"
            className="flex-shrink-0 rounded-full bg-white px-3 py-1.5 text-[11.5px] font-semibold text-ink-900 shadow-md transition-transform hover:scale-105"
          >
            See the place ↗
          </Link>
        </div>
      </div>
    </div>
  );
}

const VERDICT = {
  like: { label: "Like", d: "M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z" },
  pass: { label: "Nope", d: "M18 6L6 18M6 6l12 12" },
  save: { label: "Save", d: "M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" },
};
function VerdictBadge({ v, className }: { v: Verdict; className: string }) {
  return (
    <span
      className={cn("pointer-events-none absolute flex items-center gap-1.5 rounded-full px-4 py-2 text-lg font-bold uppercase tracking-wider text-white shadow-xl", className)}
      style={{ opacity: `var(--${v})`, scale: `calc(0.6 + 0.4 * var(--${v}))` }}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={VERDICT[v].d} />
      </svg>
      {VERDICT[v].label}
    </span>
  );
}

/** The places liked and saved, newest first. */
function MatchesList({ likes, onClose }: { likes: Liked[]; onClose?: () => void }) {
  return (
    <div className="flex min-h-0 flex-col">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="font-serif text-xl text-ink-900">
          Your matches {likes.length > 0 && <span className="ml-1 text-sm text-ink-500">{likes.length}</span>}
        </h2>
        {onClose && (
          <button type="button" onClick={onClose} className="text-sm text-ink-500 hover:text-ink-900">
            Close
          </button>
        )}
      </div>
      {likes.length === 0 ? (
        <p className="text-sm leading-relaxed text-ink-500">Swipe right on the places you could live in - they&apos;ll gather here. Swipe up to save one for good.</p>
      ) : (
        <ul className="-mr-2 min-h-0 space-y-2 overflow-y-auto pr-2">
          {likes.map((l) => {
            const p = placePhoto(l.photo);
            return (
              <li key={l.id} className="[animation:swipe-rise_.35s_ease-out]">
                <Link href={cityUrl(l.id)} className="group flex items-center gap-3 rounded-2xl bg-white/80 p-2 pr-3 ring-1 ring-ink-900/[0.05] transition-all hover:-translate-y-px hover:ring-piltri-amber/40">
                  <span className="relative h-12 w-12 flex-shrink-0 overflow-hidden rounded-xl bg-ink-100">
                    {p && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.src(330)} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-110" loading="lazy" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate text-sm font-medium text-ink-900">
                      {l.name}
                      {l.verdict === "save" && (
                        <span className="text-piltri-amber" aria-label="Saved">
                          ★
                        </span>
                      )}
                    </span>
                    <span className="flex items-center gap-1.5 truncate text-xs text-ink-500">
                      <Flag code={l.cc} />
                      {l.country}
                    </span>
                  </span>
                  <span className="font-serif text-lg text-piltri-amber">{Math.round(l.score)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
