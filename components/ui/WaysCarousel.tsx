"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ComponentType, type SVGProps } from "react";
import { cn } from "@/lib/cn";
import { HeartIcon, QuizIcon, SwipeIcon, TrophyIcon } from "@/components/ui/icons";

/** Icons by name: a server page can't hand components to a client one. */
const ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = { quiz: QuizIcon, swipe: SwipeIcon, trophy: TrophyIcon, heart: HeartIcon };

export interface Way {
  href: string;
  title: string;
  icon: string;
}

/** From one card's centre to the next, as a share of a card's width -
 *  a card being --card-w wide: 38% of a phone's width, 200px at most
 *  (2026-12-07, owner: the carousel on the laptop too). */
const SPACING = 0.87;
/** A swipe this fast (cards per ms) turns one card even when short. */
const FLICK = 0.0006;
const TURN_MS = 380;

/** The position of card `i` relative to the front, wrapped into a ring of `total`. */
function wrap(d: number, total: number) {
  return ((((d + total / 2) % total) + total) % total) - total / 2;
}

/** A card at `d` cards from the front: leaning away, smaller, fainter. */
function look(d: number) {
  const a = Math.abs(d);
  // Fades as it turns away; gone before it wraps round.
  const fade = a <= 1.2 ? 1 - a * 0.45 : Math.max(0, 0.46 * (1 - (a - 1.2) / 0.6));
  return {
    transform: `translateX(calc(${(d * SPACING).toFixed(4)} * var(--card-w))) perspective(700px) rotateY(${(-Math.max(-1.6, Math.min(1.6, d)) * 38).toFixed(2)}deg) scale(${(1 - Math.min(a, 1) * 0.2).toFixed(3)})`,
    opacity: fade.toFixed(3),
    zIndex: String(20 - Math.round(a * 4)),
    visibility: fade <= 0 ? "hidden" : "visible",
  } as const;
}

/**
 * The home page's ways in on a phone, as a turning carousel (2026-12-03,
 * owner: "a 3d approach ... like it was a sphere, and I need to swipe right
 * or left"). The card in front opens; a side one, tapped, turns to the front.
 *
 * A ring, with no ends (2026-12-04, owner: "super fluid in continue ...
 * sometimes gets stuck after Saved"): no scrolling row - the finger turns
 * a single number, the ring's position, and every card is placed from it,
 * wrapped round. The ways are laid out twice, so the card that wraps from
 * one side to the other does it out of sight.
 */
export function WaysCarousel({ ways, start = 1 }: { ways: Way[]; start?: number }) {
  const n = ways.length;
  const copies = n < 5 ? 2 : 1;
  const total = n * copies;
  const cards = Array.from({ length: total }, (_, k) => ({ ...ways[k % n], k }));

  const ringRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const pos = useRef(start);
  const anim = useRef(0);
  const drag = useRef<{ x: number; y: number; pos: number; t: number; v: number; moved: boolean; id: number } | null>(null);
  const dragged = useRef(false);
  const [front, setFront] = useState(start);

  const spacing = () => (cardRefs.current[0]?.offsetWidth ?? 140) * SPACING;

  const paint = () => {
    const p = pos.current;
    cardRefs.current.forEach((card, i) => {
      if (!card) return;
      Object.assign(card.style, look(wrap(i - p, total)));
    });
    const f = (((Math.round(p) % total) + total) % total);
    setFront((old) => (old === f ? old : f));
  };

  const turnTo = (target: number) => {
    cancelAnimationFrame(anim.current);
    const from = pos.current;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / TURN_MS);
      const e = 1 - Math.pow(1 - t, 3);
      pos.current = from + (target - from) * e;
      paint();
      if (t < 1) anim.current = requestAnimationFrame(step);
      else {
        // Keep the number small; the ring looks the same.
        pos.current = target - total * Math.floor(target / total);
        paint();
      }
    };
    anim.current = requestAnimationFrame(step);
  };

  // To card `k` by the shortest way round.
  const turnToCard = (k: number) => turnTo(pos.current + wrap(k - pos.current, total));

  useEffect(() => {
    paint();
    const onResize = () => paint();
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(anim.current);
      window.removeEventListener("resize", onResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    cancelAnimationFrame(anim.current);
    drag.current = { x: e.clientX, y: e.clientY, pos: pos.current, t: performance.now(), v: 0, moved: false, id: e.pointerId };
    dragged.current = false;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x;
    if (!g.moved) {
      if (Math.abs(dx) < 6) return;
      g.moved = true;
      dragged.current = true;
      try {
        ringRef.current?.setPointerCapture(e.pointerId);
      } catch {
        // No pointer to hold: the turn still follows it.
      }
    }
    const now = performance.now();
    const next = g.pos - dx / spacing();
    const dt = Math.max(1, now - g.t);
    // Velocity, smoothed, in cards per ms.
    g.v = 0.7 * ((next - pos.current) / dt) + 0.3 * g.v;
    g.t = now;
    pos.current = next;
    paint();
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g || g.id !== e.pointerId) return;
    drag.current = null;
    if (!g.moved) return;
    const p = pos.current;
    let target = Math.round(p);
    // A quick flick turns at least one card its way.
    if (Math.abs(g.v) > FLICK && target === Math.round(g.pos)) target += Math.sign(g.v);
    // ... and never more than one card past where it started.
    target = Math.max(Math.round(g.pos) - 2, Math.min(Math.round(g.pos) + 2, target));
    turnTo(target);
  };

  // On a laptop, arrows either side as well (a mouse doesn't swipe).
  const arrow = "absolute top-1/2 z-30 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-ink-900/10 bg-surface/90 text-ink-700 shadow-[0_4px_14px_-6px_rgba(30,26,22,0.3)] backdrop-blur transition-colors hover:border-piltri-amber/50 hover:text-piltri-amber sm:flex";

  return (
    <div className="w-full">
      <div className="relative">
      <button type="button" aria-label="Previous" onClick={() => turnTo(Math.round(pos.current) - 1)} className={cn(arrow, "left-0")}>
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 4l-6 6 6 6" />
        </svg>
      </button>
      <button type="button" aria-label="Next" onClick={() => turnTo(Math.round(pos.current) + 1)} className={cn(arrow, "right-0")}>
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M8 4l6 6-6 6" />
        </svg>
      </button>
      <div
        ref={ringRef}
        role="group"
        aria-roledescription="carousel"
        aria-label="Ways in - swipe for more"
        tabIndex={-1}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") turnTo(Math.round(pos.current) - 1);
          if (e.key === "ArrowRight") turnTo(Math.round(pos.current) + 1);
        }}
        className="relative grid touch-pan-y select-none [--card-w:min(38vw,200px)] justify-items-center py-6 -my-3 [mask-image:linear-gradient(to_right,transparent,black_14%,black_86%,transparent)] [&>*]:[grid-area:1/1]"
      >
        {cards.map(({ href, title, icon, k }) => {
          const Icon = ICONS[icon] ?? QuizIcon;
          const isFront = k === front;
          return (
            <Link
              key={k}
              ref={(el) => {
                cardRefs.current[k] = el;
              }}
              href={href}
              style={look(wrap(k - pos.current, total))}
              draggable={false}
              tabIndex={isFront ? 0 : -1}
              aria-hidden={isFront ? undefined : true}
              aria-current={isFront ? "true" : undefined}
              onClick={(e) => {
                // A swipe is not a tap; a side card turns to the front first.
                if (dragged.current) {
                  e.preventDefault();
                  dragged.current = false;
                  return;
                }
                if (!isFront) {
                  e.preventDefault();
                  turnToCard(k);
                }
              }}
              className={cn(
                "group relative flex w-[var(--card-w)] cursor-pointer flex-col items-center justify-center rounded-2xl border border-ink-900/[0.07] bg-surface px-2 py-[clamp(12px,2.2dvh,20px)] text-center",
                "shadow-[0_1px_2px_rgba(30,26,22,0.05),0_16px_34px_-18px_rgba(150,96,15,0.45)] outline-none will-change-transform [-webkit-tap-highlight-color:transparent]",
                "focus-visible:ring-2 focus-visible:ring-piltri-amber/40",
                isFront && "border-piltri-amber/30"
              )}
            >
              <span className={cn("flex h-[clamp(32px,4.8dvh,40px)] w-[clamp(32px,4.8dvh,40px)] items-center justify-center rounded-xl transition-colors duration-300", isFront ? "bg-piltri-amber text-white" : "bg-piltri-amber-tint text-piltri-amber")}>
                <Icon aria-hidden className="h-[18px] w-[18px]" />
              </span>
              <span className="mt-[clamp(6px,1.1dvh,10px)] block whitespace-nowrap text-[length:min(clamp(13px,2dvh,15px),3.8vw)] font-medium leading-tight text-ink-900">{title}</span>
            </Link>
          );
        })}
      </div>
      </div>
      {/* Where you are in the turn; each dot turns to its way. */}
      <div className="mt-1 flex justify-center gap-1.5">
        {ways.map((w, i) => (
          <button
            key={w.href}
            type="button"
            aria-label={`Show ${w.title}`}
            onClick={() => turnToCard(i + n * Math.round((front - i) / n))}
            className={cn("h-1.5 rounded-full transition-all duration-300", i === front % n ? "w-4 bg-piltri-amber" : "w-1.5 bg-ink-900/15")}
          />
        ))}
      </div>
    </div>
  );
}
