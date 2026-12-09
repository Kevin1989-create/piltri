"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NavBar } from "@/components/ui/NavBar";
import { Flag } from "@/components/ui/Flag";
import { getPlaceTable, type PlaceTable } from "@/lib/advancedSearch/engine";
import { columnsFor, runFinder } from "@/lib/advancedSearch/finder";
import { normaliseWeights } from "@/lib/aggregation/scoring";
import { cn } from "@/lib/cn";
import { getCityExploreData, getCountries } from "@/lib/dataset/cities";
import { placePhoto, type PlacePhoto } from "@/lib/placePhoto";
import { placeSummary } from "@/lib/placeSummary";
import { isPlaceSaved, togglePlace } from "@/lib/savedPlaces";
import { useScoreWeights, weightPercentagesToScores } from "@/lib/scoreWeights";
import { appeal, EVEN_TASTE, learn, readLikes, stateFor, SWIPE_QUESTIONS, writeLikes, type Liked, type Taste, type Verdict } from "@/lib/swipe";
import { formatTemperature, useUnitPreferences, type UnitPreferences } from "@/lib/unitPreferences";
import { cityUrl } from "@/lib/urls";
import type { CityExploreData, CriterionValue, SectionKey } from "@/lib/types";
import { track } from "@/lib/analytics";

type Column = (i: number) => CriterionValue;

/** A card ready to show: its row in the place table and its data. */
interface Card {
  i: number;
  data: CityExploreData;
  photo: PlacePhoto | null;
}

/** A verdict given, so it can be undone. */
interface Past {
  card: Card;
  verdict: Verdict;
  taste: Taste;
  likes: Liked[];
}

/** How far (px) a card must be dragged to count. */
const THROW_PX = 110;
const FLY_MS = 280;
/** Cards kept loaded ahead of the one on top. */
const AHEAD = 3;
/** Places drawn on - the best for the answers, one per neighbourhood. */
const POOL = 500;

const TASTE_LABELS: { key: SectionKey; label: string }[] = [
  { key: "safetyStability", label: "Safety" },
  { key: "economy", label: "Economy" },
  { key: "climate", label: "Environment" },
  { key: "liveability", label: "Quality of Life" },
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

  // Set the scene, then the deck.
  const [stage, setStage] = useState<"questions" | "deck">("questions");
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string[]>>({});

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
    for (let upTo = SWIPE_QUESTIONS.length; upTo >= 0; upTo--) {
      const state = stateFor(answers, upTo);
      const missing = columnsFor(state).filter((key) => !columns.current[key]);
      for (const [key, values] of await Promise.all(missing.map(async (key) => [key, await table.values(key)] as const))) columns.current[key] = values;
      const result = runFinder(table, col, languagesOf.current, userWeights, state);
      if (result.heads.length >= 30 || upTo === 0) {
        pool.current = result.heads.slice(0, POOL);
        break;
      }
    }
  }, [table, answers, userWeights]);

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

  // Keeps AHEAD cards loaded beneath the top one - with a photo where one
  // can be found among the next few.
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
            const photo = placePhoto(data.photo ?? null);
            if (photo) {
              next.push({ i, data, photo });
              placed = true;
            } else if (!fallback) fallback = { i, data, photo: null };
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

  function choose(q: (typeof SWIPE_QUESTIONS)[number], key: string) {
    setAnswers((a) => {
      const now = a[q.key] ?? [];
      const has = now.includes(key);
      const next = has ? now.filter((k) => k !== key) : now.length >= q.max ? [...now.slice(1), key] : [...now, key];
      return { ...a, [q.key]: next };
    });
  }

  function nextQuestion() {
    if (step < SWIPE_QUESTIONS.length - 1) setStep(step + 1);
    else {
      setStage("deck");
      if (table) void startDeck();
    }
  }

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
      setCards(rest);
      void topUp(rest);
    },
    [cards, likes, topUp]
  );

  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    tasteRef.current = last.taste;
    setTaste(last.taste);
    setLikes(last.likes);
    writeLikes(last.likes);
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

  const question = SWIPE_QUESTIONS[step];
  const picked = answers[question?.key ?? ""] ?? [];

  return (
    <main className="fixed inset-0 flex flex-col overflow-hidden overscroll-none bg-surface-muted">
      <div className="relative z-20">
        <NavBar />
      </div>
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-[45%] h-[520px] w-[min(900px,130vw)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.95),rgba(255,255,255,0))]" />

      {stage === "questions" && question && (
        <section className="relative mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-5 pb-10 text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-piltri-amber">
            Swipe away · {step + 1} of {SWIPE_QUESTIONS.length}
          </p>
          <h1 className="mt-3 font-serif text-[length:min(9vw,44px)] leading-tight text-ink-900">{question.title}</h1>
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
                    "rounded-full border px-4 py-2.5 text-[15px] transition-all duration-150 active:scale-95",
                    on ? "border-piltri-amber bg-piltri-amber text-white shadow-[0_8px_20px_-10px_rgba(150,96,15,0.8)]" : "border-ink-900/10 bg-surface text-ink-900 hover:border-piltri-amber/50"
                  )}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
          <div className="mt-9 flex items-center gap-3">
            {step > 0 && (
              <button type="button" onClick={() => setStep(step - 1)} className="rounded-full px-4 py-2.5 text-sm text-ink-500 hover:text-ink-900">
                Back
              </button>
            )}
            <button
              type="button"
              onClick={nextQuestion}
              className="rounded-full bg-ink-900 px-7 py-3 text-[15px] font-medium text-white shadow-[0_12px_28px_-14px_rgba(30,26,22,0.8)] transition-transform hover:scale-[1.02] active:scale-95"
            >
              {step === SWIPE_QUESTIONS.length - 1 ? "Start swiping" : picked.length ? "Next" : "Anything is fine"}
            </button>
          </div>
          {likes.length > 0 && (
            <button type="button" onClick={() => setShowMatches(true)} className="mt-6 text-sm text-ink-500 underline-offset-2 hover:text-ink-900 hover:underline">
              Your {likes.length} {likes.length === 1 ? "match" : "matches"} so far
            </button>
          )}
        </section>
      )}

      {stage === "deck" && (
        <section className="relative mx-auto flex w-full max-w-5xl flex-1 min-h-0 gap-8 px-4 pb-4 pt-2 sm:px-6 lg:pt-4">
          <div className="flex min-h-0 flex-1 flex-col items-center">
            {/* Your taste, as it learns. */}
            <div className="mb-3 flex w-full max-w-[420px] items-center justify-between gap-3">
              <div className="flex flex-1 items-end gap-2" aria-label="Your taste so far">
                {TASTE_LABELS.map(({ key, label }) => (
                  <div key={key} className="min-w-0 flex-1" title={`${label}: ${Math.round(taste[key] * 100)}%`}>
                    <div className="h-1 overflow-hidden rounded-full bg-ink-900/[0.08]">
                      <div className="h-full rounded-full bg-piltri-amber transition-[width] duration-500" style={{ width: `${Math.min(100, taste[key] * 200)}%` }} />
                    </div>
                    <p className="mt-1 truncate text-[10px] text-ink-500">{label}</p>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setShowMatches(true)}
                className="relative flex-shrink-0 rounded-full border border-ink-900/10 bg-surface px-3 py-1.5 text-xs font-medium text-ink-900 lg:hidden"
              >
                Matches <span className="ml-1 rounded-full bg-piltri-amber px-1.5 py-px text-[10px] text-white">{likes.length}</span>
              </button>
            </div>

            {/* The deck. */}
            <div className="relative w-full max-w-[420px] flex-1 min-h-0 max-h-[640px]">
              {failed && <p className="absolute inset-0 grid place-items-center text-sm text-ink-500">The places couldn&apos;t be loaded. Try again in a moment.</p>}
              {!failed && cards.length === 0 && !exhausted && (
                <div className="absolute inset-0 animate-pulse rounded-[28px] bg-gradient-to-b from-ink-100 to-ink-100/40" />
              )}
              {exhausted && cards.length === 0 && (
                <div className="absolute inset-0 grid place-items-center rounded-[28px] border border-dashed border-ink-900/15 p-8 text-center">
                  <div>
                    <p className="font-serif text-2xl text-ink-900">That&apos;s every place for your answers.</p>
                    <button type="button" onClick={() => { setStage("questions"); setStep(0); pool.current = []; }} className="mt-5 rounded-full bg-ink-900 px-6 py-2.5 text-sm font-medium text-white">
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
                    registerThrow={depth === 0 ? (fn) => (thrower.current = fn) : undefined}
                  />
                ))
                .reverse()}
            </div>

            {/* The buttons. */}
            <div className="mt-4 flex items-center justify-center gap-4 sm:gap-5">
              <RoundButton label="Undo" size="sm" disabled={history.length === 0} onClick={undo} className="text-ink-500">
                <path d="M9 14L4 9l5-5" />
                <path d="M4 9h10.5a5.5 5.5 0 010 11H11" />
              </RoundButton>
              <RoundButton label="Pass" size="lg" disabled={!cards.length} onClick={() => throwTop("pass")} className="text-[#C2513F]">
                <path d="M18 6L6 18M6 6l12 12" />
              </RoundButton>
              <RoundButton label="Save" size="md" disabled={!cards.length} onClick={() => throwTop("save")} className="text-piltri-amber">
                <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
              </RoundButton>
              <RoundButton label="Like" size="lg" disabled={!cards.length} onClick={() => throwTop("like")} className="text-[#3F8F5E]">
                <path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z" />
              </RoundButton>
            </div>
            <p className="mt-2 hidden text-[11px] text-ink-300 sm:block">← pass · → like · ↑ save · Z undo</p>
          </div>

          {/* Laptop: the matches beside the deck. */}
          <aside className="hidden w-72 flex-shrink-0 flex-col lg:flex">
            <MatchesList likes={likes} />
          </aside>
        </section>
      )}

      {/* Phone (and the questions): the matches as a sheet. */}
      {showMatches && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink-900/30 backdrop-blur-[2px] sm:items-center" onClick={() => setShowMatches(false)}>
          <div className="max-h-[80dvh] w-full max-w-md overflow-hidden rounded-t-3xl bg-surface-muted p-5 shadow-2xl sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <MatchesList likes={likes} onClose={() => setShowMatches(false)} />
          </div>
        </div>
      )}

      {toast && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink-900 px-4 py-2 text-sm text-white shadow-lg">
          ★ {toast}
        </div>
      )}
    </main>
  );
}

function RoundButton({
  label,
  size,
  disabled,
  onClick,
  className,
  children,
}: {
  label: string;
  size: "sm" | "md" | "lg";
  disabled?: boolean;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const box = size === "lg" ? "h-[60px] w-[60px]" : size === "md" ? "h-12 w-12" : "h-10 w-10";
  const icon = size === "lg" ? "h-7 w-7" : size === "md" ? "h-6 w-6" : "h-[18px] w-[18px]";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "grid place-items-center rounded-full border border-ink-900/[0.06] bg-surface shadow-[0_10px_26px_-12px_rgba(30,26,22,0.45)] transition-transform duration-150 hover:scale-105 active:scale-90 disabled:opacity-40 disabled:hover:scale-100",
        box,
        className
      )}
    >
      <svg viewBox="0 0 24 24" className={icon} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {children}
      </svg>
    </button>
  );
}

/** One card: the photo full bleed, the place and its key facts over it. The
 *  top one follows the finger (or mouse) and is thrown past THROW_PX. */
function SwipeCard({
  card,
  depth,
  prefs,
  onDecide,
  registerThrow,
}: {
  card: Card;
  depth: number;
  prefs: UnitPreferences;
  onDecide: (v: Verdict) => void;
  registerThrow?: (fn: (v: Verdict) => void) => void;
}) {
  const { data, photo } = card;
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; id: number } | null>(null);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [flying, setFlying] = useState<Verdict | null>(null);
  const top = depth === 0;

  const fly = useCallback(
    (v: Verdict) => {
      if (flying) return;
      setFlying(v);
      const w = typeof window === "undefined" ? 800 : window.innerWidth;
      setOffset(v === "save" ? { x: 0, y: -window.innerHeight } : { x: (v === "like" ? 1 : -1) * (w * 0.8 + 200), y: 40 });
      setTimeout(() => onDecide(v), FLY_MS);
    },
    [flying, onDecide]
  );

  useEffect(() => {
    if (registerThrow) registerThrow(fly);
  }, [registerThrow, fly]);

  const facts = useMemo(() => keyFacts(data, prefs), [data, prefs]);
  const chips = useMemo(() => {
    try {
      return placeSummary(data, prefs).strengths.slice(0, 3);
    } catch {
      return [];
    }
  }, [data, prefs]);

  const like = Math.max(0, Math.min(1, offset.x / THROW_PX));
  const pass = Math.max(0, Math.min(1, -offset.x / THROW_PX));
  const save = Math.max(0, Math.min(1, -offset.y / THROW_PX)) * (Math.abs(offset.x) < THROW_PX ? 1 : 0);
  const moving = drag.current != null;

  const transform = top
    ? `translate(${offset.x}px, ${offset.y}px) rotate(${offset.x * 0.06}deg)`
    : `translateY(${depth * 14}px) scale(${1 - depth * 0.045})`;

  return (
    <div
      ref={ref}
      onPointerDown={(e) => {
        if (!top || flying) return;
        drag.current = { x: e.clientX - offset.x, y: e.clientY - offset.y, id: e.pointerId };
        try {
          ref.current?.setPointerCapture(e.pointerId);
        } catch {
          // No pointer to hold (a pen lifted already): the drag still follows.
        }
      }}
      onPointerMove={(e) => {
        const g = drag.current;
        if (!g || g.id !== e.pointerId) return;
        setOffset({ x: e.clientX - g.x, y: e.clientY - g.y });
      }}
      onPointerUp={(e) => {
        const g = drag.current;
        if (!g || g.id !== e.pointerId) return;
        drag.current = null;
        if (offset.x > THROW_PX) fly("like");
        else if (offset.x < -THROW_PX) fly("pass");
        else if (offset.y < -THROW_PX) fly("save");
        else setOffset({ x: 0, y: 0 });
      }}
      onPointerCancel={() => {
        drag.current = null;
        setOffset({ x: 0, y: 0 });
      }}
      className={cn(
        "absolute inset-0 select-none overflow-hidden rounded-[28px] bg-ink-900 shadow-[0_24px_60px_-24px_rgba(30,26,22,0.55)] touch-none",
        top ? "cursor-grab active:cursor-grabbing" : "pointer-events-none",
        !moving && "transition-transform ease-out",
        flying ? "duration-300" : "duration-200"
      )}
      style={{ transform, zIndex: 10 - depth }}
    >
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo.src(960)} srcSet={photo.srcSet} sizes="420px" alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
      ) : (
        <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_30%_20%,#E9B866,#9A5C10_55%,#3D2A12)]" />
      )}
      <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(0,0,0,0.35)_0%,rgba(0,0,0,0)_22%,rgba(0,0,0,0)_45%,rgba(0,0,0,0.82)_100%)]" />

      {/* Where, and the score. */}
      <div className="absolute inset-x-0 top-0 flex items-start justify-between p-4">
        <span className="flex items-center gap-1.5 rounded-full bg-black/30 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-md">
          <Flag code={data.countryCode} className="shadow-none" />
          {data.country}
        </span>
        <span className="flex flex-col items-center rounded-2xl bg-white/95 px-2.5 py-1.5 shadow-lg">
          <span className="font-serif text-2xl leading-none text-piltri-amber">{Math.round(data.piltriScore)}</span>
          <span className="mt-0.5 text-[9px] font-medium uppercase tracking-wider text-ink-500">Score</span>
        </span>
      </div>

      {/* The verdict, as you drag. */}
      <span className="absolute left-5 top-16 -rotate-12 rounded-lg border-[3px] border-[#4FBF7F] px-3 py-1 text-2xl font-extrabold tracking-widest text-[#4FBF7F]" style={{ opacity: like }}>
        LIKE
      </span>
      <span className="absolute right-5 top-16 rotate-12 rounded-lg border-[3px] border-[#E8705C] px-3 py-1 text-2xl font-extrabold tracking-widest text-[#E8705C]" style={{ opacity: pass }}>
        NOPE
      </span>
      <span className="absolute bottom-48 left-1/2 -translate-x-1/2 -rotate-6 rounded-lg border-[3px] border-[#F2B84B] px-3 py-1 text-2xl font-extrabold tracking-widest text-[#F2B84B]" style={{ opacity: save }}>
        SAVE
      </span>

      {/* The place. */}
      <div className="absolute inset-x-0 bottom-0 p-5 text-white">
        <h2 className="font-serif text-[34px] leading-[1.05] [text-shadow:0_2px_12px_rgba(0,0,0,0.35)]">{data.cityName}</h2>
        {data.region && <p className="mt-1 text-sm text-white/75">{data.region}</p>}
        {chips.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <span key={c.text} title={c.why} className="rounded-full bg-white/15 px-2.5 py-1 text-xs font-medium backdrop-blur-md">
                {c.text}
              </span>
            ))}
          </div>
        )}
        {facts.length > 0 && (
          <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-white/15 pt-3">
            {facts.map((f) => (
              <div key={f.label} className="min-w-0">
                <dt className="truncate text-[10px] uppercase tracking-wider text-white/55">{f.label}</dt>
                <dd className="mt-0.5 truncate text-sm font-semibold">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-3 flex items-center justify-between gap-3 text-[10px] text-white/50">
          {photo ? (
            <a href={photo.page} target="_blank" rel="noopener noreferrer" onPointerDown={(e) => e.stopPropagation()} className="min-w-0 truncate hover:text-white/80">
              Photo: {photo.author} · {photo.licence}
            </a>
          ) : (
            <span />
          )}
          <Link
            href={cityUrl(data.cityId)}
            target="_blank"
            onPointerDown={(e) => e.stopPropagation()}
            className="flex-shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md hover:bg-white/25"
          >
            See the place ↗
          </Link>
        </div>
      </div>
    </div>
  );
}

/** The places liked and saved, newest first. */
function MatchesList({ likes, onClose }: { likes: Liked[]; onClose?: () => void }) {
  return (
    <div className="flex min-h-0 flex-col">
      <div className="mb-3 flex items-baseline justify-between">
        <h2 className="font-serif text-xl text-ink-900">Your matches</h2>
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
              <li key={l.id}>
                <Link href={cityUrl(l.id)} className="group flex items-center gap-3 rounded-2xl border border-ink-900/[0.06] bg-surface p-2 pr-3 transition-colors hover:border-piltri-amber/40">
                  <span className="relative h-12 w-12 flex-shrink-0 overflow-hidden rounded-xl bg-ink-100">
                    {p && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.src(330)} alt="" className="h-full w-full object-cover" loading="lazy" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 truncate text-sm font-medium text-ink-900">
                      {l.name}
                      {l.verdict === "save" && <span className="text-piltri-amber" aria-label="Saved">★</span>}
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
