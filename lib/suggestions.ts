"use client";

import { createContext, useEffect, useState } from "react";
import type { PhotoTuple } from "@/lib/placePhoto";
import type { KpiRow } from "@/lib/kpiRows";

/** The place a figure belongs to, for "Report a problem" in its info
 *  popover (set by the place page's sections; none elsewhere). */
export const SuggestPlace = createContext<{ id: string; name: string } | null>(null);

/** The rows with the approved corrections in place of their figures. */
export function applyOverrides(rows: KpiRow[], o: Overrides): KpiRow[] {
  return rows.map((r) => {
    const fix = o[r.label];
    if (!fix || r.label === "photo" || typeof fix.value !== "string") return r;
    return { ...r, value: fix.value, valueSuffix: undefined, exact: undefined, noData: false, colorClass: "text-ink-900", corrected: { credit: fix.credit } };
  });
}

/**
 * Visitor suggestions (2026-12-09, owner): a better photo for a place, or a
 * correction to a figure - sent to the back office (functions/api/suggest),
 * and once approved shown on the place page from then on, whatever later
 * data refreshes bring (functions/api/overrides, supabase/suggestions.sql).
 */

export interface SuggestionInput {
  kind: "photo" | "data";
  place: string;
  placeName?: string;
  /** photo: a Wikimedia Commons link. */
  photo?: string;
  /** data: the row's label, what it showed, and the right value. */
  field?: string;
  current?: string;
  proposed?: string;
  note?: string;
  source?: string;
  name?: string;
  /** To be told the decision (optional). */
  email?: string;
  /** Left empty by people (it's hidden); bots fill it in. */
  website?: string;
}

/** Sends one; null when sent, else what went wrong, in words. */
export async function sendSuggestion(s: SuggestionInput): Promise<string | null> {
  try {
    const res = await fetch("/api/suggest", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(s) });
    if (res.ok) return null;
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return body.error ?? "It couldn't be sent - try again in a moment.";
  } catch {
    return "It couldn't be sent - check your connection.";
  }
}

export interface Overrides {
  photo?: { value: PhotoTuple; credit: string | null };
  [field: string]: { value: unknown; credit: string | null } | undefined;
}

const cache = new Map<string, Promise<Overrides>>();

/** The changes approved for a place (photo, corrected figures by label). */
export function getOverrides(place: string): Promise<Overrides> {
  if (!cache.has(place)) {
    const local = typeof window !== "undefined" && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
    cache.set(
      place,
      local
        ? Promise.resolve({})
        : fetch(`/api/overrides?place=${encodeURIComponent(place)}`)
            .then((r) => (r.ok ? r.json() : {}))
            .catch(() => ({}))
    );
  }
  return cache.get(place)!;
}

export function useOverrides(place: string | null | undefined): Overrides {
  const [o, setO] = useState<Overrides>({});
  useEffect(() => {
    if (!place) return;
    let live = true;
    void getOverrides(place).then((x) => live && setO(x ?? {}));
    return () => {
      live = false;
    };
  }, [place]);
  return o;
}
