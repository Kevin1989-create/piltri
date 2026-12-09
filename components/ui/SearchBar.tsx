"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import { prefetchSearch, searchCities } from "@/lib/dataset/search";
import { cityUrl } from "@/lib/urls";
import { cityIdFor } from "@/lib/dataset/schema";
import type { CitySearchResult } from "@/lib/types";
import { ArrowRightIcon, SearchIcon } from "@/components/ui/icons";
import { track } from "@/lib/analytics";

interface SearchBarProps {
  initialValue?: string;
  placeholder?: string;
  /** On a phone, where the box is narrower (the home page's, beside its
   *  filters button: 2026-12-01). */
  phonePlaceholder?: string;
  /** Focus on load - with a mouse/trackpad only (not on phones). */
  autoFocus?: boolean;
  /** "hero": the home page's main element (2026-11-28, owner: "the search
   *  bar is the main function really") - large, white, a magnifier and a
   *  Search button. "block": square, hard ink edge (2026-11-21, unused). */
  variant?: "landing" | "compact" | "block" | "hero";
  className?: string;
  /** If provided, selecting a result calls this instead of navigating to
   *  the results page — used by the Compare page to add a city to the
   *  current comparison rather than leaving it. */
  onSelectCity?: (city: CitySearchResult) => void;
}

/**
 * Search bar behaviour (locked spec, piltri-project-brief.md):
 * - Empty state: search bar only, no suggestions
 * - On focus only: no suggestions until user types
 * - First character typed: suggestions appear
 * - Input cleared: suggestions disappear immediately
 * - Escape key: closes suggestions
 * - Suggestions show city name + region/country context
 *
 * `hasUserTyped` is the guard for this: it is set ONLY inside the input's
 * onChange handler (an actual keystroke), and the search-fetch effect below
 * is a no-op until it's true. This is deliberately stronger than gating on
 * "is this the first render" — it means mounting this component pre-filled
 * (the compact nav bar on the results page, initialised with the already
 * selected city) can never open the suggestions list, no matter how the
 * effect happens to be scheduled.
 */
export function SearchBar({
  initialValue = "",
  placeholder = "Search for a city, region, country or continent",
  phonePlaceholder,
  autoFocus = false,
  variant = "landing",
  className,
  onSelectCity,
}: SearchBarProps) {
  const [value, setValue] = useState(initialValue);
  const [results, setResults] = useState<CitySearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [hasUserTyped, setHasUserTyped] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestQueryRef = useRef("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const router = useRouter();
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    if (!phonePlaceholder) return;
    const query = window.matchMedia("(max-width: 639px)");
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [phonePlaceholder]);

  // Focus on load only with a mouse/trackpad: on a phone, a focused field
  // pops the keyboard up over the page and the browser shifts it to keep
  // the field in view - the landing page stopped being centred.
  useEffect(() => {
    if (autoFocus && window.matchMedia("(hover: hover) and (pointer: fine)").matches) inputRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    if (!hasUserTyped) return;

    if (value.length === 0) {
      setResults([]);
      setOpen(false);
      return;
    }

    // Search runs in the browser over a small per-letter index (see
    // lib/dataset/search.ts) - the short debounce just skips work while
    // keys are still arriving; a stale answer never overwrites a newer one.
    prefetchSearch(value);
    latestQueryRef.current = value;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      try {
        const data = await searchCities(value);
        if (latestQueryRef.current !== value) return;
        setResults(data);
        setOpen(data.length > 0);
        setActiveIndex(-1);
      } catch {
        // A failed index load just means no suggestions.
      }
    }, 60);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [value, hasUserTyped]);

  function selectCity(city: CitySearchResult) {
    track("search", { place: city.cityId });
    setOpen(false);
    setHasUserTyped(false);
    if (onSelectCity) {
      // Reset the box back to empty rather than leaving whatever was typed
      // to find this result — the Compare page's "add a place" box reuses
      // this same input for the next addition, so it should read as fresh
      // rather than pre-filled with the last thing you searched.
      setValue("");
      setResults([]);
      onSelectCity(city);
      return;
    }
    // The page's own label for it, from the first moment (2026-11-12, owner:
    // the box and the page's name sometimes differed): "Lyon, France", with
    // the region for a town sharing its name with a bigger one ("Springfield,
    // Illinois, United States") - as the city page writes it once loaded.
    const namesake = city.cityId !== cityIdFor(city.cityName, city.countryCode) && city.region;
    setValue([city.cityName, namesake ? city.region : null, city.country].filter(Boolean).join(", "));
    router.push(cityUrl(city.cityId));
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, results.length - 1));
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    }
    if (e.key === "Enter" && activeIndex >= 0 && results[activeIndex]) {
      e.preventDefault();
      selectCity(results[activeIndex]);
    } else if (e.key === "Enter" && variant === "hero") {
      e.preventDefault();
      void goToBest();
    }
  }

  /** The hero's Search button (and Enter with nothing highlighted): the
   *  best match for what's typed, or back to the field when it's empty. */
  async function goToBest() {
    if (!value.trim()) {
      inputRef.current?.focus();
      return;
    }
    const best = results[0] ?? (await searchCities(value).catch(() => []))[0];
    if (best) selectCity(best);
    else inputRef.current?.focus();
  }

  const hero = variant === "hero";

  // No default width on the wrapper below, on purpose — this sits inside a
  // flex row on the results page nav bar, where a base "w-full" would tie in
  // specificity with the "w-[300px]" passed via className and (depending on
  // Tailwind's generated CSS order) can silently win, stretching the bar
  // across the whole header. Every other usage sits in normal block flow,
  // where a plain div naturally fills its container's width anyway, so
  // dropping the default costs nothing there.
  return (
    <div className={cn("relative", className)}>
      {hero && <SearchIcon aria-hidden className="pointer-events-none absolute left-3.5 sm:left-[18px] top-1/2 h-5 w-5 -translate-y-1/2 text-piltri-amber" />}
      <input
        ref={inputRef}
        type="text"
        value={value}
        placeholder={narrow && phonePlaceholder ? phonePlaceholder : placeholder}
        autoComplete="off"
        onChange={(e) => {
          setHasUserTyped(true);
          setValue(e.target.value);
        }}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          if (hasUserTyped && value.length > 0 && results.length > 0) setOpen(true);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        className={cn(
          // Same border as the Card component (Home page's Explore card):
          // plain border-surface-border, not the brand amber.
          "w-full bg-surface font-sans text-ink-900",
          "placeholder:text-ink-300 focus:outline-none transition-[colors,box-shadow]",
          hero
            ? cn(
                "h-[clamp(50px,8.4dvh,68px)] sm:h-14 rounded-2xl border border-ink-900/[0.16] pl-10 sm:pl-12 pr-[60px] sm:pr-32 text-[17px] sm:text-base placeholder:text-ink-500 placeholder:text-[length:min(14px,3.7vw)] sm:placeholder:text-base",
                // A warm lift, and an amber glow while typing.
                "shadow-[0_1px_2px_rgba(30,26,22,0.06),0_14px_36px_-12px_rgba(150,96,15,0.35)]",
                "focus:border-piltri-amber/60 focus:shadow-[0_0_0_4px_rgba(186,117,23,0.16),0_14px_36px_-12px_rgba(150,96,15,0.4)]"
              )
            : variant === "block"
            ? "rounded-none border-[1.5px] border-ink-900 px-4 sm:px-5 py-4 text-base focus:shadow-[4px_4px_0_0_#BA7517]"
            : variant === "landing"
              ? "rounded-pill border border-surface-border px-4 sm:px-6 py-4 text-base shadow-card"
              : "rounded-pill border border-surface-border px-4 py-2 text-sm"
        )}
        aria-label="Search locations"
        aria-expanded={open}
        aria-autocomplete="list"
        role="combobox"
      />

      {hero && (
        <button
          type="button"
          onClick={() => void goToBest()}
          aria-label="Search"
          className={cn(
            "absolute right-2 top-1/2 -translate-y-1/2 flex items-center justify-center gap-2 rounded-xl bg-piltri-amber text-white",
            "h-11 w-12 sm:h-10 sm:w-auto sm:px-4 text-base sm:text-[15px] font-medium",
            "transition-colors hover:bg-piltri-amber-dark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-piltri-amber focus-visible:ring-offset-2"
          )}
        >
          <span className="hidden sm:inline">Search</span>
          <ArrowRightIcon aria-hidden className="h-5 w-5" />
        </button>
      )}

      {open && results.length > 0 && (
        <ul
          role="listbox"
          className={cn(
            "absolute z-20 mt-2 w-full bg-surface overflow-hidden",
            hero
              ? "rounded-2xl border border-ink-900/10 shadow-[0_18px_48px_-12px_rgba(30,26,22,0.28)]"
              : variant === "block"
                ? "border-[1.5px] border-ink-900"
                : "rounded-card border border-surface-border shadow-card"
          )}
        >
          {results.map((city, i) => (
            <li
              key={city.cityId}
              role="option"
              aria-selected={i === activeIndex}
              onMouseDown={() => selectCity(city)}
              className={cn(
                "cursor-pointer px-5 py-3 text-sm border-b border-surface-border last:border-b-0",
                i === activeIndex ? "bg-piltri-amber-tint" : "hover:bg-surface-muted"
              )}
            >
              <span className="font-medium text-ink-900">{city.cityName}</span>
              <span className="text-ink-500">
                {city.region ? `, ${city.region}` : ""}, {city.country}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
