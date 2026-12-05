"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Flag } from "@/components/ui/Flag";
import { ClimateChart } from "@/components/explore/ClimateChart";
import { KpiInfoButton, type KpiInfoHandle } from "@/components/explore/KpiInfo";
import { useShowOnMap } from "@/components/explore/ShowOnMap";
import { cn } from "@/lib/cn";
import { borrowedFiguresFrom, buildKpiRows, noSectionDataNote, splitKpiRowsByTier, type KpiRow } from "@/lib/kpiRows";
import { useUnitPreferences } from "@/lib/unitPreferences";
import type { CityExploreData, SectionKey } from "@/lib/types";

/** Each figure in its own small card (2026-12-05, owner: "boxes style,
 *  more delimited"): the name on top, the figure below it, large, in its
 *  colour - with a thin bar of the same colour down the card's left edge
 *  for a figure that's better or worse (none for a plain fact). One line
 *  each: what doesn't fit ends in "..." and is in full on hover and in the
 *  "i". The "i" sits top right in every card; it explains the metric -
 *  definition, colour guide and source - on hover, and tapping anywhere on
 *  the card opens it on a phone. On the city page, a figure with a place
 *  (row.mapKind) instead shows it on the map when tapped. */
function StatCell({ row }: { row: KpiRow }) {
  const info = useRef<KpiInfoHandle>(null);
  const cellRef = useRef<HTMLDivElement>(null);
  // A line that doesn't fit half the width: the card takes the whole line
  // ("Mediterranean (hot summer)") rather than being cut.
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const cell = cellRef.current;
    if (!cell || wide) return;
    if ([...cell.querySelectorAll("p")].some((p) => p.clientWidth > 0 && p.scrollWidth > p.clientWidth + 1)) setWide(true);
  });
  const showOnMap = useShowOnMap();
  const mappable = !!(showOnMap && row.mapKind && !row.noData);
  const coloured = !!row.colorClass && row.colorClass !== "text-ink-500" && !row.noData;
  return (
    <div
      ref={cellRef}
      data-kpi-cell
      className={cn(
        wide && "col-span-2",
        "relative min-w-0 overflow-hidden rounded-xl border border-ink-900/[0.07] bg-surface py-2 pl-2.5 pr-1.5 shadow-[0_1px_2px_rgba(30,26,22,0.04)] transition-colors",
        mappable ? "cursor-pointer group hover:border-piltri-amber/40" : "cursor-default"
      )}
      title={mappable ? "Show on the map" : undefined}
      onClick={() => (mappable ? showOnMap!(row) : info.current?.toggle())}
    >
      {coloured && <span aria-hidden className={cn("absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-current", row.colorClass)} />}
      <div className="flex items-start gap-1">
        <p className="min-w-0 flex-1 truncate text-[10.5px] leading-4 text-ink-500" title={row.label}>
          {row.label}
        </p>
        <KpiInfoButton ref={info} row={row} className="flex-shrink-0" />
      </div>
      <p
        className={cn("mt-0.5 truncate text-[15px] font-semibold leading-5 tabular-nums tracking-[-0.01em]", row.colorClass ?? "text-ink-900", row.noData && "text-[13px] font-medium text-ink-300")}
        title={[row.value, row.valueSuffix, row.note].filter(Boolean).join(" ")}
      >
        {/* On the map: the value reads as a link - dotted underline, solid on hover. */}
        <span className={cn(mappable && "underline decoration-dotted decoration-1 underline-offset-[3px] group-hover:decoration-solid")}>{row.value}</span>
        {row.valueSuffix && <span className="ml-1 text-[11px] font-normal tracking-normal text-ink-500">{row.valueSuffix}</span>}
      </p>
      {row.note && <p className="truncate text-[10.5px] leading-4 text-ink-300">{row.note}</p>}
    </div>
  );
}

/** Two cards a line, in a tight grid; a card whose figure is a few words
 *  ("Mediterranean (hot summer)") takes the whole line rather than being
 *  cut, and the others close up around it. */
function StatGrid({ rows }: { rows: KpiRow[] }) {
  return (
    <div className="grid grid-flow-row-dense grid-cols-2 gap-2">
      {rows.map((row) => (
        <StatCell key={row.label} row={row} />
      ))}
    </div>
  );
}

/** A section's KPIs as a grid of small stat cells, two per line, split
 *  into this city's own values, then its country's (from
 *  each row's precision tier). A tier with no rows isn't rendered.
 *  `bordered` adds the top divider used when this sits inline under its
 *  SectionRow (Compare page). */
export function SectionDetail({
  section,
  data,
  bordered = true,
  className,
}: {
  section: SectionKey;
  data: CityExploreData;
  bordered?: boolean;
  className?: string;
}) {
  const { prefs } = useUnitPreferences();
  const { countryRows, cityRows } = splitKpiRowsByTier(buildKpiRows(section, data, prefs));
  const hasCountry = countryRows.length > 0;
  const hasCity = cityRows.length > 0;
  const noDataNote = noSectionDataNote(section, data);

  return (
    <div className={cn("bg-piltri-amber-tint/40 px-3 py-3", bordered && "border-t border-piltri-amber/20", className)}>
      {noDataNote && <p className="text-[11px] leading-snug text-ink-500 mb-2">{noDataNote}</p>}
      {hasCity && (
        <div>
          <p className="mb-1.5 font-serif text-[13px] font-semibold leading-tight text-ink-900">{data.cityName}</p>
          <StatGrid rows={cityRows} />
          {section === "climate" && data.climate.monthly && (
            <div className="mt-3 mx-auto max-w-[280px]">
              <ClimateChart monthly={data.climate.monthly} />
            </div>
          )}
        </div>
      )}

      {hasCountry && (
        <div className={cn(hasCity && "mt-3 pt-2.5 border-t border-piltri-amber/20")}>
          <p className="mb-1.5 flex flex-wrap items-center gap-x-1.5 font-serif text-[13px] font-semibold leading-tight text-ink-900">
            {data.country}
            <Flag code={data.countryCode} />
            {borrowedFiguresFrom(section, data) && (
              <span className="font-sans font-normal text-[10px] text-ink-500"> · figures for {borrowedFiguresFrom(section, data)}</span>
            )}
          </p>
          <StatGrid rows={countryRows} />
        </div>
      )}
    </div>
  );
}
