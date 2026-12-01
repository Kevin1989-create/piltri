import Link from "next/link";
import type { ComponentType, SVGProps } from "react";
import { NavBar } from "@/components/ui/NavBar";
import { SearchBar } from "@/components/ui/SearchBar";
import { DailyPicks } from "@/components/ui/DailyPicks";
import { ContourBackdrop } from "@/components/ui/ContourBackdrop";
import { PAGE_GUTTER, PAGE_WIDTH } from "@/components/ui/PageShell";
import { CogIcon, FilterIcon, HeartIcon, QuizIcon, TrophyIcon } from "@/components/ui/icons";
import { manifest } from "@/lib/dataset/files";
import { leaderboardsUrl, savedUrl, searchUrl, SETTINGS_URL, sourcesUrl } from "@/lib/urls";
import { cn } from "@/lib/cn";

/** Home (2026-11-28 redesign, owner: "looks cheap ... has to be awesome,
 *  slick, and the search bar is the main function really"). One element
 *  is loud - the search: large, white, lifted, with its own button. The
 *  rest is quiet: the name and the promise above it, the ways in as light
 *  tiles, today's places on one line.
 *
 *  Exactly one screen, never a scroll (2026-11-21/22, owner): the page is
 *  the screen's height and tightens on short screens (the max-height
 *  steps). On a phone everything sits in the middle of the screen: the
 *  name, the search, the ways in as small cards, today's places; on a laptop the
 *  intro, search and today's places on the left, the ways in on the right. */

/** `short`: what it is in a phone card's one line. */
const WAYS_IN: { href: string; title: string; text: string; short: string; Icon: ComponentType<SVGProps<SVGSVGElement>>; wide?: boolean }[] = [
  // Advanced search is the filters button beside the search (2026-12-01, owner).
  { href: "/quiz", title: "Take the quiz", text: "Eight silly questions, your best matches.", short: "8 silly questions", Icon: QuizIcon },
  { href: leaderboardsUrl(), title: "Leaderboards", text: "The best places, fourteen ways.", short: "The best, 14 ways", Icon: TrophyIcon },
  { href: savedUrl(), title: "Saved", text: "The places you keep an eye on.", short: "Places you follow", Icon: HeartIcon },
  { href: SETTINGS_URL, title: "Settings", text: "Your score weights and units.", short: "Weights and units", Icon: CogIcon },
];

export default function ExploreLandingPage() {
  const places = manifest.cityCount.toLocaleString("en-GB");
  // Pinned to the screen: the page never scrolls (2026-11-28, owner: "page
  // must be stuck"). On phones every size below follows the screen's height
  // (dvh), so it fills a tall phone and still fits a short one.
  return (
    <main className="fixed inset-0 overflow-hidden overscroll-none flex flex-col bg-surface-muted">
      {/* Above the contour lines: they never draw over the white bar. */}
      <div className="relative z-10">
        <NavBar />
      </div>
      {/* Contour lines behind the title, top right (2026-11-28). */}
      <ContourBackdrop className="pointer-events-none absolute right-0 top-14 h-[360px] w-full max-w-[720px] text-piltri-amber/50 sm:h-[480px] lg:top-16 lg:h-[560px] lg:max-w-[900px]" />

      <div
        className={cn(
          "relative flex-1 min-h-0 w-full mx-auto flex flex-col lg:justify-center pt-[clamp(12px,3dvh,32px)] pb-[clamp(12px,2.4dvh,24px)] sm:pt-10 sm:pb-8 lg:pb-16",
          "[@media(max-height:700px)]:sm:pt-3 [@media(max-height:700px)]:sm:pb-2",
          PAGE_WIDTH,
          PAGE_GUTTER
        )}
      >
        <div
          className={cn(
            "flex-1 grid content-between max-sm:content-stretch max-sm:grid-rows-[auto_auto_1fr] gap-[clamp(12px,2.4dvh,26px)] sm:gap-7 [grid-template-areas:'intro'_'picks'_'ways']",
            "lg:flex-none lg:content-normal lg:grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:[grid-template-areas:'intro_ways'_'picks_ways'] lg:gap-x-16 lg:gap-y-5",
            "[@media(max-height:700px)]:sm:gap-5"
          )}
        >
          <section className="[grid-area:intro] min-w-0">
            <h1
              className={cn(
                // Optical alignment (measured 2026-11-28): the upright strokes of
                // the title's "F" (0.1035em in) and the intro's "E" (0.099em)
                // sit on the search box's left edge; the F's foot serif hangs
                // just outside it, as in print.
                "-ml-[0.1035em] font-serif text-[length:clamp(32px,6.8dvh,56px)] leading-[1] tracking-[-0.015em] sm:text-6xl xl:text-7xl text-ink-900",
                "[@media(max-height:700px)]:sm:text-5xl"
              )}
            >
              Find your <br className="sm:hidden" />Piltri.
            </h1>
            {/* 2026-11-22, owner: "To move we need sparks, love, passions...
             *  and also facts". The same on phones (2026-11-28, owner). */}
            <p className={cn("-ml-[0.099em] mt-[clamp(6px,1.5dvh,16px)] sm:mt-5 max-w-xl text-[length:min(clamp(13px,2.2dvh,17px),4.3vw)] sm:text-lg text-ink-700 leading-snug sm:leading-relaxed", "[@media(max-height:700px)]:sm:mt-2 [@media(max-height:700px)]:sm:text-base")}>
              Every move starts with a spark - a love, a passion, a dream of somewhere new. Piltri brings what makes it last: the facts.
              Every town on Earth, scored on safety, economy, environment and quality of life.
            </p>
            <div className={cn("mt-[clamp(12px,2.6dvh,28px)] sm:mt-8 max-w-xl", "[@media(max-height:700px)]:sm:mt-4")}>
              {/* The search, and beside it the filters - Advanced search
               *  (2026-12-01, owner: "a visible logo filters"). */}
              <div className="flex items-stretch gap-2 sm:gap-3">
                <SearchBar autoFocus variant="hero" placeholder="Search for a place you will call home…" phonePlaceholder="A place to call home…" className="min-w-0 flex-1" />
                <Link
                  href={searchUrl()}
                  aria-label="Advanced search: filter by region, size, climate, what's near"
                  title="Advanced search"
                  className="group flex w-[clamp(50px,8.4dvh,68px)] flex-shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl border border-ink-900/[0.16] bg-surface text-piltri-amber shadow-[0_1px_2px_rgba(30,26,22,0.06),0_14px_36px_-12px_rgba(150,96,15,0.35)] outline-none transition-colors hover:border-piltri-amber/60 hover:bg-piltri-amber-tint focus-visible:ring-2 focus-visible:ring-piltri-amber/40 sm:w-16"
                >
                  <FilterIcon aria-hidden className="h-5 w-5 sm:h-6 sm:w-6" />
                  <span className="text-[10px] font-medium leading-none text-ink-700">Filters</span>
                </Link>
              </div>
              <p className="mt-[clamp(6px,1.2dvh,12px)] text-[length:clamp(12px,1.9dvh,14px)] [@media(max-height:760px)_and_(max-width:639px)]:hidden sm:mt-2.5 sm:text-[13px] text-ink-500">{places} towns and cities, free and open data.</p>
            </div>
          </section>

          {/* The five ways in - quiet beside the search. */}
          <section aria-labelledby="ways-in" className="[grid-area:ways] max-sm:flex max-sm:flex-col lg:pt-2">
            <h2 id="ways-in" className="text-[length:clamp(12.5px,2dvh,15px)] sm:text-sm text-ink-500 [@media(max-height:600px)]:sr-only">
              Or start with
            </h2>
            {/* Phones: small cards, a name and an icon - between the
             *  laptop's cards and pills (2026-11-28, owner: "an in between").
             *  They take what height is left, so the gaps stay even on a
             *  tall phone (2026-11-29, owner: "super smoothly"). */}
            <ul className="mt-[clamp(6px,1.2dvh,12px)] grid flex-1 auto-rows-fr grid-cols-2 gap-[clamp(6px,1.3dvh,12px)] sm:hidden [@media(max-height:600px)]:mt-0">
              {WAYS_IN.map(({ href, title, short, Icon, wide }) => (
                <li key={href} className={cn("min-w-0", wide && "col-span-2")}>
                  <Link
                    href={href}
                    className="flex h-full items-center gap-1.5 rounded-2xl border border-ink-900/[0.07] bg-surface/90 px-2.5 py-[clamp(6px,1.4dvh,16px)] shadow-[0_1px_2px_rgba(30,26,22,0.04)] backdrop-blur-sm outline-none transition-colors active:bg-piltri-amber-tint focus-visible:ring-2 focus-visible:ring-piltri-amber/40"
                  >
                    <span className="flex h-[clamp(28px,4.2dvh,32px)] w-[clamp(28px,4.2dvh,32px)] flex-shrink-0 items-center justify-center rounded-xl bg-piltri-amber-tint text-piltri-amber">
                      <Icon aria-hidden className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0">
                      <span className="block whitespace-nowrap text-[length:min(clamp(13px,2.1dvh,15px),3.6vw)] font-medium leading-tight text-ink-900">{title}</span>
                      <span className="mt-0.5 block truncate text-[length:min(clamp(11.5px,1.8dvh,13px),3.4vw)] text-ink-500 [@media(max-height:620px)]:hidden">{short}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <ul className="mt-3 hidden sm:grid grid-cols-2 gap-3">
              {WAYS_IN.map(({ href, title, text, Icon, wide }) => (
                <li key={href} className={cn(wide && "col-span-2")}>
                  <Link
                    href={href}
                    className={cn(
                      "group flex h-full items-start gap-3 rounded-xl border border-ink-900/[0.08] bg-surface p-4",
                      "[@media(max-height:700px)]:sm:p-3",
                      "outline-none transition-[border-color,box-shadow] duration-150",
                      "hover:border-piltri-amber/40 hover:shadow-[0_8px_24px_-10px_rgba(150,96,15,0.3)] focus-visible:border-piltri-amber focus-visible:ring-2 focus-visible:ring-piltri-amber/30"
                    )}
                  >
                    <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-piltri-amber-tint text-piltri-amber transition-colors group-hover:bg-piltri-amber group-hover:text-white">
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-base font-medium leading-tight text-ink-900">{title}</span>
                      <span
                        className={cn(
                          "mt-0.5 block text-[13px] leading-snug text-ink-500",
                          // Unless the screen is short.
                          "[@media(max-height:600px)]:hidden"
                        )}
                      >
                        {text}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>

          {/* Today's places: always one line - it scrolls sideways, fading
           *  out at the edge, rather than wrap. On a phone, under the search,
           *  above the ways in (2026-11-29, owner). */}
          <div className="[grid-area:picks] min-w-0 flex items-center gap-3 lg:self-start">
            <span className="flex-shrink-0 text-[length:clamp(12.5px,2dvh,15px)] sm:text-sm text-ink-500">Today, let&apos;s try</span>
            <div className="no-scrollbar min-w-0 flex flex-nowrap gap-1.5 overflow-x-auto pr-6 [mask-image:linear-gradient(to_right,black_85%,transparent)]">
              <DailyPicks chipClassName="flex-shrink-0 whitespace-nowrap rounded-full border border-ink-900/10 bg-surface px-3 py-1 text-[13px] text-ink-900 transition-colors hover:border-piltri-amber hover:text-piltri-amber-dark" />
            </div>
          </div>
        </div>
      </div>

      <footer className={cn("flex-shrink-0 w-full mx-auto pb-3 sm:pb-5 flex flex-wrap items-center justify-end gap-2 text-[11px] text-ink-500", PAGE_WIDTH, PAGE_GUTTER)}>
        {/* The sources are on Data & Sources (2026-11-21, owner). */}
        <span className="flex gap-4">
          <Link href={sourcesUrl()} className="hover:text-ink-900">
            Data &amp; Sources
          </Link>
          <Link href="/privacy" className="hover:text-ink-900">
            Privacy
          </Link>
        </span>
      </footer>
    </main>
  );
}
