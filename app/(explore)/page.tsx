import Link from "next/link";
import type { ComponentType, SVGProps } from "react";
import { NavBar } from "@/components/ui/NavBar";
import { SearchBar } from "@/components/ui/SearchBar";
import { DailyPicks } from "@/components/ui/DailyPicks";
import { WaysCarousel } from "@/components/ui/WaysCarousel";
import { ContourBackdrop } from "@/components/ui/ContourBackdrop";
import { PAGE_GUTTER, PAGE_WIDTH } from "@/components/ui/PageShell";
import { FilterIcon, HeartIcon, QuizIcon, TrophyIcon } from "@/components/ui/icons";
import { manifest } from "@/lib/dataset/files";
import { leaderboardsUrl, savedUrl, searchUrl, SETTINGS_URL, sourcesUrl } from "@/lib/urls";
import { cn } from "@/lib/cn";

/** Home (2026-11-28 redesign, owner: "looks cheap ... has to be awesome,
 *  slick, and the search bar is the main function really"). One element
 *  is loud - the search: large, white, lifted, with its own button and the
 *  filters beside it. The rest is quiet.
 *
 *  Centred (2026-12-01, owner: "have the approach centered, with the 3
 *  boxes centered below the 'Today, let's try'"): the name, the promise,
 *  the search, today's places, then the three ways in side by side, each
 *  centred inside - on a phone as on a laptop. Settings is in the footer,
 *  beside Data & Sources.
 *
 *  Exactly one screen, never a scroll (2026-11-21/22, owner): the page is
 *  the screen's height; on phones every size follows the screen's height
 *  (dvh), so it fills a tall phone and still fits a short one. */

const WAYS_IN: { href: string; title: string; text: string; icon: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { href: "/quiz", title: "Take a quiz", text: "Eight silly questions, your best matches.", icon: "quiz", Icon: QuizIcon },
  { href: leaderboardsUrl(), title: "Leaderboards", text: "The best places, fourteen ways.", icon: "trophy", Icon: TrophyIcon },
  { href: savedUrl(), title: "Saved", text: "The places you keep an eye on.", icon: "heart", Icon: HeartIcon },
];

export default function ExploreLandingPage() {
  return (
    <main className="fixed inset-0 overflow-hidden overscroll-none flex flex-col bg-surface-muted">
      {/* Above the contour lines: they never draw over the white bar. */}
      {/* On phones the bar lies over the page's top (its height varies
       *  with the width), so the search's place is measured from the top of
       *  the screen. */}
      <div className="relative z-10 max-sm:absolute max-sm:inset-x-0 max-sm:top-0">
        <NavBar />
      </div>
      {/* Contour lines either side of the title - two different hills, a
       *  frame for a centred page (2026-12-01). */}
      <ContourBackdrop className="pointer-events-none absolute right-0 top-14 h-[300px] w-1/2 max-w-[640px] text-piltri-amber/40 sm:h-[460px] lg:top-16 lg:h-[560px]" />
      <ContourBackdrop variant="left" className="pointer-events-none absolute left-0 top-24 h-[300px] w-1/2 max-w-[600px] text-piltri-amber/35 sm:h-[440px] lg:top-28 lg:h-[520px]" />
      {/* A soft light behind the search. */}
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-[38%] h-[420px] w-[min(900px,120vw)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.9),rgba(255,255,255,0))]" />

      <div
        className={cn(
          "relative flex-1 min-h-0 w-full mx-auto flex flex-col pb-[clamp(12px,2.4dvh,24px)] sm:justify-center sm:pt-6 sm:pb-6",
          PAGE_WIDTH,
          PAGE_GUTTER
        )}
      >
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center text-center sm:flex-none">
          {/* The hero - the name, the promise, the search - first: on a phone
           *  it takes the room left by the places and ways in below, and sits
           *  in its middle (2026-12-02, owner: "Find your Piltri, intro +
           *  search bar and filter as priority"). */}
          <section className="w-full">
            {/* Phones: the search exactly in the middle of the screen
             *  (2026-12-02, owner) - the name, the quote and the facts fill
             *  the space above it, down to it: half the screen, less the
             *  search's margin and half its height. */}
            <div className="max-sm:flex max-sm:min-h-[calc(50dvh-clamp(16px,3.2dvh,32px)-clamp(25px,4.2dvh,34px))] max-sm:flex-col max-sm:justify-end">
            <h1
              className={cn(
                "font-serif text-[length:min(clamp(34px,6.9dvh,62px),12.8vw)] leading-[0.98] tracking-[-0.015em] text-ink-900 sm:text-6xl xl:text-7xl",
                "[@media(max-height:700px)]:sm:text-5xl"
              )}
            >
              {/* Coloured as the logo: "Pil" ink, "tri" amber (2026-12-01, owner). */}
              Find your Pil<span className="text-piltri-amber">tri.</span>
            </h1>
            {/* The spark, as a quote (2026-12-02, owner: "a quote style? Or
             *  italic? ... surprise me") - the serif's italic, amber marks -
             *  then the facts in plain type, the number first. */}
            <blockquote
              className={cn(
                "mx-auto mt-[clamp(10px,2.2dvh,24px)] max-w-xl text-balance font-serif text-[length:min(clamp(14.5px,2.4dvh,21px),4.8vw)] italic leading-snug text-ink-700 sm:mt-6 sm:text-[22px]",
                "[@media(max-height:700px)]:sm:mt-3 [@media(max-height:700px)]:sm:text-lg"
              )}
            >
              <span aria-hidden className="mr-0.5 not-italic text-piltri-amber">“</span>
              Every move starts with a spark – a love, a passion, a dream of somewhere new. Piltri helps you find where it can last.
              <span aria-hidden className="ml-0.5 not-italic text-piltri-amber">”</span>
            </blockquote>
            <p
              className={cn(
                "mx-auto mt-[clamp(8px,1.5dvh,14px)] max-w-xl text-balance text-[length:min(clamp(11.5px,1.7dvh,13px),3.3vw)] leading-snug text-ink-500 sm:mt-3 sm:text-[13px]",
                "[@media(max-height:700px)]:sm:mt-2"
              )}
            >
              {/* The number in place of "Every town" (2026-12-02, owner). */}
              <strong className="font-semibold text-ink-900 tabular-nums">{manifest.cityCount.toLocaleString("en-GB")}</strong> towns and cities, scored on{" "}
              <strong className="font-semibold text-ink-900">Safety</strong>, <strong className="font-semibold text-ink-900">Economy</strong>,{" "}
              <strong className="font-semibold text-ink-900">Environment</strong> and <strong className="font-semibold text-ink-900">Quality of Life</strong>.
            </p>
            </div>
            <div className={cn("mt-[clamp(16px,3.2dvh,32px)] w-full text-left sm:mt-8", "[@media(max-height:700px)]:sm:mt-5")}>
              {/* The search, and beside it the filters - Advanced search
               *  (2026-12-01, owner: "a visible logo filters"). */}
              <div className="flex items-stretch gap-2 sm:gap-3">
                <SearchBar autoFocus variant="hero" placeholder="Search for a place you will call home…" phonePlaceholder="A place to call home…" className="min-w-0 flex-1" />
                <Link
                  href={searchUrl()}
                  aria-label="Advanced search: filter by region, size, climate, what's near"
                  title="Advanced search"
                  className="flex w-[clamp(50px,8.4dvh,68px)] flex-shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl border border-ink-900/[0.16] bg-surface text-piltri-amber shadow-[0_1px_2px_rgba(30,26,22,0.06),0_14px_36px_-12px_rgba(150,96,15,0.35)] outline-none transition-colors hover:border-piltri-amber/60 hover:bg-piltri-amber-tint focus-visible:ring-2 focus-visible:ring-piltri-amber/40 sm:w-16"
                >
                  <FilterIcon aria-hidden className="h-5 w-5 sm:h-6 sm:w-6" />
                  <span className="text-[10px] font-medium leading-none text-ink-700">Filters</span>
                </Link>
              </div>
            </div>
            {/* Today's places: one line, centred exactly (2026-12-02, owner:
             *  "to the perfection") - the label and as many places as fit;
             *  the line is one chip high, so the ones that would wrap stay
             *  out of sight. */}
            <div className="mt-[clamp(14px,2.6dvh,22px)] flex h-[30px] w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-6 overflow-hidden sm:mt-8 [@media(max-height:700px)]:sm:mt-5">
              <span className="mr-1.5 whitespace-nowrap text-[length:clamp(12.5px,2dvh,15px)] text-ink-500 sm:text-sm">Today, let&apos;s try</span>
              <DailyPicks chipClassName="whitespace-nowrap rounded-full border border-ink-900/10 bg-surface px-3 py-1 text-[13px] leading-5 text-ink-900 transition-colors hover:border-piltri-amber hover:text-piltri-amber-dark" />
            </div>
          </section>

          {/* Below: the ways in - on a phone, in the middle of the room left
           *  between today's places and the footer (2026-12-03, owner). */}
          <div className="flex w-full flex-col items-center justify-center max-sm:flex-1 sm:mt-7 [@media(max-height:700px)]:sm:mt-5">

            {/* The three ways in, side by side, centred inside. */}
            <nav aria-label="Ways in" className="w-full sm:max-w-md">
            {/* Phones: a turning carousel, Leaderboards in front (2026-12-03, owner). */}
            <div className="sm:hidden">
              <WaysCarousel ways={WAYS_IN.map(({ href, title, icon }) => ({ href, title, icon }))} start={1} />
            </div>
            <ul className="hidden sm:grid grid-cols-3 gap-[clamp(8px,1.4dvh,14px)] sm:gap-4">
              {WAYS_IN.map(({ href, title, text, Icon }) => (
                <li key={href} className="min-w-0">
                  <Link
                    href={href}
                    className={cn(
                      "group flex h-full flex-col items-center justify-start rounded-2xl border border-ink-900/[0.07] bg-surface/90 px-1.5 py-[clamp(8px,1.5dvh,14px)] text-center shadow-[0_1px_2px_rgba(30,26,22,0.04),0_10px_30px_-18px_rgba(150,96,15,0.35)] backdrop-blur-sm",
                      "outline-none transition-[border-color,box-shadow,transform] duration-200 sm:px-2.5 sm:py-3",
                      "hover:-translate-y-0.5 hover:border-piltri-amber/40 hover:shadow-[0_14px_34px_-14px_rgba(150,96,15,0.4)] active:bg-piltri-amber-tint focus-visible:ring-2 focus-visible:ring-piltri-amber/40",
                      "[@media(max-height:700px)]:sm:py-3"
                    )}
                  >
                    <span className="flex h-[clamp(26px,3.9dvh,32px)] w-[clamp(26px,3.9dvh,32px)] items-center justify-center rounded-lg bg-piltri-amber-tint text-piltri-amber transition-colors group-hover:bg-piltri-amber group-hover:text-white sm:h-8 sm:w-8">
                      <Icon aria-hidden className="h-4 w-4" />
                    </span>
                    <span className="mt-[clamp(5px,1dvh,9px)] block whitespace-nowrap text-[length:min(clamp(12.5px,1.9dvh,14px),3.5vw)] font-medium leading-tight text-ink-900 sm:mt-1.5 sm:text-sm">{title}</span>
                    <span className="mt-0.5 hidden min-h-[2.75em] text-[11.5px] leading-snug text-ink-500 sm:block [@media(max-height:640px)]:sm:hidden">{text}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          </div>
        </div>
      </div>

      <footer className={cn("relative flex-shrink-0 w-full mx-auto pb-3 sm:pb-5 flex flex-col items-center gap-1 text-[11px] text-ink-500", PAGE_WIDTH, PAGE_GUTTER)}>
        {/* The sources are on Data & Sources (2026-11-21, owner); Settings
         *  beside them (2026-12-01, owner); the count is on the results page
         *  now (2026-12-02, owner). */}
        <span className="flex items-center justify-center gap-4">
          <Link href={sourcesUrl()} className="hover:text-ink-900">
            Data &amp; Sources
          </Link>
          <Link href={SETTINGS_URL} className="hover:text-ink-900">
            Settings
          </Link>
          <Link href="/privacy" className="hover:text-ink-900">
            Privacy
          </Link>
        </span>
      </footer>
    </main>
  );
}
