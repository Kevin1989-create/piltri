"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ComponentType, type SVGProps } from "react";
import { cn } from "@/lib/cn";
import { HeartIcon, QuizIcon, TrophyIcon } from "@/components/ui/icons";

/** Icons by name: a server page can't hand components to a client one. */
const ICONS: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = { quiz: QuizIcon, trophy: TrophyIcon, heart: HeartIcon };

export interface Way {
  href: string;
  title: string;
  icon: string;
}

/** Copies of the ways side by side, so the turn never reaches an end. */
const COPIES = 5;
const MIDDLE = Math.floor(COPIES / 2);

/**
 * The home page's ways in on a phone, as a turning carousel (2026-12-03,
 * owner: "a 3d approach where at first only Leaderboards is accessible but
 * take a quiz and saved are suggested on the sides, like it was a sphere,
 * and I need to swipe right or left"). A row that snaps one card to the
 * middle; each card leans away and recedes the further it is from it. The
 * middle one opens; a side one, tapped, turns to the middle.
 *
 * A loop (2026-12-04, owner: "when on Saved, Leaderboards on the left and
 * the quiz on the right"): the ways are laid out several times over, and
 * once a turn settles away from the middle copy the row jumps back to the
 * same card in it - unseen, so it turns for ever both ways.
 */
export function WaysCarousel({ ways, start = 1 }: { ways: Way[]; start?: number }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<(HTMLAnchorElement | null)[]>([]);
  const n = ways.length;
  const [current, setCurrent] = useState(MIDDLE * n + start);

  const cards = Array.from({ length: COPIES * n }, (_, k) => ({ ...ways[k % n], k }));

  // Each card's lean, size and fade from its distance to the middle.
  const paint = () => {
    const row = rowRef.current;
    if (!row) return MIDDLE * n + start;
    const middle = row.scrollLeft + row.clientWidth / 2;
    let nearest = 0;
    let nearestDistance = Infinity;
    cardRefs.current.forEach((card, i) => {
      if (!card) return;
      const centre = card.offsetLeft + card.offsetWidth / 2;
      const d = Math.max(-1.6, Math.min(1.6, (centre - middle) / card.offsetWidth));
      const a = Math.abs(d);
      card.style.transform = `perspective(700px) rotateY(${-d * 38}deg) scale(${1 - Math.min(a, 1) * 0.2})`;
      card.style.opacity = String(1 - Math.min(a, 1.2) * 0.45);
      card.style.zIndex = String(10 - Math.round(a * 4));
      if (a < nearestDistance) {
        nearestDistance = a;
        nearest = i;
      }
    });
    setCurrent(nearest);
    return nearest;
  };

  const scrollFor = (i: number) => {
    const row = rowRef.current;
    const card = cardRefs.current[i];
    return row && card ? card.offsetLeft + card.offsetWidth / 2 - row.clientWidth / 2 : 0;
  };
  const centre = (i: number, smooth = true) => rowRef.current?.scrollTo({ left: scrollFor(i), behavior: smooth ? "smooth" : "auto" });

  useEffect(() => {
    centre(MIDDLE * n + start, false);
    paint();
    const row = rowRef.current;
    if (!row) return;
    let frame = 0;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(paint);
      // Once still, back to the same card in the middle copy.
      clearTimeout(settle);
      settle = setTimeout(() => {
        const at = paint();
        if (Math.floor(at / n) === MIDDLE) return;
        const same = MIDDLE * n + (at % n);
        row.scrollLeft += scrollFor(same) - scrollFor(at);
        paint();
      }, 140);
    };
    row.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settle);
      row.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="w-full">
      <div
        ref={rowRef}
        className="no-scrollbar relative -my-3 flex snap-x snap-mandatory items-center overflow-x-auto px-[calc(50%-19vw)] py-6 [mask-image:linear-gradient(to_right,transparent,black_14%,black_86%,transparent)] [scrollbar-width:none]"
        aria-label="Ways in - swipe for more"
      >
        {cards.map(({ href, title, icon, k }) => {
          const Icon = ICONS[icon] ?? QuizIcon;
          const front = k === current;
          const inMiddleCopy = Math.floor(k / n) === MIDDLE;
          return (
            <Link
              key={k}
              ref={(el) => {
                cardRefs.current[k] = el;
              }}
              href={href}
              tabIndex={inMiddleCopy ? 0 : -1}
              aria-hidden={inMiddleCopy ? undefined : true}
              onClick={(e) => {
                // A side card turns to the middle first.
                if (!front) {
                  e.preventDefault();
                  centre(k);
                }
              }}
              aria-current={front ? "true" : undefined}
              className={cn(
                "group relative flex w-[38vw] flex-shrink-0 snap-center flex-col items-center justify-center rounded-2xl border border-ink-900/[0.07] bg-surface px-2 py-[clamp(12px,2.2dvh,20px)] text-center",
                "shadow-[0_1px_2px_rgba(30,26,22,0.05),0_16px_34px_-18px_rgba(150,96,15,0.45)] outline-none will-change-transform",
                "-mx-[2.5vw] first:ml-0 last:mr-0 focus-visible:ring-2 focus-visible:ring-piltri-amber/40",
                front && "border-piltri-amber/30"
              )}
            >
              <span className={cn("flex h-[clamp(32px,4.8dvh,40px)] w-[clamp(32px,4.8dvh,40px)] items-center justify-center rounded-xl transition-colors", front ? "bg-piltri-amber text-white" : "bg-piltri-amber-tint text-piltri-amber")}>
                <Icon aria-hidden className="h-[18px] w-[18px]" />
              </span>
              <span className="mt-[clamp(6px,1.1dvh,10px)] block whitespace-nowrap text-[length:min(clamp(13px,2dvh,15px),3.8vw)] font-medium leading-tight text-ink-900">{title}</span>
            </Link>
          );
        })}
      </div>
      {/* Where you are in the turn. */}
      <div className="mt-1 flex justify-center gap-1.5" aria-hidden>
        {ways.map((w, i) => (
          <span key={w.href} className={cn("h-1.5 rounded-full transition-all duration-300", i === current % n ? "w-4 bg-piltri-amber" : "w-1.5 bg-ink-900/15")} />
        ))}
      </div>
    </div>
  );
}
