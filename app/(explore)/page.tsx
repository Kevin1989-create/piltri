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
  { href: "/quiz", title: "Take the quiz", text: "Eight silly questions, your best matches.", short: "Eight silly questions, your best matches.", Icon: QuizIcon, wide: true },
  { href: searchUrl(), title: "Advanced search", text: "Filter by region, size, climate, what's near.", short: "Filter by anything", Icon: FilterIcon },
  { href: leaderboardsUrl(), title: "Leaderboards", text: "The best places, fourteen ways.", short: "The best, 14 ways", Icon: TrophyIcon },
  { href: savedUrl(), title: "Saved", text: "The places you keep an eye on.", short: "Places you follow", Icon: HeartIcon },
  { href: SETTINGS_URL, title: "Settings", text: "Your score weights and units.", short: "Weights and units", Icon: CogIcon },
];

export default function ExploreLandingPage() {
  const places = manifest.cityCount.toLocaleString("en-GB");
  return (
    <main className="relative h-dvh overflow-hidden flex flex-col bg-surface-muted">
      <NavBar />
      {/* Contour lines behind the title, top right (2026-11-28). */}
      <ContourBackdrop className="pointer-events-none absolute right-0 top-14 h-[360px] w-full max-w-[720px] text-piltri-amber/50 sm:h-[480px] lg:top-16 lg:h-[560px] lg:max-w-[900px]" />

      <div
        className={cn(
          "relative flex-1 min-h-0 w-full mx-auto flex flex-col lg:justify-center pt-6 pb-4 sm:pt-10 sm:pb-8 lg:pb-16",
          "[@media(max-height:700px)]:pt-3 [@media(max-height:700px)]:pb-2",
          PAGE_WIDTH,
          PAGE_GUTTER
        )}
      >
        <div
          className={cn(
            "flex-1 grid content-between gap-5 sm:gap-7 [grid-template-areas:'intro'_'ways'_'picks']",
            "lg:flex-none lg:content-normal lg:grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:[grid-template-areas:'intro_ways'_'picks_ways'] lg:gap-x-16 lg:gap-y-5",
            "[@media(max-height:700px)]:gap-5 [@media(max-height:640px)]:gap-3.5"
          )}
        >
          <section className="[grid-area:intro] min-w-0">
            <h1
              className={cn(
                "font-serif text-[46px] leading-[1] tracking-[-0.015em] sm:text-6xl xl:text-7xl text-ink-900",
                "[@media(max-height:700px)]:text-[38px] [@media(max-height:700px)]:sm:text-5xl [@media(max-height:640px)]:text-[32px]"
              )}
            >
              Find your Piltri.
            </h1>
            {/* 2026-11-22, owner: "To move we need sparks, love, passions...
             *  and also facts". The same on phones (2026-11-28, owner). */}
            <p className={cn("mt-3 sm:mt-5 max-w-xl text-[15px] sm:text-lg text-ink-700 leading-snug sm:leading-relaxed", "[@media(max-height:700px)]:mt-2 [@media(max-height:700px)]:sm:text-base [@media(max-height:640px)]:text-[13.5px]")}>
              Every move starts with a spark - a love, a passion, a dream of somewhere new. Piltri brings what makes it last: the facts.
              Every town on Earth, scored on safety, economy, environment and quality of life.
            </p>
            <div className={cn("mt-5 sm:mt-8 max-w-xl", "[@media(max-height:700px)]:mt-4")}>
              <SearchBar autoFocus variant="hero" placeholder="Search for a place you will call home…" />
              <p className="mt-2.5 text-[13px] text-ink-500">{places} towns and cities, free and open data.</p>
            </div>
          </section>

          {/* The five ways in - quiet beside the search. */}
          <section aria-labelledby="ways-in" className="[grid-area:ways] lg:pt-2">
            <h2 id="ways-in" className="text-sm text-ink-500 [@media(max-height:640px)]:sr-only">
              Or start with
            </h2>
            {/* Phones: small cards, a name and an icon - between the
             *  laptop's cards and pills (2026-11-28, owner: "an in between"). */}
            <ul className="mt-2.5 grid grid-cols-2 gap-2 sm:hidden [@media(max-height:640px)]:mt-0">
              {WAYS_IN.map(({ href, title, short, Icon, wide }) => (
                <li key={href} className={cn("min-w-0", wide && "col-span-2")}>
                  <Link
                    href={href}
                    className="flex h-full items-center gap-2.5 rounded-2xl border border-ink-900/[0.07] bg-surface/90 px-3 py-2.5 shadow-[0_1px_2px_rgba(30,26,22,0.04)] backdrop-blur-sm outline-none transition-colors active:bg-piltri-amber-tint focus-visible:ring-2 focus-visible:ring-piltri-amber/40"
                  >
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-piltri-amber-tint text-piltri-amber">
                      <Icon aria-hidden className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[14.5px] font-medium leading-tight text-ink-900">{title}</span>
                      <span className="mt-0.5 block truncate text-xs text-ink-500 [@media(max-height:640px)]:hidden">{short}</span>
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
           *  out at the edge, rather than wrap. */}
          <div className="[grid-area:picks] min-w-0 flex items-center gap-3 lg:self-start">
            <span className="flex-shrink-0 text-sm text-ink-500">Today, let&apos;s try</span>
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
