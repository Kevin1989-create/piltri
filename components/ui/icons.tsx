import { SVGProps } from "react";

/** Minimal, dependency-free line icon set — matches the "book cover, not dashboard" tone. */

export function ChevronDown(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} {...props}>
      <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PlusIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} {...props}>
      <path d="M12 5v14M5 12h14" strokeLinecap="round" />
    </svg>
  );
}

/** Opens in a new tab / goes to another site. */
export function ExternalLinkIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} {...props}>
      <path d="M7 17L17 7M9 7h8v8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CloseIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} {...props}>
      <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The Back links' arrow, drawn (2026-11-11, owner: the "←" character sat
 *  above the text's middle). */
export function ArrowLeftIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} {...props}>
      <path d="M19 12H5M11 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function CompassIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M14.5 9.5l-2 5-3 1.5 2-5 3-1.5z" />
    </svg>
  );
}

export function PulseIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <path d="M3 12h4l2-6 4 12 2-6h6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function TrendIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <path d="M3 17l6-6 4 4 8-8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M15 7h6v6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Filter/sliders icon - Advanced search (its home page button and its
 *  "Filters" button). */
export function FilterIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} {...props}>
      <path d="M4 6h16M4 12h10M4 18h6" strokeLinecap="round" />
      <circle cx="17" cy="6" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="13" cy="12" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="9" cy="18" r="1.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** A question in a speech bubble - "Find your Piltri", the quiz (2026-11-14). */
/** Two cards, one swiped aside - the Swipe game (2026-12-07). */
export function SwipeIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect x="4" y="5" width="11" height="15" rx="2.2" />
      <path d="M17.2 6.4l2.1.6a1.8 1.8 0 011.3 2.2l-2.7 9.9a1.8 1.8 0 01-1.9 1.3" />
      <path d="M9.5 15.2s-2.6-1.6-2.6-3.3a1.4 1.4 0 012.6-.8 1.4 1.4 0 012.6.8c0 1.7-2.6 3.3-2.6 3.3z" />
    </svg>
  );
}

export function QuizIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M20.5 11.5a8.5 8.5 0 01-12.3 7.6L3.5 20.5l1.4-4.4A8.5 8.5 0 1120.5 11.5z" />
      <path d="M9.8 9.3a2.3 2.3 0 014.4.9c0 1.5-2.2 1.9-2.2 3.3M12 16.4h.01" />
    </svg>
  );
}

/** Trophy - the Leaderboards link and its "Best overall" board. */
export function TrophyIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M7 4h10v4a5 5 0 01-10 0V4z" />
      <path d="M7 6H4.5a2.5 2.5 0 002.8 3.3M17 6h2.5a2.5 2.5 0 01-2.8 3.3M12 13v4M8.5 20h7M10 17h4" />
    </svg>
  );
}

/** Cog - Settings (units and language), on the home page. Wide, blunt
 *  teeth, so it reads as a cog rather than the sun burst an earlier gear
 *  was taken for. */
export function CogIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" {...props}>
      <path d="M10.33 5.3L10.59 3.11L13.41 3.11L13.67 5.3A6.9 6.9 0 0 1 15.55 6.09L17.29 4.72L19.28 6.71L17.91 8.45A6.9 6.9 0 0 1 18.7 10.33L20.89 10.59L20.89 13.41L18.7 13.67A6.9 6.9 0 0 1 17.91 15.55L19.28 17.29L17.29 19.28L15.55 17.91A6.9 6.9 0 0 1 13.67 18.7L13.41 20.89L10.59 20.89L10.33 18.7A6.9 6.9 0 0 1 8.45 17.91L6.71 19.28L4.72 17.29L6.09 15.55A6.9 6.9 0 0 1 5.3 13.67L3.11 13.41L3.11 10.59L5.3 10.33A6.9 6.9 0 0 1 6.09 8.45L4.72 6.71L6.71 4.72L8.45 6.09A6.9 6.9 0 0 1 10.33 5.3Z" />
      <circle cx="12" cy="12" r="2.9" />
    </svg>
  );
}

/** Simple tray-with-arrow download glyph — kept for reuse elsewhere, no
 *  longer used for CityHeader's report link (see EyeIcon below). */
export function DownloadIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} {...props}>
      <path d="M12 4v11M7.5 11l4.5 4.5L16.5 11" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Open-eye glyph — used for the "View all data" link in CityHeader
 *  (opens the full data report; that page itself now offers a "Download as
 *  PDF" action, rather than this being a download button up front). */
export function EyeIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} {...props}>
      <path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

/** Save (2026-11-08, owner): a place or a spot kept for later. Outline;
 *  give it fill="currentColor" when saved. */
export function HeartIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" {...props}>
      <path d="M12 20.3s-7.6-4.6-9.2-9.4C1.6 7.3 3.7 4.2 7 4.2c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.3 0 5.4 3.1 4.2 6.7-1.6 4.8-9.2 9.4-9.2 9.4z" />
    </svg>
  );
}

// Section icons
export function IconDemographics(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <circle cx="9" cy="8" r="3" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" strokeLinecap="round" />
      <path d="M15 14.5c2.5.3 4.5 2.5 4.5 5.5" strokeLinecap="round" />
    </svg>
  );
}

export function IconEconomy(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function IconSafety(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <path d="M12 3l7 3v6c0 4.5-3 8-7 9-4-1-7-4.5-7-9V6l7-3z" strokeLinejoin="round" />
    </svg>
  );
}

export function IconClimate(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <circle cx="12" cy="12" r="4" />
      <path
        d="M12 2v2M12 20v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2 12h2M20 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function IconLiveability(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <path
        d="M12 21s-7-4.5-9.5-9A5.5 5.5 0 0112 5.5 5.5 5.5 0 0121.5 12c-2.5 4.5-9.5 9-9.5 9z"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export const SECTION_ICONS = {
  economy: IconEconomy,
  safetyStability: IconSafety,
  climate: IconClimate,
  liveability: IconLiveability,
} as const;

/** Resources section (2026-09-23) - a signpost, distinct from the 4 scored
 *  sections' icons above since Resources is deliberately not one of them
 *  (see SectionKey in lib/types.ts) - kept out of SECTION_ICONS on purpose
 *  rather than forcing it into that scored-sections-only map. */
export function IconResources(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} {...props}>
      <path d="M12 3v18M12 6l6-1.5v9L12 15M12 6L6 4.5v9L12 15" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The search field's magnifier (home page, 2026-11-28). */
export function SearchIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} {...props}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" strokeLinecap="round" />
    </svg>
  );
}

export function ArrowRightIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} {...props}>
      <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
