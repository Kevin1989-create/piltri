import Link from "next/link";
import type { ComponentType, SVGProps } from "react";
import { NavBar } from "@/components/ui/NavBar";
import { SearchBar } from "@/components/ui/SearchBar";
import { DailyPicks } from "@/components/ui/DailyPicks";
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

const WAYS_IN: { href: string; title: string; text: string; short: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { href: "/quiz", title: "Take the quiz", text: "Eight silly questions, your best matches.", short: "8 silly questions", Icon: QuizIcon },
  { href: leaderboardsUrl(), title: "Leaderboards", text: "The best places, fourteen ways.", short: "The best, 14 ways", Icon: TrophyIcon },
  { href: savedUrl(), title: "Saved", text: "The places you keep an eye on.", short: "Places you follow", Icon: HeartIcon },
];

export default function ExploreLandingPage() {
  const places = manifest.cityCount.toLocaleString("en-GB");
  return (
    <main className="fixed inset-0 overflow-hidden overscroll-none flex flex-col bg-surface-muted">
      {/* Above the contour lines: they never draw over the white bar. */}
      <div className="relative z-10">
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
          "relative flex-1 min-h-0 w-full mx-auto flex flex-col pt-[clamp(14px,3.2dvh,36px)] pb-[clamp(12px,2.4dvh,24px)] sm:justify-center sm:pt-6 sm:pb-6",
          PAGE_WIDTH,
          PAGE_GUTTER
        )}
      >
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-evenly text-center sm:flex-none sm:justify-start">
          <section className="w-full">
            <h1
              className={cn(
                "font-serif text-[length:clamp(34px,7dvh,58px)] leading-[1] tracking-[-0.015em] text-ink-900 sm:text-6xl xl:text-7xl",
                "[@media(max-height:700px)]:sm:text-5xl"
              )}
            >
              {/* Coloured as the logo: "Pil" ink, "tri" amber (2026-12-01, owner). */}
              Find your Pil<span className="text-piltri-amber">tri.</span>
            </h1>
            {/* 2026-11-22, owner: "To move we need sparks, love, passions...
             *  and also facts". */}
            <p
              className={cn(
                "mx-auto mt-[clamp(8px,1.8dvh,20px)] max-w-xl text-balance text-[length:min(clamp(13px,2.15dvh,17px),4.2vw)] leading-snug text-ink-700 sm:mt-5 sm:text-lg sm:leading-relaxed",
                "[@media(max-height:700px)]:sm:mt-3 [@media(max-height:700px)]:sm:text-base"
              )}
            >
              Every move starts with a spark - a love, a passion, a dream of somewhere new. Piltri brings what makes it last: the facts.
              Every town on Earth, scored on <strong className="font-semibold text-ink-900">Safety</strong>, <strong className="font-semibold text-ink-900">Economy</strong>, <strong className="font-semibold text-ink-900">Environment</strong> and <strong className="font-semibold text-ink-900">Quality of Life</strong>.
            </p>
            <div className={cn("mt-[clamp(14px,3dvh,32px)] w-full text-left sm:mt-8", "[@media(max-height:700px)]:sm:mt-5")}>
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
          </section>

          {/* Today's places: centred on one line - it scrolls sideways
           *  when longer than the screen, rather than wrap. */}
          <div className="flex w-full min-w-0 items-center justify-center gap-3 sm:mt-9 [@media(max-height:700px)]:sm:mt-6">
            <span className="flex-shrink-0 text-[length:clamp(12.5px,2dvh,15px)] text-ink-500 sm:text-sm">Today, let&apos;s try</span>
            <div className="no-scrollbar min-w-0 overflow-x-auto [mask-image:linear-gradient(to_right,black_88%,transparent)]">
              <div className="flex w-max flex-nowrap gap-1.5 pr-6">
                <DailyPicks chipClassName="flex-shrink-0 whitespace-nowrap rounded-full border border-ink-900/10 bg-surface px-3 py-1 text-[13px] text-ink-900 transition-colors hover:border-piltri-amber hover:text-piltri-amber-dark" />
              </div>
            </div>
          </div>

          {/* The three ways in, side by side, centred inside. On a phone they
           *  take the height that's left, so the page fills the screen. */}
          <nav aria-label="Ways in" className="w-full max-w-[20rem] sm:mt-7 sm:max-w-md [@media(max-height:700px)]:sm:mt-5">
            <ul className="grid grid-cols-3 gap-[clamp(8px,1.4dvh,14px)] sm:gap-4">
              {WAYS_IN.map(({ href, title, text, short, Icon }) => (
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
                    <span className="mt-1 block min-h-[2.5em] text-[length:min(clamp(10.5px,1.6dvh,12px),3vw)] leading-[1.25] text-ink-500 sm:hidden [@media(max-height:640px)]:hidden">{short}</span>
                    <span className="mt-0.5 hidden min-h-[2.75em] text-[11.5px] leading-snug text-ink-500 sm:block [@media(max-height:640px)]:sm:hidden">{text}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>

      <footer className={cn("relative flex-shrink-0 w-full mx-auto pb-3 sm:pb-5 flex items-center justify-center text-[11px] text-ink-500", PAGE_WIDTH, PAGE_GUTTER)}>
        {/* The sources are on Data & Sources (2026-11-21, owner); Settings
         *  beside them (2026-12-01, owner). */}
        <span className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          {/* The count, small, beside the links (2026-12-01, owner: it took
           *  too much room under the search). */}
          <span className="w-full text-center italic text-ink-300 sm:w-auto">{places} towns and cities, free and open data</span>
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
