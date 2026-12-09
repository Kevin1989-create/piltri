"use client";

import { forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CloseButton } from "@/components/ui/CloseButton";
import { TIER_LABEL, type Tier } from "@/lib/colorScales";
import { cn } from "@/lib/cn";
import type { KpiRow } from "@/lib/kpiRows";
import { sendSuggestion, SuggestPlace } from "@/lib/suggestions";

const DOT: Record<Tier, string> = {
  good: "bg-score-strong",
  moderate: "bg-score-moderate",
  poor: "bg-score-weak",
};

const WIDTH = 288;
const GAP = 6;

export interface KpiInfoHandle {
  toggle: () => void;
}

/** The small "i" next to a KPI label. Hover (or keyboard focus) shows a
 *  popover with the full value, what the metric means, how its colours are
 *  decided and where the data comes from; a click or tap pins it open
 *  (phones have no hover), and the cross in its corner, a tap anywhere
 *  else or Escape closes it.
 *  Rendered into document.body so scrolling panels can't clip it. */
export const KpiInfoButton = forwardRef<KpiInfoHandle, { row: KpiRow; className?: string }>(function KpiInfoButton({ row, className }, ref) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [hovering, setHovering] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const open = hovering || pinned;

  const toggle = useCallback(() => setPinned((p) => !p), []);
  const close = useCallback(() => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    setPinned(false);
    setHovering(false);
  }, []);
  useImperativeHandle(ref, () => ({ toggle }), [toggle]);

  // Hover in and out with a short grace period, so the pointer can travel
  // from the button into the popover without it closing.
  const hover = (on: boolean) => {
    if (hoverTimer.current) clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHovering(on), on ? 80 : 150);
  };
  useEffect(() => () => void (hoverTimer.current && clearTimeout(hoverTimer.current)), []);

  // Place below the button, or above when there isn't room; keep on screen.
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) {
      setPosition(null);
      return;
    }
    const b = buttonRef.current.getBoundingClientRect();
    const height = popoverRef.current?.offsetHeight ?? 220;
    const below = b.bottom + GAP;
    const top = below + height > window.innerHeight - 8 && b.top - GAP - height > 8 ? b.top - GAP - height : below;
    const left = Math.min(Math.max(8, b.left + b.width / 2 - WIDTH / 2), window.innerWidth - WIDTH - 8);
    setPosition({ top, left });
  }, [open]);

  // Close on outside tap, Escape, scroll or resize (the anchor would move).
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!buttonRef.current?.contains(t) && !popoverRef.current?.contains(t) && !buttonRef.current?.closest("[data-kpi-cell]")?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    // Not while typing in its report form (a phone's keyboard resizes and scrolls).
    const moved = () => !popoverRef.current?.contains(document.activeElement) && close();
    window.addEventListener("scroll", moved, true);
    window.addEventListener("resize", moved);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", moved, true);
      window.removeEventListener("resize", moved);
    };
  }, [open, close]);

  const { info } = row;
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`About ${row.label}`}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          toggle();
        }}
        onMouseEnter={() => hover(true)}
        onMouseLeave={() => hover(false)}
        onFocus={() => setHovering(true)}
        onBlur={() => setHovering(false)}
        className={cn(
          "inline-flex items-center justify-center w-3 h-3 flex-shrink-0 rounded-full border border-ink-300 text-ink-300 text-[8px] font-semibold leading-none",
          "hover:border-piltri-amber hover:text-piltri-amber focus:outline-none focus-visible:ring-1 focus-visible:ring-piltri-amber",
          open && "border-piltri-amber text-piltri-amber",
          className
        )}
      >
        i
      </button>
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            role="tooltip"
            // Rendered elsewhere in the page, but React still passes its clicks
            // up to the stat cell, whose tap would toggle it shut.
            onClick={(e) => e.stopPropagation()}
            onMouseEnter={() => hover(true)}
            onMouseLeave={() => hover(false)}
            style={{ position: "fixed", top: position?.top ?? -9999, left: position?.left ?? -9999, width: WIDTH }}
            className="z-[1000] rounded-lg border border-surface-border bg-surface shadow-card p-3 text-[11px] leading-snug text-ink-700"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-[10px] uppercase tracking-wide text-ink-500">{row.label}</p>
              <CloseButton
                label="Close"
                onClick={(e) => {
                  e.stopPropagation();
                  close();
                }}
                className="-mb-3 -mr-2.5 -mt-2.5"
              />
            </div>
            <p className={cn("mt-0.5 text-sm font-semibold", row.colorClass ?? "text-ink-900")}>
              {row.value}
              {row.valueSuffix && <span className="ml-1 text-[11px] font-normal">{row.valueSuffix}</span>}
              {row.note && <span className="ml-1 text-[11px] font-normal">· {row.note}</span>}
            </p>
            {row.exact && (
              <p className="mt-1.5 inline-flex items-baseline gap-1.5 rounded-md bg-surface-muted px-2 py-1">
                <span className="text-[10px] uppercase tracking-wide text-ink-500">Exact figure</span>
                <span className="text-[13px] font-semibold tabular-nums text-ink-900">{row.exact}</span>
              </p>
            )}
            <p className="mt-2">{info.definition}</p>
            {row.noData ? (
              <p className="mt-2.5 text-ink-500">
                The source has no figure for {row.precision === "country" ? "this country" : "this place"}, so it's left out of the scores rather than guessed.
              </p>
            ) : info.legend ? (
              <div className="mt-2.5">
                <p className="text-[10px] uppercase tracking-wide text-ink-500 mb-1">Colour guide</p>
                <ul className="space-y-1">
                  {info.legend.map((line) => (
                    <li key={line.tier} className="flex items-start gap-1.5">
                      <span className={cn("mt-[3px] w-2 h-2 rounded-full flex-shrink-0", DOT[line.tier])} />
                      <span>
                        <span className="font-medium text-ink-900">{TIER_LABEL[line.tier]}:</span> {line.text}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="mt-2.5 text-ink-500">Shown in grey: a descriptive fact, neither better nor worse.</p>
            )}
            {row.corrected && (
              <p className="mt-2.5 rounded-md bg-piltri-amber-tint px-2 py-1.5 text-[11px] text-ink-700">
                Corrected by a visitor{row.corrected.credit ? ` (${row.corrected.credit})` : ""}, checked by Piltri.
              </p>
            )}
            <p className="mt-2.5 pt-2 border-t border-surface-border text-[10px] text-ink-500">Source: {info.source}</p>
            <ReportProblem row={row} onOpen={() => setPinned(true)} />
          </div>,
          document.body
        )}
    </>
  );
});

/** "Report a problem" (2026-12-09, owner): a visitor says a figure is wrong
 *  - what it should be, and a source if they have one. It waits in the back
 *  office; approved, it replaces the figure for good (lib/suggestions.ts). */
function ReportProblem({ row, onOpen }: { row: KpiRow; onOpen: () => void }) {
  const place = useContext(SuggestPlace);
  const [open, setOpen] = useState(false);
  const [proposed, setProposed] = useState("");
  const [note, setNote] = useState("");
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  if (!place) return null;
  if (state === "sent") return <p className="mt-2 text-[11px] text-score-strong">Thank you - we&apos;ll check it.</p>;
  if (!open)
    return (
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          onOpen();
        }}
        className="mt-1.5 text-[10.5px] text-ink-500 underline underline-offset-2 hover:text-ink-900"
      >
        Something wrong? Report a problem
      </button>
    );
  const input = "mt-1 w-full rounded-md border border-surface-border bg-surface px-2 py-1.5 text-[12px] text-ink-900 focus:border-piltri-amber focus:outline-none";
  return (
    <form
      className="mt-2 rounded-lg bg-surface-muted p-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setState("sending");
        setError(null);
        const err = await sendSuggestion({ kind: "data", place: place.id, placeName: place.name, field: row.label, current: row.value, proposed, note, email, website });
        if (err) {
          setError(err);
          setState("idle");
        } else setState("sent");
      }}
    >
      <label className="block text-[10.5px] text-ink-700">
        What should it be?
        <input value={proposed} onChange={(e) => setProposed(e.target.value)} maxLength={300} placeholder={`Instead of "${row.value}"`} className={input} />
      </label>
      <label className="mt-1.5 block text-[10.5px] text-ink-700">
        Why, or a link to a source
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className={input} />
      </label>
      <label className="mt-1.5 block text-[10.5px] text-ink-700">
        Your email (optional, to hear our decision)
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={120} className={input} />
      </label>
      <input value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] h-0 w-0 opacity-0" />
      {error && <p className="mt-1.5 text-[10.5px] text-score-weak">{error}</p>}
      <button type="submit" disabled={state === "sending" || (!proposed.trim() && !note.trim())} className="mt-2 w-full rounded-full bg-ink-900 py-1.5 text-[11.5px] font-medium text-white disabled:opacity-40">
        {state === "sending" ? "Sending…" : "Send"}
      </button>
    </form>
  );
}
