"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { AIRPORT_REACH_KM, driveMinutes, formatDriveTime, ROAD_DETOUR_FACTOR } from "@/lib/dataset/assemble";
import { fetchRoute, googleMapsDirectionsUrl, ROUTE_ATTRIBUTION, streetViewUrl, WALK_MAX_KM } from "@/lib/routing";
import { formatDistanceKm, useUnitPreferences } from "@/lib/unitPreferences";
import { drawsTilesAlways, hasMapPlaces, loadMapPlaces, MAP_LAYER_KINDS, osmPoiFilter, yesRadiusKm, type MapPlace } from "@/lib/mapPlaces";
import { cn } from "@/lib/cn";
import { CloseIcon, ExternalLinkIcon } from "@/components/ui/icons";
import { CloseButton } from "@/components/ui/CloseButton";
import { AddressSearch } from "@/components/explore/AddressSearch";
import { searchBoxFor } from "@/lib/geocode";
import { addMapIcons, mapIconColor, mapIconId, mapIconUrl, mapLabelColor } from "@/components/explore/mapIcons";
import { emphasizeStreets, muteBasemap, muteColor } from "@/lib/mapColors";
import { INSIDE_KINDS, INSIDE_TRACK_ONLY, type InsideKind, type NearbyKind } from "@/lib/dataset/schema";
import { MapCredit } from "@/components/explore/MapCredit";
import { airportsByReach, type MapKind } from "@/lib/kpiRows";
import type { TravelTimes } from "@/lib/types";
import { SpotCard, type SpotRow } from "@/components/explore/SpotCard";
import { formatSpotParam, removeSpot, sameSpot, saveSpot, savedSpotsFor, type SavedSpot } from "@/lib/spots";
import { cityUrl } from "@/lib/urls";
import { cameraMotion, MOTION_CSS, MOTION_MS, motionEase, prefersReducedMotion } from "@/lib/motion";
import { CityCorner, CountryLocator, type CountryBounds } from "@/components/explore/CountryLocator";
import { englishName, labelsInEnglish } from "@/lib/mapLabels";
import { PhotoCover, PlacePhotoCorner, type CornerSquare } from "@/components/explore/PlacePhotoCorner";
import { placePhoto, type PhotoTuple, type PlacePhoto } from "@/lib/placePhoto";
import { getCityGallery } from "@/lib/dataset/cities";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { escapeHtml } from "@/lib/escapeHtml";

/** OpenFreeMap: free OpenStreetMap vector tiles, no API key, no usage
 *  limits (https://openfreemap.org). "liberty" is the richer style with POI
 *  icons. */
export const MAP_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

/** Directions are estimates from the straight-line distance - there's no
 *  routing engine by design (no live API calls): by car via driveMinutes,
 *  walking at 5 km/h, both on roads ~30% longer than the straight line. */
const WALK_KMH = 5;

function straightLineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

/** A place one of the city's figures is about ("Nearest beach: Plage X"):
 *  marked on the map with a dashed line from the city centre, framed, and
 *  described in a small card. No `point` when none was found nearby (the
 *  card says so). */
export interface MapFocus {
  title: string;
  /** What kind of place - its icon, and for a Yes, which places to find. */
  kind: MapKind;
  /** Where - one place (a distance), or several (a Yes: the dataset's
   *  nearest 6, nearest first - the map adds every other one it knows,
   *  lib/mapPlaces.ts); none if none was found. */
  points: { lng: number; lat: number; name: string }[];
  /** Both: the kind's icon where it is, named. "journey" adds the dashed
   *  line from the centre (a distance figure - the figure itself already
   *  says how far, so there's no card, 2026-10-14, on request). */
  style: "journey" | "pin";
  /** A Yes's points are every place it counts (in the city or within 1 km
   *  of it, 2026-10-29): the map shows those, framed with the city, and
   *  reads nothing from its tiles. */
  complete?: boolean;
}

type FocusPoint = { lng: number; lat: number; name: string };

/** A Yes's places: every one the map's tiles hold, plus the dataset's own
 *  (Overture / GeoNames) where the tiles have nothing within 150 m - so the
 *  places behind the figure always show - nearest first. */
function mergePlaces(center: { lat: number; lng: number }, dataset: FocusPoint[], tiles: MapPlace[]): FocusPoint[] {
  const extra = dataset
    .filter((p) => !tiles.some((t) => straightLineKm(t, p) < 0.15))
    .map((p) => ({ ...p, km: straightLineKm(center, p) }));
  return [...tiles, ...extra].sort((a, b) => a.km - b.km);
}

/** A figure's places on the map, in its kind's icon and colour, ranked
 *  nearest first (which icons win where they'd overlap). */
function drawFocusPoints(map: maplibregl.Map, focus: MapFocus | null, points: FocusPoint[]): void {
  (map.getSource(FOCUS_POINTS_ID) as maplibregl.GeoJSONSource | undefined)?.setData({
    type: "FeatureCollection",
    features: focus
      ? points.map((p, rank) => ({
          type: "Feature",
          properties: { name: p.name, rank, kind: focus.kind, icon: mapIconId(focus.kind), labelColor: mapLabelColor(focus.kind) },
          geometry: { type: "Point", coordinates: [p.lng, p.lat] },
        }))
      : [],
  } as any);
}

/** The chip's count for a Yes: every place within its radius once the
 *  map's tiles have been read, or the dataset's own nearest few. */
function yesCount(focus: MapFocus, tilePlaces: { places: MapPlace[]; done: boolean } | null, center: { lat: number; lng: number }, cityCount?: number | null): string {
  // Counted beyond its list (bus stops: the list holds the stations).
  if (cityCount != null && cityCount > focus.points.length) return `${cityCount.toLocaleString("en-US")} in the city`;
  if (focus.complete) return `${focus.points.length.toLocaleString("en-US")} ${airportsByReach(focus.kind) ? `within ${AIRPORT_REACH_KM} km` : "in the city"}`;
  // Still reading the tiles: nothing rather than "finding them all…"
  // (2026-11-11, owner: it flashed for half a second).
  if (tilePlaces && !tilePlaces.done) return "";
  if (tilePlaces?.places.length) {
    const n = mergePlaces(center, focus.points, tilePlaces.places).length;
    return `${n.toLocaleString("en-US")} within ${yesRadiusKm(focus.kind as Exclude<MapKind, "capital">)} km`;
  }
  const n = focus.points.length;
  return n === 6 ? "6 nearest" : n > 1 ? `${n} places` : "";
}

/** Zoom buttons in MapLibre's own look, zooming around the place's centre
 *  while it's in view (2026-10-30, owner: they zoomed around the map's
 *  middle, which on a computer is behind the panels, so the city slid
 *  away) - else around the middle of the view, like MapLibre's. */
class CityZoomControl implements maplibregl.IControl {
  private container: HTMLDivElement | null = null;
  constructor(private centre: () => [number, number]) {}

  onAdd(map: maplibregl.Map): HTMLElement {
    const container = document.createElement("div");
    container.className = "maplibregl-ctrl maplibregl-ctrl-group";
    const add = (className: string, label: string, step: number) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = className;
      button.title = label;
      button.setAttribute("aria-label", label);
      button.innerHTML = '<span class="maplibregl-ctrl-icon" aria-hidden="true"></span>';
      button.addEventListener("click", (e) => {
        const centre = this.centre();
        const around = map.getBounds().contains(centre) ? centre : undefined;
        map.easeTo({ zoom: map.getZoom() + step, around, duration: 420, easing: motionEase }, { originalEvent: e });
      });
      container.appendChild(button);
    };
    add("maplibregl-ctrl-zoom-in", "Zoom in", 1);
    add("maplibregl-ctrl-zoom-out", "Zoom out", -1);
    this.container = container;
    return container;
  }

  onRemove(): void {
    this.container?.remove();
    this.container = null;
  }
}

const glides = new WeakMap<maplibregl.Marker, number>();
/** A marker eased to a new place on the shared curve (a moved spot). */
function glideMarker(marker: maplibregl.Marker, to: [number, number], ms = 380): void {
  const from = marker.getLngLat();
  const running = glides.get(marker);
  if (running) cancelAnimationFrame(running);
  if (prefersReducedMotion() || (from.lng === to[0] && from.lat === to[1])) {
    marker.setLngLat(to);
    return;
  }
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / ms);
    const k = motionEase(t);
    marker.setLngLat([from.lng + (to[0] - from.lng) * k, from.lat + (to[1] - from.lat) * k]);
    if (t < 1) glides.set(marker, requestAnimationFrame(step));
    else glides.delete(marker);
  };
  glides.set(marker, requestAnimationFrame(step));
}

/** The buttons down the map's right edge: 29 px, 8 px apart. */
const BUTTON_STEP_PX = 37;
/** The corner's pair on a phone's small map: a column left of its two
 *  columns of buttons (right 46 + 29 + 7), from their top (10) to their
 *  bottom (10 + 2 steps + 29 = 113), two squares 7 apart. */
const SMALL_CORNER = { right: 82, top: 10, size: 48, gap: 7 };
/** Under a phone's buttons: their bottom (113) and their gap. */
const UNDER_BUTTONS_TOP = 120;
/** Buttons moving between the small map's layout and the expanded one's,
 *  at the map's pace (lib/motion.ts). */
/** The buttons along the map's right side (but + and -): they glide as the
 *  map changes size, and fade while it shows the whole country (map-rail,
 *  globals.css). */
const BUTTON_GLIDE = "map-rail transition-[top,right,opacity] duration-[700ms] ease-[cubic-bezier(0.25,0.1,0.25,1)] motion-reduce:transition-none";

/** The filter bar's Select all / Clear all: an icon and the words, in a
 *  pill like the bar's buttons. */
const CLEAR_CLASS =
  "inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-pill border border-white bg-white pl-2 pr-2.5 text-[12px] font-medium text-piltri-amber-dark shadow-[0_1px_3px_rgba(30,26,22,0.18)] transition-colors hover:bg-piltri-amber/10 disabled:text-ink-300";

/** The cursor while a tap places or moves a spot: the spot's pin itself,
 *  its tip on the point (2026-11-11, owner: "I don't like the black cross
 *  to select a spot"); the second spot's in its blue. */
function pinCursor(color: string): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="36" viewBox="0 0 28 36">` +
    `<ellipse cx="14" cy="34" rx="4.5" ry="1.6" fill="#1E1A16" opacity="0.25"/>` +
    `<path d="M14 33.5s-10.5-10-10.5-18.2a10.5 10.5 0 0 1 21 0C24.5 23.5 14 33.5 14 33.5z" fill="${color}" stroke="#FFFFFF" stroke-width="2"/>` +
    `<circle cx="14" cy="15.3" r="3.8" fill="#FFFFFF"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 14 34, pointer`;
}
const PIN_CURSOR = pinCursor("#BA7517");
const SECOND_PIN_CURSOR = pinCursor("#3B6E8F");

/** What's on the map, as a chip along its top (2026-11-11, owner: the
 *  lines "overshadow the filter box" as kinds are added - "maybe on the
 *  top, horizontally?"): the kind's icon, its name, how many (or how far),
 *  a link where there's one, and its own close. */
function ShownChip({
  kind,
  label,
  detail,
  link,
  onClose,
}: {
  kind: MapKind;
  label: string;
  detail: string;
  link?: { href: string; label: string } | null;
  onClose: () => void;
}) {
  return (
    <div className="flex h-10 min-w-0 max-w-full shrink-0 items-center gap-2 rounded-pill bg-surface pl-3 pr-1 shadow-card motion-safe:animate-fade-in">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={mapIconUrl(kind)} alt="" width={18} height={18} className="shrink-0" />
      <span className="min-w-0 truncate text-[13px] font-medium text-ink-900">
        {label}
        {detail && <span className="font-normal text-ink-500"> · {detail}</span>}
      </span>
      {link && (
        <a
          href={link.href}
          target="_blank"
          rel="noopener noreferrer"
          title={link.label}
          aria-label={link.label}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-pill px-2 text-xs font-medium text-piltri-amber-dark hover:bg-piltri-amber/10"
        >
          Maps
          <ExternalLinkIcon className="h-3.5 w-3.5" />
        </a>
      )}
      <CloseButton label={`Hide ${label}`} onClick={onClose} className="!h-8 !w-8 [&>svg]:!h-[18px] [&>svg]:!w-[18px]" />
    </div>
  );
}

interface MapViewProps {
  lat: number;
  lng: number;
  zoom?: number;
  /** The city's outline: drawn and framed when present; null = the dataset
   *  has none, so the 5 km circle is drawn instead; undefined = still
   *  loading (nothing drawn yet, so the circle never flashes first). */
  outline?: GeoJSON.MultiPolygon | null;
  /** A click on the map while NOT in pickingDestination mode - drops/moves
   *  the main pin. Like onDestinationPick below, `name` carries a nearby
   *  labelled map feature's name (POI, transit stop, neighbourhood) when
   *  the click landed on or near one, so the very first pin gets the same
   *  "snap to what you actually clicked, and show what it is" treatment as
   *  the second one - not just raw coordinates with no confirmation of
   *  what's there. Omit it for a view-only map (no pins, no pin hint). */
  onMapClick?: (coords: { lat: number; lng: number }, name: string | null) => void;
  /** `label`, if given, is shown in an always-open popup on the main pin's
   *  marker, the same highlight treatment the destination marker gets. */
  pinnedCoords: { lat: number; lng: number; label?: string } | null;
  /** Second pin, for point-to-point directions - drawn as a route line
   *  between pinnedCoords and this, on our own map, rather than sending the
   *  user out to an external Google Maps tab. `label`, if given, is shown
   *  in an always-open popup on the marker so it's obvious what got
   *  selected (see the destination marker effect). */
  destinationCoords: { lat: number; lng: number; label?: string } | null;
  /** True while waiting for the user to click the map to place the second
   *  (destination) pin - shows a hint overlay and routes the next click to
   *  onDestinationPick instead of onMapClick. */
  pickingDestination?: boolean;
  /** A click on the map while pickingDestination is true. If the click
   *  landed on a labelled map feature (a POI icon/label, transit stop, or
   *  neighbourhood label from the Streets style), `name` carries that
   *  feature's own name and the coordinates snap to its exact point rather
   *  than the raw click location - so picking "the coffee shop" actually
   *  pins the coffee shop, not just wherever the cursor happened to land.
   *  `name` is null when the click didn't hit anything labelled, falling
   *  back to the plain clicked coordinates. */
  onDestinationPick?: (coords: { lat: number; lng: number }, name: string | null) => void;
  /** Called with the computed route's distance/time whenever both pins are
   *  set (or with null once either pin is missing / the route can't be
   *  computed), so the parent can show it in PinPanel. */
  onRouteInfo?: (info: TravelTimes | null) => void;
  /** Live-measured height (px) of the PinPanel bar sitting at the bottom of
   *  the screen, so a route's fitBounds can reserve enough space to clear
   *  it - PinPanel's height varies with content (loading vs. loaded, how
   *  many place names got matched, etc.), so this is measured in the
   *  parent via ResizeObserver rather than guessed as a fixed constant. */
  reservedBottomPx?: number;
  /** True on the results page's mobile layout, where the score column and
   *  pin panel sit in normal document flow below the map instead of
   *  floating on top of it — every padding/offset below tuned to dodge that
   *  floating desktop column (fitBounds' large left padding, the
   *  camera's [-30,-50]/[325,0] offsets) would just waste space or push the
   *  view off-centre on a map that has nothing floating over it. Compact
   *  mode uses small, symmetric padding instead. */
  compact?: boolean;
  focus?: MapFocus | null;
  onCloseFocus?: () => void;
  /** Whether the map fills the screen (the expand button's state), and the
   *  button's action; no button without it. */
  expanded?: boolean;
  onToggleExpanded?: () => void;
  /** The page is taking the expanded map back into its slot (a phone): the
   *  slot's height, the curtain closing up to it. The camera heads back to
   *  the view from before at the same time, settling it in that height,
   *  so the slot shows exactly that view when it lands. */
  collapseTo?: number | null;
  /** A kind's places in the city, from the dataset (from 2026-10-29) - the
   *  layer list then offers every INSIDE_KINDS kind and shows them all;
   *  without it, the kinds the map's tiles hold, within 5 km. */
  loadInside?: (kind: InsideKind) => Promise<{ lng: number; lat: number; name: string }[] | null>;
  /** "Lyon, France" - a tapped icon's Google Maps search adds it to the
   *  place's name. */
  areaName?: string;
  /** Per kind, how many are in the city and the nearest one's distance -
   *  the layer list says "nearest 25 km" for a kind the city has none of. */
  insideFigures?: Partial<Record<InsideKind, { count: number; nearestKm: number | null }>>;
  /** The city page's id (`london-gb`): spots are saved under it and shared
   *  with its address. No spots without it. */
  placeId?: string;
  /** Spots from a shared link (`?spot=&to=`), shown once the map is up. */
  initialSpots?: { a: { lat: number; lng: number }; b: { lat: number; lng: number } | null } | null;
  /** The country, for the locator in the corner (CountryLocator). */
  countryCode?: string;
  countryName?: string;
  /** The place's photo (lib/placePhoto.ts), in the bottom-left corner. */
  photo?: PhotoTuple | null;
  /** Px from the map's bottom to the bottom of a computer's place column:
   *  the corner's squares sit on that line (2026-11-17, owner: "bottoms
   *  aligned together"). */
  cornerBottom?: number;
  /** A computer's section panel is open beside the score column: the
   *  place is framed in the room right of both (and the map glides across
   *  as it opens and closes). */
  sidePanelOpen?: boolean;
}

/** A spot dropped on the map (lib/spots.ts): where, and the name of what's
 *  under it on the map, if anything. */
type SpotPoint = { lat: number; lng: number; name: string | null };
/** A spot's card lists the nearest of these (and the centre). */
const SPOT_KINDS: InsideKind[] = ["train", "metro", "bus", "nursery", "school", "hospital", "intlAirport", "beach"];
/** Beyond this, an everyday place isn't the spot's - its line is left off
 *  the card (2026-11-11, owner: Olivet's "nearest metro" was Orly
 *  airport's station, 102 km away). Train stations, hospitals, airports
 *  and beaches are worth knowing however far. */
const SPOT_NEAR_MAX_KM: Partial<Record<InsideKind, number>> = { metro: 30, bus: 30, nursery: 30, school: 30 };
/** A spot's journeys by road, drawn like a distance figure's. */
const SPOT_ROUTE_ID = "piltri-spot-route";
/** What the spot's card lists, on the map too (2026-11-07, owner): each
 *  nearest place's icon with how far it is, and a fine line to it. */
const SPOT_NEAR_ID = "piltri-spot-near";
const SPOT_LINE_MAX_KM = 25;
/** From this zoom a tap's label names the spot (a street, a station, a
 *  neighbourhood); below it, labels are towns. */
const SPOT_NAME_MIN_ZOOM = 13;
/** A spot (an address picked, a tap, one of yours) is framed in the middle
 *  of the free room at this zoom: its quarter around it, the centre in
 *  view within ~4 km (2026-11-11 to 16, owner: 16, 14.5, then 13.5 were
 *  "too close"). */
const SPOT_ZOOM = 13;
const SPOT_COLOR = "#BA7517";
const SECOND_SPOT_COLOR = "#3B6E8F";

const FOCUS_SOURCE_ID = "piltri-focus";
/** A figure's places: the kind's icon on every one, and its name where
 *  there's room. */
const FOCUS_POINTS_ID = "piltri-focus-points";
/** A Yes's circle (5 km from the centre, 10 for a port): where its places
 *  are counted - drawn so it's clear why they stop there (2026-10-28: in
 *  London, an outline 40 km across). */
const FOCUS_CIRCLE_ID = "piltri-focus-circle";
/** The map's layer list (2026-10-28, on request): any kinds of place at
 *  once - every one in the city from the dataset (loadInside), or with an
 *  older dataset those within 5 km of the centre, read from the detailed
 *  tiles (lib/mapPlaces.ts). From zoom 14, where the map shows the detailed
 *  tiles itself, every one in view too - anywhere. */
const LAYERS_SOURCE_ID = "piltri-layers";
/** The basemap's label layers ("liberty" style) shown from a lower zoom
 *  than the style's own: main roads (12.2), streets (15), paths (15.5),
 *  the most notable places of interest (15) and the others (16, 17). A
 *  step earlier again on 2026-11-12 (owner: "we need to zoom in too much
 *  ... to have elements about the city"): the town hall, stations,
 *  museums, big parks from 12.5 - a city opens around 12-13 - the next
 *  ones from 14. The tiles carry only the most notable places below 14,
 *  and names that don't fit are still left out, so it doesn't crowd. */
const EARLIER_LABELS: [string, number][] = [
  ["highway-name-major", 10.5],
  ["highway-name-minor", 13],
  ["highway-name-path", 15],
  ["poi_r1", 12.5],
  ["poi_r7", 14],
  ["poi_r20", 15.5],
];
/** Neighbourhood and quarter names (the style's label_other): a size up,
 *  and a little darker - at 9-10 px in pale italics they were easy to miss
 *  at a city's own zoom (2026-11-12, owner). */
const QUARTER_LABEL_SIZE = ["interpolate", ["linear"], ["zoom"], 8, 10, 12, 12, 15, 13.5];
/** The tiles' own detail starts here. */
const DETAIL_ZOOM = 14;
const osmLayerId = (kind: NearbyKind) => `piltri-osm-${kind}`;
/** The layer list's names, in its order. */
const LAYER_LABELS: Record<InsideKind, string> = {
  train: "Train stations",
  metro: "Metro stations",
  tram: "Tram stops",
  bus: "Bus stops",
  port: "Ports & ferries",
  nursery: "Nurseries",
  school: "Schools",
  university: "Universities",
  careHome: "Care homes",
  hospital: "Hospitals",
  intlAirport: "Int'l airports",
  localAirport: "Local airports",
  beach: "Beaches",
  lakeBeach: "Lake beaches",
  mountain: "Mountains",
  forest: "Forests",
};
/** The filter bar's buttons: a word each, beside the icon (2026-11-11,
 *  owner: "smaller"); the full name is the button's tooltip. */
const BAR_LABELS: Record<InsideKind, string> = {
  train: "Train",
  metro: "Metro",
  tram: "Tram",
  bus: "Bus",
  port: "Ferry",
  nursery: "Nursery",
  school: "School",
  university: "University",
  careHome: "Care home",
  hospital: "Hospital",
  intlAirport: "Airport",
  localAirport: "Airfield",
  beach: "Beach",
  lakeBeach: "Lake beach",
  mountain: "Mountain",
  forest: "Forest",
};
/** "209", "1.2K", "23K" - a selected button's count. */
const COMPACT_COUNT = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

/** Names beside the icons on the map: off for now (2026-11-11, owner,
 *  after a day of them: "the name next to the flag is too much, let's
 *  remove it at the moment") - a tap on an icon still names it. Set true to
 *  bring them back as they were: under the icon in its kind's colour
 *  (mapLabelColor), or above, right or left where under is taken; bus
 *  stops from the tiles only from street level. */
const PLACE_NAMES_SHOWN = false;
/** Every place's icon - smaller zoomed out, never hidden (2026-10-29, on
 *  request: icons only, no dots) - and, with PLACE_NAMES_SHOWN, its name
 *  wherever there's room (2026-11-11, owner: names "written below, in the
 *  colour of the flag"); where no side is free the icon stands alone - the
 *  nearest places keep theirs (symbol-sort-key: rank). */
const PLACE_ICON_LAYOUT = {
  "icon-allow-overlap": true,
  "icon-ignore-placement": true,
  "icon-size": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 13, 0.7, 16, 0.9],
  "text-field": PLACE_NAMES_SHOWN ? ["get", "name"] : "",
  "text-font": ["Noto Sans Bold"],
  "text-size": ["interpolate", ["linear"], ["zoom"], 10, 11, 15, 12.5],
  "text-variable-anchor": ["top", "bottom", "right", "left"],
  "text-radial-offset": ["interpolate", ["linear"], ["zoom"], 10, 0.85, 13, 1.1, 16, 1.4],
  "text-justify": "auto",
  "text-max-width": 9,
  "text-padding": 2,
  "text-optional": true,
} as const;
const PLACE_ICON_PAINT = {
  "text-color": ["coalesce", ["get", "labelColor"], "#3D362E"],
  "text-halo-color": "#FFFFFF",
  "text-halo-width": 1.8,
  "text-halo-blur": 0.3,
};
/** A distance figure's journey along the roads (lib/routing.ts), once it
 *  has come back - the straight line stands in until then. */
const FOCUS_ROUTE_ID = "piltri-focus-route";
const AREA_SOURCE_ID = "piltri-research-area";
/** Everything outside the place, gently veiled so the place stands out. */
const MASK_SOURCE_ID = "piltri-area-mask";

/** The world with the place cut out of it (each part's outer ring a hole). */
function outsideOf(area: GeoJSON.Feature): GeoJSON.Feature {
  const g = area.geometry;
  const parts = g.type === "MultiPolygon" ? g.coordinates : g.type === "Polygon" ? [g.coordinates] : [];
  const world = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]];
  return { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [world, ...parts.map((rings) => rings[0])] } };
}
const ROUTE_SOURCE_ID = "piltri-route";
// Fallback area when a city has no outline: the same 5 km radius the
// dataset counts amenities in (pipeline/build.ts LOCAL_RADIUS_KM).
const AREA_RADIUS_KM = 5;

/** Custom marker element for the main dropped pin - white teardrop body with
 *  an amber outline and a small amber dot in the centre, the reverse of the
 *  old solid-amber default Marker (which only supports a single flat fill
 *  colour via its `color` option, not a two-tone design like this). A fresh
 *  element is needed per Marker instance since the map library takes ownership of
 *  whatever element it's given. `anchor: "bottom"` on the Marker (set where
 *  this is used) makes the tip of the teardrop - not its centre - the point
 *  that lands on the actual coordinate. */
/** White teardrop body, coloured outline + centre dot - the shared pin
 *  design used for both the main pin (amber, #BA7517) and the second/
 *  destination pin (blue, #3B6E8F), so picking a second pin reads as "the
 *  same kind of thing, different colour" rather than a completely different
 *  marker style. A fresh element is needed per Marker instance since the map
 *  library
 *  takes ownership of whatever element it's given. `anchor: "bottom"` on
 *  the Marker (set where this is used) makes the tip of the teardrop - not
 *  its centre - the point that lands on the actual coordinate. */
function createPinElement(color: string): HTMLDivElement {
  const el = document.createElement("div");
  el.style.width = "28px";
  el.style.height = "36px";
  el.style.filter = "drop-shadow(0 1px 2px rgba(30,26,22,0.35))";
  // Bug (fixed): the old viewBox ("0 0 24 32") matched the path's own
  // bounding box exactly, with zero margin - the SVG canvas clips anything
  // drawn outside its viewBox, so the stroke got cut off flush along the
  // left, right, and top edges instead of rendering a clean rounded
  // outline. Padding the viewBox by 2 units on every side gives the stroke
  // room to actually render in full; the path's own coordinates are
  // unchanged.
  el.innerHTML =
    '<svg viewBox="-2 -2 28 36" width="28" height="36" xmlns="http://www.w3.org/2000/svg">' +
    `<path d="M12 0C5.383 0 0 5.383 0 12c0 9 12 20 12 20s12-11 12-20C24 5.383 18.617 0 12 0z" fill="#FFFFFF" stroke="${color}" stroke-width="1.75" stroke-linejoin="round"/>` +
    `<circle cx="12" cy="12" r="5" fill="${color}"/>` +
    "</svg>";
  return el;
}


function googleMapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** HTML for a pin's highlight popup — the resolved name, plus (only when
 *  there actually is a genuine resolved name, not a generic "Second pin"
 *  fallback) a "View on Google Maps" link that opens in a new tab, so the
 *  user can check ratings/reviews for whatever they just selected without
 *  leaving this page. Built as an HTML string for Popup.setHTML rather than
 *  setText, since a plain text popup can't hold a link - the place name
 *  comes from map feature properties (external data),
 *  so it's escaped before being inserted. */
// The standard "open in new" glyph (Material Design's open_in_new) - a
// square outline with an arrow breaking out of its top-right corner. This
// is the universally recognised "opens elsewhere" icon, more legible at 11px
// than a bare "↗" character (which renders inconsistently thin/off-baseline
// across fonts) and matches what the request asked for specifically.
const OPEN_IN_NEW_SVG =
  '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" style="flex-shrink:0;">' +
  '<path d="M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z"/>' +
  "</svg>";

// Same font stack as the app's body/UI text (tailwind.config.ts fontFamily.sans)
// so the popup reads as part of the app, not a browser-default fallback.
const POPUP_FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif";

/** A place's kind in a few words, for its card. */
const KIND_NAMES: Record<MapKind, string> = {
  train: "Train station",
  metro: "Metro station",
  tram: "Tram stop",
  bus: "Bus stop",
  port: "Port or ferry",
  airport: "Airport",
  intlAirport: "International airport",
  localAirport: "Local airport",
  nursery: "Nursery or day care",
  school: "School",
  university: "University",
  careHome: "Care home",
  hospital: "Hospital",
  beach: "Beach",
  lakeBeach: "Lake beach",
  mountain: "Mountain",
  forest: "Forest",
  large: "City",
  capital: "Capital",
};

/** A spot saved in this browser (lib/spots.ts): a small round badge with a
  heart, its name on hover. */
function createSavedSpotElement(name: string | null): HTMLDivElement {
  const el = document.createElement("div");
  el.title = name ? `${name} - a spot you saved` : "A spot you saved";
  el.style.cssText =
    `width:18px;height:18px;border-radius:9999px;background:#fff;border:2px solid ${SPOT_COLOR};` +
    "box-shadow:0 1px 2px rgba(30,26,22,0.35);cursor:pointer;display:flex;align-items:center;justify-content:center;";
  el.innerHTML = `<svg viewBox="0 0 24 24" width="10" height="10" fill="${SPOT_COLOR}" aria-hidden="true"><path d="M12 20.3s-7.6-4.6-9.2-9.4C1.6 7.3 3.7 4.2 7 4.2c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.3 0 5.4 3.1 4.2 6.7-1.6 4.8-9.2 9.4-9.2 9.4z"/></svg>`;
  return el;
}

/** The card that opens on a tapped icon (2026-10-29, on request): its name,
 *  what it is and how far from the centre, and a link to Google Maps (by
 *  name - its listing, reviews and hours - or by its point when unnamed). */
function placeCardHtml(name: string, kind: MapKind, distance: string, lat: number, lng: number, areaName?: string): string {
  // Laid out by .piltri-place-card (globals.css): the kind's icon, the
  // name, the kind in its colour, the distance, the link (2026-10-30, on
  // request: clearer, aligned, a clean close button).
  return (
    `<div class="piltri-place-card">` +
    `<div class="piltri-place-card-head"><img src="${mapIconUrl(kind)}" width="28" height="28" alt="">` +
    `<div><div class="piltri-place-card-name">${escapeHtml(name || KIND_NAMES[kind])}</div>` +
    `<div class="piltri-place-card-kind" style="color:${mapIconColor(kind)}">${escapeHtml(KIND_NAMES[kind])}</div></div></div>` +
    `<div class="piltri-place-card-meta">${escapeHtml(distance)} from the centre</div>` +
    `<a href="${googleMapsSearchUrl(name ? [name, areaName].filter(Boolean).join(", ") : `${lat.toFixed(5)},${lng.toFixed(5)}`)}" target="_blank" rel="noopener noreferrer" class="piltri-popup-link" ` +
    `style="display:inline-flex; align-items:center; gap:4px;">Open in Google Maps${OPEN_IN_NEW_SVG}</a>` +
    `<a href="${streetViewUrl({ lat, lng })}" target="_blank" rel="noopener noreferrer" class="piltri-popup-link" ` +
    `style="display:inline-flex; align-items:center; gap:4px; margin-left:10px;">Street View${OPEN_IN_NEW_SVG}</a>` +
    `</div>`
  );
}

function popupHtml(label: string | undefined, fallbackText: string): string {
  const text = escapeHtml(label ?? fallbackText);
  if (!label) return `<div style="font:12px ${POPUP_FONT};">${text}</div>`;
  // The link uses the .piltri-popup-link class (globals.css) rather than
  // inline styles for its colour/hover state - Tailwind's hover: variant
  // isn't available inside a plain HTML string, so this reproduces the same
  // font/colour/hover-underline look as PinPanel's place-name buttons via a
  // real CSS rule instead.
  return (
    `<div style="font:12px ${POPUP_FONT}; max-width:170px;">` +
    `<div style="font-weight:600; margin-bottom:3px;">${text}</div>` +
    `<a href="${googleMapsSearchUrl(label)}" target="_blank" rel="noopener noreferrer" class="piltri-popup-link" ` +
    `style="display:inline-flex; align-items:center; gap:4px;">` +
    `Google Maps${OPEN_IN_NEW_SVG}</a>` +
    `</div>`
  );
}

function circlePolygon(centerLat: number, centerLng: number, radiusKm: number, points = 64): GeoJSON.Feature {
  const coords: [number, number][] = [];
  const earthRadiusKm = 6371;
  const latRad = (centerLat * Math.PI) / 180;
  const lngRad = (centerLng * Math.PI) / 180;
  const angularDistance = radiusKm / earthRadiusKm;

  for (let i = 0; i <= points; i++) {
    const bearing = ((i * 360) / points) * (Math.PI / 180);
    const pointLatRad = Math.asin(
      Math.sin(latRad) * Math.cos(angularDistance) +
        Math.cos(latRad) * Math.sin(angularDistance) * Math.cos(bearing)
    );
    const pointLngRad =
      lngRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latRad),
        Math.cos(angularDistance) - Math.sin(latRad) * Math.sin(pointLatRad)
      );
    coords.push([(pointLngRad * 180) / Math.PI, (pointLatRad * 180) / Math.PI]);
  }

  return { type: "Feature", geometry: { type: "Polygon", coordinates: [coords] }, properties: {} };
}

/**
 * MapLibre map (OpenFreeMap tiles). Sits behind the score panel / pin panel;
 * clicking anywhere on it drops a pin and triggers pin mode.
 *
 * Rendered exactly once by the parent (never remounted when toggling pin
 * mode) — the parent only changes this component's *container* width via
 * CSS, and the ResizeObserver below handles telling the map to resize and
 * recentre itself. Remounting on every pin toggle was the earlier cause of
 * the dropped-pin marker seeming to disappear and the map view resetting.
 */
export function MapView({
  lat,
  lng,
  zoom = 10,
  outline,
  onMapClick,
  pinnedCoords,
  destinationCoords,
  pickingDestination = false,
  onDestinationPick,
  onRouteInfo,
  reservedBottomPx = 0,
  compact = false,
  focus = null,
  onCloseFocus,
  expanded = false,
  onToggleExpanded,
  collapseTo = null,
  loadInside,
  areaName,
  insideFigures,
  placeId,
  initialSpots,
  countryCode,
  photo,
  cornerBottom,
  countryName,
  sidePanelOpen = false,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const destMarkerRef = useRef<maplibregl.Marker | null>(null);
  // Whether a route was actually drawn on the last pass through the route
  // effect below - lets it tell "destination just got cleared" apart from
  // "no destination has ever been set yet" so it only flies back to the pin
  // focus in the former case.
  const hadRouteRef = useRef(false);
  const mapLoadedRef = useRef(false);
  // The searched place's framing, to come back to once a figure's place
  // (focus) is closed.
  const areaBoundsRef = useRef<maplibregl.LngLatBounds | null>(null);
  // The view before the map was expanded, to go back to (see the expanded
  // layout effect); and whether the camera is already on its way there
  // (collapsing).
  const preExpandCameraRef = useRef<{ center: maplibregl.LngLat; zoom: number } | null>(null);
  const headingBackRef = useRef(false);
  const collapsing = collapseTo != null;
  // The map's height before its latest change of size - a phone's slot,
  // read as the map fills the screen (the curtain opens from it).
  const lastHeightRef = useRef(0);
  // What rides the curtain's edge (the locator, the credit line) and the
  // lists that fade as it closes.
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const locatorWrapRef = useRef<HTMLDivElement | null>(null);
  const curtainRef = useRef<Animation[]>([]);
  // The expanded layout effect framed the map in this commit: the focus
  // effect, running after it, doesn't start the same move again (two moves
  // at once restart each other - the jolts, 2026-11-07).
  const framedThisCommitRef = useRef(false);
  // Read when a frame is worked out, which can be later than the render
  // that asked for it (a route arriving, the outline loading).
  const focusRef = useRef<MapFocus | null>(focus);
  focusRef.current = focus;
  const compactRef = useRef(compact);
  compactRef.current = compact;
  const sidePanelRef = useRef(sidePanelOpen);
  sidePanelRef.current = sidePanelOpen;
  // A Yes's places from the map's tiles, as they arrive (null: none being
  // looked for - a distance, or a kind the tiles don't hold).
  const [tilePlaces, setTilePlaces] = useState<{ places: MapPlace[]; done: boolean } | null>(null);
  // The same, with the focus they're for - read by the focus effect, which
  // redraws when the map changes size.
  const tilePlacesRef = useRef<{ focus: MapFocus; places: MapPlace[] } | null>(null);
  // The layer list: the kinds ticked, whether it's open, and whether the
  // map is close enough to show every place in view (DETAIL_ZOOM).
  const [layerKinds, setLayerKinds] = useState<NearbyKind[]>([]);
  // How many of each ticked kind are drawn, and from where: the city's list
  // (dataset) or the tiles within 5 km - for its line in the shown box.
  const [layerCounts, setLayerCounts] = useState<Partial<Record<NearbyKind, { n: number; from: "list" | "tiles" }>>>({});
  const [layersOpen, setLayersOpen] = useState(false);
  // The list only on the expanded map (2026-10-30, owner): there's room for
  // it, and it's the same on a phone and a computer. The button on the
  // page's map expands it with the list open.
  const listHere = expanded || !onToggleExpanded;
  const listShown = layersOpen && listHere;
  const listShownRef = useRef(listShown);
  listShownRef.current = listShown;
  // Which buttons expanded the map from the page (2026-10-30 and 11-06,
  // owner): the filters', the spot's and the address search's - each on
  // its own (2026-11-12, owner: "each button working independently, and if
  // all ticked together it should still work"). Turning the last of them
  // off takes it back into the page. Null: it stays - expanded with its
  // own button, or touched (it's being looked at).
  type ExpandButton = "list" | "spot" | "address" | "corner";
  const expandedByRef = useRef<Set<ExpandButton> | null>(null);
  /** A button turned on: it expands the map from the page, or joins the
   *  ones that did. */
  const expandFor = (button: ExpandButton) => {
    if (!listHere) {
      expandedByRef.current = new Set([button]);
      onToggleExpanded?.();
    } else {
      expandedByRef.current?.add(button);
    }
  };
  /** A button turned off: back into the page if it was the last one. */
  const releaseFor = (button: ExpandButton, shrink = true) => {
    const by = expandedByRef.current;
    if (!by) return;
    by.delete(button);
    if (by.size > 0) return;
    expandedByRef.current = null;
    if (shrink) onToggleExpanded?.();
  };
  // For the map's own listeners, set up once.
  const releaseForRef = useRef(releaseFor);
  releaseForRef.current = releaseFor;
  // Spots (2026-10-31, owner): waiting for a tap to place the spot or a
  // second one; the spots; the card's nearest places; which line's journey
  // is on the map and that journey by road; the spots saved in this
  // browser; "Link copied".
  const [spotMode, setSpotMode] = useState<"a" | "b" | null>(null);
  const spotModeRef = useRef(spotMode);
  spotModeRef.current = spotMode;
  /** Street View (2026-11-29, owner: "as Google"): the button waits for a
   *  tap on a street, which opens Google Street View there. */
  const [streetMode, setStreetMode] = useState(false);
  const streetModeRef = useRef(streetMode);
  streetModeRef.current = streetMode;
  // The address box, opened with its own button (components/explore/
  // AddressSearch.tsx, 2026-11-11): an address picked becomes the spot.
  const [addressOpen, setAddressOpen] = useState(false);
  const [spotA, setSpotA] = useState<SpotPoint | null>(null);
  const [spotB, setSpotB] = useState<SpotPoint | null>(null);
  const [spotNearest, setSpotNearest] = useState<{ key: string; kind: MapKind; label: string; name: string; lat: number; lng: number }[] | null>(null);
  const [spotTarget, setSpotTarget] = useState<string | null>(null);
  const [spotJourney, setSpotJourney] = useState<{ km: number; minutes: number; mode: "car" | "foot" } | "finding" | null>(null);
  const [savedSpots, setSavedSpots] = useState<SavedSpot[]>([]);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const spotMarkersRef = useRef<maplibregl.Marker[]>([]);
  const spotCardRef = useRef<HTMLDivElement | null>(null);
  // Spots from a link, framed once the place's own framing is done.
  const linkSpotsRef = useRef(false);
  const [detailed, setDetailed] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  /** The map's cursor off the icons: the spot's own pin while a tap places
   *  or moves a spot (2026-11-11, owner: not the black crosshair). */
  const restingCursorRef = useRef<() => string>(() => "");
  restingCursorRef.current = () => (streetMode ? "crosshair" : spotMode === "b" ? SECOND_PIN_CURSOR : spotMode || spotA ? PIN_CURSOR : onMapClick ? "pointer" : "");
  // A Yes being shown counts as ticked in the layer list (2026-10-29, on
  // request: tap a Yes, expand the map - it's already ticked).
  const focusKind = focus?.style === "pin" && focus.kind !== "capital" ? focus.kind : null;
  const listKinds: readonly NearbyKind[] = loadInside ? INSIDE_KINDS : MAP_LAYER_KINDS;
  const toggleLayer = (kind: NearbyKind) => {
    if (kind === focusKind) {
      setLayerKinds((kinds) => kinds.filter((k) => k !== kind));
      onCloseFocus?.();
    } else {
      setLayerKinds((kinds) => (kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind]));
    }
  };
  // The journey along the roads for a distance figure: its bounds (framed
  // with the place), the chip's "35 km · 35 min by car", and which focus
  // it's for (a reply for an earlier tap is dropped).
  const routeBoundsRef = useRef<maplibregl.LngLatBounds | null>(null);
  const routeTokenRef = useRef(0);
  const [routeInfo, setRouteInfo] = useState<string | null>(null);
  const { prefs } = useUnitPreferences();
  // What a tapped icon's card reads (its listener is set up once).
  const cardContextRef = useRef({ lat, lng, prefs, areaName });
  cardContextRef.current = { lat, lng, prefs, areaName };
  // Asymmetric padding keeps what's framed clear of the floating left
  // column - and of the section panel beside it while one is open
  // (2026-11-07, owner: the place looked small - room used to be kept for
  // the panel all the time; now the map glides across as it opens) - never
  // more than the map can spare; compact (mobile) layout has nothing
  // floating over the map, so it uses small symmetric padding.
  // extraRight: room for a flag's name, which sits to its right.
  // The layer list opening doesn't move the map (2026-10-30, owner).
  const leftRoom = (width: number, panelOpen: boolean) => Math.max(60, Math.min(panelOpen ? 784 : 384, width - 420));
  const framePadding = (map: maplibregl.Map, extraTop = 0, extraRight = 0): maplibregl.PaddingOptions => {
    // Even on every side, so the place is in the very middle (2026-10-30,
    // owner).
    if (compactRef.current) return { top: 40 + extraTop, bottom: 40 + extraTop, left: 40 + extraRight, right: 40 + extraRight };
    const left = leftRoom(map.getContainer().clientWidth, sidePanelRef.current);
    return { top: 60 + extraTop, bottom: 60, left, right: 60 + extraRight };
  };
  /** A Yes (MapFocus style "pin") in one view: the circle its places are
   *  counted in, where the map shows them all - not the whole outline,
   *  which for London is 40 km across (2026-10-28) - widened for any of
   *  the dataset's places outside it. */
  const yesView = (focused: MapFocus) => {
    if (focused.complete && areaBoundsRef.current) {
      const bounds = new maplibregl.LngLatBounds(areaBoundsRef.current.getSouthWest(), areaBoundsRef.current.getNorthEast());
      for (const p of focused.points) bounds.extend([p.lng, p.lat]);
      return bounds;
    }
    const circle = (circlePolygon(lat, lng, focused.kind === "capital" ? AREA_RADIUS_KM : yesRadiusKm(focused.kind)).geometry as GeoJSON.Polygon).coordinates[0];
    const bounds = new maplibregl.LngLatBounds();
    for (const c of circle) bounds.extend(c as [number, number]);
    for (const p of focused.points) bounds.extend([p.lng, p.lat]);
    return bounds;
  };
  /** Room on the right for the labels: less on a phone, where the map
   *  hides those that don't fit. */
  const flagLabelPx = () => (compactRef.current ? 40 : 110);
  /** The whole country, while the map shows it (openCountry). */
  const countryViewRef = useRef<{ bounds: CountryBounds; maxZoom: number } | null>(null);
  /** The place's own framing, whatever is on it: the whole country while
   *  it's shown, a Yes's places, a distance's journey, a shared link's
   *  spots, else the place's outline. Every button and every change of
   *  size frames through here, in one move on the shared curve
   *  (2026-11-07, owner: "align strictly"). */
  const homeFrame = (map: maplibregl.Map): { bounds: maplibregl.LngLatBounds; padding: maplibregl.PaddingOptions; maxZoom?: number } | null => {
    const country = countryViewRef.current;
    if (country) return { bounds: new maplibregl.LngLatBounds(country.bounds), padding: framePadding(map), maxZoom: country.maxZoom };
    const focused = focusRef.current;
    const current = focused?.points[0];
    if (focused && current && focused.style === "pin") {
      return { bounds: yesView(focused), padding: framePadding(map, compactRef.current ? 50 : 0, flagLabelPx()) };
    }
    if (current) {
      const { lat: clat, lng: clng } = cardContextRef.current;
      const bounds = new maplibregl.LngLatBounds([clng, clat], [clng, clat]).extend([current.lng, current.lat]);
      if (routeBoundsRef.current) bounds.extend(routeBoundsRef.current);
      // Room for the chip above and the flag's name beside it.
      return { bounds, padding: framePadding(map, compactRef.current ? 50 : 20, flagLabelPx()), maxZoom: 15 };
    }
    const { a, b } = spotsRef.current;
    if (linkSpotsRef.current && a) {
      const bounds = new maplibregl.LngLatBounds([a.lng, a.lat], [a.lng, a.lat]);
      if (b) bounds.extend([b.lng, b.lat]);
      return { bounds, padding: spotPadding(map), maxZoom: 15 };
    }
    return areaBoundsRef.current ? { bounds: areaBoundsRef.current, padding: framePadding(map) } : null;
  };
  const frameHome = (map: maplibregl.Map, ms?: number) => {
    const frame = homeFrame(map);
    settlePadding(map);
    if (frame) map.fitBounds(frame.bounds, { padding: frame.padding, ...(frame.maxZoom != null && { maxZoom: frame.maxZoom }), ...cameraMotion(ms) });
  };
  const NO_PADDING = { top: 0, right: 0, bottom: 0, left: 0 };
  /** Lets go of padding a glide left on the map when something cut it short
   *  (the curtain's, on a phone), without moving what's on screen - a
   *  framing adds the map's own padding to its own (2026-11-16: an address
   *  on a phone landed near the top). Called before every framing. */
  const settlePadding = (map: maplibregl.Map) => {
    const p = map.getPadding();
    if (!p.top && !p.right && !p.bottom && !p.left) return;
    const box = map.getContainer();
    map.jumpTo({ center: map.unproject([box.clientWidth / 2, box.clientHeight / 2]), padding: NO_PADDING });
  };
  /** The curtain's companions, on the map's own pace and curve: the layer
   *  that carries the locator and the credit line follows the curtain's
   *  edge from one height to the other, and the locator grows or shrinks
   *  between its two sizes. */
  const runCurtain = (fromHeight: number, toHeight: number) => {
    for (const a of curtainRef.current) a.cancel();
    if (prefersReducedMotion()) return;
    const timing: KeyframeAnimationOptions = { duration: MOTION_MS, easing: MOTION_CSS, fill: "forwards" };
    // (The corner's squares and the buttons stay where they are: both hang
    // from the map's top on a phone - 2026-11-17, owner.)
    const anims: Animation[] = [];
    if (overlayRef.current) anims.push(overlayRef.current.animate([{ height: `${fromHeight}px` }, { height: `${toHeight}px` }], timing));
    // Opening: let go at the end (the layer's own size takes over).
    if (toHeight > fromHeight) for (const a of anims) a.onfinish = () => a.cancel();
    curtainRef.current = anims;
  };
  // Camera position from just before a pin was dropped, so closing the pin
  // can fly back to the same view rather than staying zoomed in on it.
  const preDropCameraRef = useRef<{ center: maplibregl.LngLat; zoom: number } | null>(null);
  // The map's own click listener is registered once, in the mount-only
  // effect below, so it can't close over fresh props on every render - kept
  // up to date via this ref instead (updated by its own effect further
  // down) so a click always sees the latest onMapClick from the parent.
  const onMapClickRef = useRef(onMapClick);
  useEffect(() => {
    onMapClickRef.current = onMapClick;
  }, [onMapClick]);
  const onDestinationPickRef = useRef(onDestinationPick);
  useEffect(() => {
    onDestinationPickRef.current = onDestinationPick;
  }, [onDestinationPick]);
  const pickingDestinationRef = useRef(pickingDestination);
  useEffect(() => {
    pickingDestinationRef.current = pickingDestination;
  }, [pickingDestination]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE_URL,
      center: [lng, lat],
      zoom,
      attributionControl: false,
      // Lighter to draw (2026-11-28, owner: the map felt slow): at most two
      // pixels per CSS pixel (phones are 3: over twice the work for no
      // visible gain), quicker label fade-ins, and a flat map - no tilting
      // or turning, which only ever happened by accident.
      pixelRatio: Math.min(typeof window === "undefined" ? 1 : window.devicePixelRatio || 1, 2),
      fadeDuration: 150,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      maxPitch: 0,
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    labelsInEnglish(map);

    map.addControl(new CityZoomControl(() => [cardContextRef.current.lng, cardContextRef.current.lat]), "top-right");
    // The credit OpenStreetMap's licence asks for is a line in the corner
    // (MapCredit, below) rather than MapLibre's control.

    // Shared by both click branches below (main pin and destination pin) -
    // resolves whatever labelled map feature (if any) sits at/near a click,
    // so either pin can snap to "the coffee shop" itself rather than just
    // the raw pixel the cursor happened to land on. Previously this only
    // ran for the destination/second-pin branch; the main pin got no
    // snapping or name resolution at all, which is what this unifies.
    async function resolveClickedFeature(
      e: maplibregl.MapMouseEvent
    ): Promise<{ point: { lat: number; lng: number }; name: string | null }> {
      const clickPoint = { lat: e.lngLat.lat, lng: e.lngLat.lng };

      // Attempt 1: whatever labelled feature is directly under the click -
      // a POI icon/label, a transit stop, a neighbourhood name. Restricted
      // to `symbol` layers, since that's how vector map styles render every
      // POI/place/transit label - naturally excludes things like the filled
      // research-area polygon or the route line. A small box around the
      // click (not just the single pixel) gives real clicks some hit-test
      // tolerance.
      //
      // Guarded on mapLoadedRef + try/catch: queryRenderedFeatures throws
      // ("Style is not done loading") if called before the style has
      // finished loading, which a click can easily beat on a slow
      // connection or right after navigating in. Before this click handler
      // was unified across both pins, the main/first pin never called this
      // at all, so it was immune - now every click does, which is what
      // turned a rare edge case into "the very first pin doesn't appear
      // anymore" (that first click is exactly the one most likely to land
      // before the style is ready). Falling through to attempt 2 (or the
      // plain click) instead of letting this throw is the actual fix.
      if (mapLoadedRef.current) {
        try {
          const HIT_TOLERANCE_PX = 8;
          const hitBox: [maplibregl.PointLike, maplibregl.PointLike] = [
            [e.point.x - HIT_TOLERANCE_PX, e.point.y - HIT_TOLERANCE_PX],
            [e.point.x + HIT_TOLERANCE_PX, e.point.y + HIT_TOLERANCE_PX],
          ];
          // The basemap's labels only - not Piltri's own icons drawn on top.
          const hit = map
            .queryRenderedFeatures(hitBox)
            .find((f) => f.layer?.type === "symbol" && !f.layer.id.startsWith("piltri-") && englishName(f.properties ?? {}).trim());
          if (hit) {
            const name = englishName(hit.properties ?? {}).trim() || null;
            const point =
              hit.geometry.type === "Point" ? { lat: hit.geometry.coordinates[1], lng: hit.geometry.coordinates[0] } : clickPoint;
            return { point, name };
          }
        } catch {
          // Style genuinely not ready, or the query itself failed for some
          // other reason - fall through to attempt 2 rather than losing the
          // click entirely.
        }
      }

      // A click that doesn't land on a rendered label just keeps its raw
      // coordinates, and PinPanel names the spot from the nearest town.
      return { point: clickPoint, name: null };
    }

    /** Whether a tap landed on one of Piltri's icons (a place's card, or
     *  one of the spot's nearest places). */
    const hitsIcon = (point: maplibregl.Point): boolean => {
      if (!mapLoadedRef.current) return false;
      const layers = [`${SPOT_NEAR_ID}-icons`, `${FOCUS_POINTS_ID}-icons`, `${LAYERS_SOURCE_ID}-icons`, ...MAP_LAYER_KINDS.map(osmLayerId)].filter((id) => map.getLayer(id));
      try {
        return map.queryRenderedFeatures([[point.x - 10, point.y - 10], [point.x + 10, point.y + 10]], { layers }).length > 0;
      } catch {
        return false;
      }
    };

    map.on("click", async (e) => {
      // Waiting for a street: Google Street View there, in a new tab
      // (opened before any await, so it counts as the tap's own).
      if (streetModeRef.current) {
        window.open(streetViewUrl({ lat: e.lngLat.lat, lng: e.lngLat.lng }), "_blank", "noopener,noreferrer");
        setStreetMode(false);
        return;
      }
      // Placing a spot: exactly where tapped, named after what's under it.
      // With a spot on the map, any tap moves it there (2026-11-07, owner:
      // "without having to click on the cross") - except a tap on an icon,
      // which opens that place's card, or picks the journey to one of the
      // spot's nearest places.
      const placing = spotModeRef.current;
      const moving = !placing && !!spotsRef.current.a;
      if (moving && hitsIcon(e.point)) return;
      if (placing || moving) {
        linkSpotsRef.current = false;
        const tapped = { lat: e.lngLat.lat, lng: e.lngLat.lng };
        const takeName = (name: string | null) => {
          // A slower lookup for an earlier tap doesn't rename a later spot.
          const current = placing === "b" ? spotsRef.current.b : spotsRef.current.a;
          if (current && current.lat === tapped.lat && current.lng === tapped.lng) (placing === "b" ? setSpotB : setSpotA)({ ...tapped, name });
        };
        if (placing === "a") {
          // A new spot starts afresh.
          setSpotA({ ...tapped, name: null });
          setSpotB(null);
          setSpotTarget(null);
        } else if (placing === "b") {
          setSpotB({ ...tapped, name: null });
          setSpotTarget("second");
        } else {
          // Moved: the second spot and the chosen journey stay.
          setSpotA({ ...tapped, name: null });
        }
        if (placing) setSpotMode(null);
        spotsRef.current = placing === "b" ? { ...spotsRef.current, b: { ...tapped, name: null } } : { ...spotsRef.current, a: { ...tapped, name: null } };
        // Zoomed out, what's under a tap is a town's label ("London"), not
        // the spot's street or place. Named once found - the spot moves at
        // once.
        if (map.getZoom() >= SPOT_NAME_MIN_ZOOM) resolveClickedFeature(e).then(({ name }) => takeName(name)).catch(() => {});
        return;
      }
      if (!onMapClickRef.current && !pickingDestinationRef.current) return; // view-only map
      // Belt-and-braces fallback: whatever goes wrong inside feature
      // resolution (network hiccup, an unforeseen map error, etc.), the
      // click itself should never be silently dropped - worst case, the pin
      // just lands on the raw coordinates with no resolved name, exactly
      // like it always did before snap-to-label existed.
      const clickPoint = { lat: e.lngLat.lat, lng: e.lngLat.lng };
      const { point, name } = await resolveClickedFeature(e).catch(() => ({ point: clickPoint, name: null }));
      if (!pickingDestinationRef.current) {
        onMapClickRef.current?.(point, name);
      } else {
        onDestinationPickRef.current?.(point, name);
      }
    });

    // Pointer (hand) cursor everywhere on the map, not the map's default
    // grab/drag cursor - clicking the map is always a meaningful action
    // here (drop a pin, or pick a directions target), so it should read as
    // clickable the same way the place-name buttons in PinPanel do, rather
    // than implying it's just a pannable surface. (A view-only map keeps
    // the default drag cursor.)
    if (onMapClick) map.getCanvas().style.cursor = "pointer";
    map.on("zoomend", () => setDetailed(map.getZoom() >= DETAIL_ZOOM));
    // Moved by hand (drag, wheel, the zoom buttons): a shared link's spots
    // no longer hold the framing.
    map.on("movestart", (e) => {
      if ((e as { originalEvent?: Event }).originalEvent) linkSpotsRef.current = false;
    });
    // Touching the map means the expanded map is being looked at: it stays
    // expanded when the filter bar's button is turned off (expandedByRef).
    // The bar itself stays - it's a row of buttons, not a window over the
    // map (2026-11-11, owner).
    const lookedAt = () => {
      if (!listShownRef.current || spotModeRef.current) return;
      expandedByRef.current = null;
    };
    map.on("mousedown", lookedAt);
    map.on("touchstart", lookedAt);

    map.on("load", () => {
      mapLoadedRef.current = true;
      // The "liberty" style's colours are more saturated than fits the
      // "elegant, book cover" tone: toned down colour by colour, so what
      // we draw on top - the place icons - keeps its own (lib/mapColors.ts;
      // a filter on the whole canvas until 2026-10-29). The lines and
      // fills below keep that muted look through muteColor.
      muteBasemap(map);
      emphasizeStreets(map);
      // More names at a city's own zoom (2026-10-29, on request: "names of
      // key streets, buildings, stations"): the style shows main roads'
      // from 12.2, streets' and places' of interest from 15 - a city page
      // opens around 12-13. Labels that don't fit are still left out.
      for (const [id, minzoom] of EARLIER_LABELS) if (map.getLayer(id)) map.setLayerZoomRange(id, minzoom, 24);
      if (map.getLayer("label_other")) {
        map.setLayoutProperty("label_other", "text-size", QUARTER_LABEL_SIZE as any);
        map.setPaintProperty("label_other", "text-color", "#4A4238");
      }
      // Start with an empty source rather than the fallback circle — the
      // boundary effect below fills it in as soon as it knows the real
      // shape (or, failing that, the circle). Pre-drawing the circle here
      // caused a visible flash of the old small circle before the real
      // boundary (or a correctly-sized fallback) replaced it.
      // Every outline drawn alike (2026-10-14, on request) - an official
      // boundary, a built-up area or the 5 km circle. Restyled 2026-11-07
      // (owner: "super classy and modern"): the world outside under a warm
      // paper veil, the place itself left crisp, and its edge a fine line in
      // Piltri's amber - full colour, not the basemap's muted tones - on a
      // white casing with a soft amber glow, a touch bolder as you zoom in.
      const byZoom = (far: number, city: number, close: number) => ["interpolate", ["linear"], ["zoom"], 8, far, 12, city, 15, close] as any;
      map.addSource(MASK_SOURCE_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: `${MASK_SOURCE_ID}-fill`,
        type: "fill",
        source: MASK_SOURCE_ID,
        paint: { "fill-color": "#F5F1EB", "fill-opacity": 0.6 },
      });
      map.addSource(AREA_SOURCE_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: `${AREA_SOURCE_ID}-glow`,
        type: "line",
        source: AREA_SOURCE_ID,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#C77D1A", "line-width": byZoom(10, 14, 22), "line-blur": byZoom(7, 9, 14), "line-opacity": 0.3 },
      });
      map.addLayer({
        id: `${AREA_SOURCE_ID}-line-halo`,
        type: "line",
        source: AREA_SOURCE_ID,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#FFFFFF", "line-width": byZoom(3.5, 4.5, 5.5), "line-opacity": 0.9 },
      });
      map.addLayer({
        id: `${AREA_SOURCE_ID}-line`,
        type: "line",
        source: AREA_SOURCE_ID,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": "#A0600E", "line-width": byZoom(1.5, 2.2, 3) },
      });

      // The line from the centre to a distance figure's place ("nearest
      // beach") - empty until one is shown (see the focus effect below);
      // the place itself is a flag marker.
      map.addSource(FOCUS_SOURCE_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: `${FOCUS_SOURCE_ID}-line`,
        type: "line",
        source: FOCUS_SOURCE_ID,
        filter: ["==", ["geometry-type"], "LineString"],
        layout: { "line-cap": "round" },
        paint: { "line-color": muteColor("#1E1A16"), "line-width": 2.5, "line-opacity": 0.75, "line-dasharray": [1.5, 1.5] },
      });
      map.addSource(FOCUS_ROUTE_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] }, attribution: ROUTE_ATTRIBUTION });
      map.addLayer({
        id: `${FOCUS_ROUTE_ID}-casing`,
        type: "line",
        source: FOCUS_ROUTE_ID,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": muteColor("#FFFFFF"), "line-width": 7, "line-opacity": 0.9 },
      });
      map.addLayer({
        id: FOCUS_ROUTE_ID,
        type: "line",
        source: FOCUS_ROUTE_ID,
        layout: { "line-cap": "round", "line-join": "round" },
        // Blue, so the journey never reads as part of the amber outline.
        paint: { "line-color": muteColor("#3B6E8F"), "line-width": 3.5 },
      });
      // The spot's nearest places: fine lines out to them (the chosen one's
      // journey is drawn instead), under everything else of the spot's.
      map.addSource(SPOT_NEAR_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: `${SPOT_NEAR_ID}-lines`,
        type: "line",
        source: SPOT_NEAR_ID,
        filter: ["all", ["==", ["geometry-type"], "LineString"], ["!=", ["get", "chosen"], true]],
        layout: { "line-cap": "round" },
        paint: { "line-color": "#6B5A45", "line-width": 1.2, "line-opacity": 0.45, "line-dasharray": [1, 2.2] },
      });
      // A spot's journey: the same look - dashed while it's the straight
      // line, solid along the roads.
      map.addSource(SPOT_ROUTE_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] }, attribution: ROUTE_ATTRIBUTION });
      map.addLayer({
        id: `${SPOT_ROUTE_ID}-casing`,
        type: "line",
        source: SPOT_ROUTE_ID,
        filter: ["!=", ["get", "straight"], true],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": muteColor("#FFFFFF"), "line-width": 7, "line-opacity": 0.9 },
      });
      map.addLayer({
        id: SPOT_ROUTE_ID,
        type: "line",
        source: SPOT_ROUTE_ID,
        filter: ["!=", ["get", "straight"], true],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": muteColor(SECOND_SPOT_COLOR), "line-width": 3.5 },
      });
      map.addLayer({
        id: `${SPOT_ROUTE_ID}-straight`,
        type: "line",
        source: SPOT_ROUTE_ID,
        filter: ["==", ["get", "straight"], true],
        layout: { "line-cap": "round" },
        paint: { "line-color": muteColor("#1E1A16"), "line-width": 2.5, "line-opacity": 0.75, "line-dasharray": [1.5, 1.5] },
      });
      // A figure's places: a dot for every one, and its icon and name
      // where they fit (nearest first).
      addMapIcons(map);
      map.addSource(FOCUS_CIRCLE_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: FOCUS_CIRCLE_ID,
        type: "line",
        source: FOCUS_CIRCLE_ID,
        paint: { "line-color": muteColor("#1E1A16"), "line-width": 1.5, "line-opacity": 0.55, "line-dasharray": [3, 2] },
      });
      // The layer list's places: zoomed out, those read for the 5 km
      // around the centre; from DETAIL_ZOOM, the tiles' own, anywhere.
      map.addSource(LAYERS_SOURCE_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: `${LAYERS_SOURCE_ID}-icons`,
        type: "symbol",
        source: LAYERS_SOURCE_ID,
        maxzoom: DETAIL_ZOOM,
        layout: {
          ...PLACE_ICON_LAYOUT,
          "icon-image": ["get", "icon"],
          "symbol-sort-key": ["get", "rank"],
          "text-field": PLACE_NAMES_SHOWN ? ["case", ["to-boolean", ["get", "quiet"]], "", ["get", "name"]] : "",
        } as any,
        paint: PLACE_ICON_PAINT as any,
      });
      for (const kind of MAP_LAYER_KINDS) {
        const filter = osmPoiFilter(kind) as any;
        map.addLayer({
          id: osmLayerId(kind),
          type: "symbol",
          source: "openmaptiles",
          "source-layer": "poi",
          minzoom: DETAIL_ZOOM,
          filter,
          // The tiles' own places (bus stops above all - hundreds in a
          // town): named from street level only, so the city's own places
          // (stations, schools, hospitals) keep their names around them.
          layout: { ...PLACE_ICON_LAYOUT, visibility: "none", "icon-image": mapIconId(kind), "text-field": PLACE_NAMES_SHOWN ? ["step", ["zoom"], "", 15, ["get", "name"]] : "" } as any,
          paint: { ...PLACE_ICON_PAINT, "text-color": mapLabelColor(kind) } as any,
        });
      }
      map.addSource(FOCUS_POINTS_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: `${FOCUS_POINTS_ID}-icons`,
        type: "symbol",
        source: FOCUS_POINTS_ID,
        layout: { ...PLACE_ICON_LAYOUT, "icon-image": ["get", "icon"], "symbol-sort-key": ["get", "rank"] } as any,
        paint: PLACE_ICON_PAINT as any,
      });
      // The spot's nearest places, on top: each one's icon, and what it is
      // and how far, as on the card (names where there's room).
      map.addLayer({
        id: `${SPOT_NEAR_ID}-icons`,
        type: "symbol",
        source: SPOT_NEAR_ID,
        filter: ["==", ["geometry-type"], "Point"],
        layout: {
          "icon-image": ["get", "icon"],
          "icon-size": 0.85,
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
          "symbol-sort-key": ["get", "rank"],
          "text-field": ["format", ["get", "what"], { "font-scale": 0.92 }, "\n", {}, ["get", "far"], { "font-scale": 1.05 }],
          "text-font": ["Noto Sans Regular"],
          "text-size": 11,
          // Beside its icon on whichever side is free - nearby places
          // crowd together around a spot.
          "text-variable-anchor": ["left", "right", "top", "bottom"],
          "text-radial-offset": 1.1,
          "text-justify": "auto",
          "text-optional": true,
        } as any,
        paint: { "text-color": "#2B241D", "text-halo-color": "#FFFFFF", "text-halo-width": 1.8, "text-halo-blur": 0.3 },
      });
      // Tapping one shows the journey to it, as tapping its line on the card.
      map.on("click", `${SPOT_NEAR_ID}-icons`, (e) => {
        const key = e.features?.[0]?.properties?.key;
        if (typeof key === "string") setSpotTarget((current) => (current === key ? null : key));
      });
      map.on("mouseenter", `${SPOT_NEAR_ID}-icons`, () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", `${SPOT_NEAR_ID}-icons`, () => (map.getCanvas().style.cursor = restingCursorRef.current()));
      // Tapping an icon opens its card.
      const card = new maplibregl.Popup({ offset: 14, closeButton: true, maxWidth: "260px", className: "piltri-place-popup" });
      for (const id of [`${FOCUS_POINTS_ID}-icons`, `${LAYERS_SOURCE_ID}-icons`, ...MAP_LAYER_KINDS.map(osmLayerId)]) {
        map.on("click", id, (e) => {
          // A tap placing a spot is for the spot; one for Street View, for that.
          if (spotModeRef.current || streetModeRef.current) return;
          const feature = e.features?.[0];
          if (!feature || feature.geometry.type !== "Point") return;
          const [plng, plat] = feature.geometry.coordinates as [number, number];
          const kind = (feature.properties?.kind ?? id.replace("piltri-osm-", "")) as MapKind;
          const { lat: clat, lng: clng, prefs: units, areaName: area } = cardContextRef.current;
          const distance = formatDistanceKm(straightLineKm({ lat: clat, lng: clng }, { lat: plat, lng: plng }), units);
          card.setLngLat([plng, plat]).setHTML(placeCardHtml(String(feature.properties?.name ?? ""), kind, distance, plat, plng, area)).addTo(map);
        });
        map.on("mouseenter", id, () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", id, () => (map.getCanvas().style.cursor = restingCursorRef.current()));
      }
      setMapReady(true);

      // Directions route line - empty until both a main pin and a
      // destination pin exist (see the route effect below).
      map.addSource(ROUTE_SOURCE_ID, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: `${ROUTE_SOURCE_ID}-line`,
        type: "line",
        source: ROUTE_SOURCE_ID,
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": muteColor("#BA7517"), "line-width": 3, "line-opacity": 0.85, "line-dasharray": [2, 1.5] },
      });
    });

    // MapLibre sizes its internal canvas from the container's dimensions at
    // init time and doesn't notice later layout changes on its own — e.g.
    // the bottom score panel growing once data loads, or the container
    // shrinking to half-width when pin mode opens. Without this, the map
    // renders off-centre / cropped relative to its actual visible area.
    //
    // Debounced (2026-09-23, on request - fixing a genuine jank bug) rather
    // than calling map.resize() on every single firing: the results page's
    // mobile map height now animates via a CSS transition (opening/closing
    // a section), and ResizeObserver fires on essentially every frame of
    // that transition - each firing was triggering a full, synchronous
    // map resize (WebGL canvas resize + repaint), competing with the CSS
    // transition's own rendering for the main thread and producing the
    // stuttery "small movements" the animation was reported to have. Since
    // nothing needs the map's canvas to track the container's size on every
    // intermediate frame - only once the size has actually settled - this
    // waits until resize events stop arriving for a beat (comfortably past
    // the 300ms CSS transition) before doing the one resize that matters.
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    // The height is noted at once: the expanded layout effect, which runs
    // before this hears of a change, reads the one from before it.
    lastHeightRef.current = containerRef.current.clientHeight;
    const resizeObserver = new ResizeObserver((entries) => {
      lastHeightRef.current = entries[0]?.contentRect.height ?? lastHeightRef.current;
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => map.resize(), 350);
    });
    resizeObserver.observe(containerRef.current);

    mapRef.current = map;

    return () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new place: the camera saved before a pin was dropped belongs to the
  // previous place - forget it, or clearing that pin (which happens when the
  // page switches place) would fly back there.
  useEffect(() => {
    preDropCameraRef.current = null;
    // Likewise the view from before expanding (2026-11-08, owner: after a
    // search on the expanded map, making it smaller flew back to the old
    // city) - shrinking then frames the new place.
    preExpandCameraRef.current = null;
  }, [lat, lng]);

  // Draw and frame the searched place: its real outline, or the 5 km circle
  // when the dataset has none. Nothing is drawn while the outline is still
  // loading (a few KB, cached), so the circle never flashes up first.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let cancelled = false;

    function applyArea() {
      if (!map || cancelled) return;
      const source = map.getSource(AREA_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      const mask = map.getSource(MASK_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (outline === undefined) {
        source?.setData({ type: "FeatureCollection", features: [] });
        mask?.setData({ type: "FeatureCollection", features: [] });
        return;
      }
      const area: GeoJSON.Feature = outline
        ? { type: "Feature", geometry: outline, properties: {} }
        : circlePolygon(lat, lng, AREA_RADIUS_KM);
      source?.setData(area as any);
      mask?.setData(outsideOf(area) as any);
      const bounds = new maplibregl.LngLatBounds();
      const rings = area.geometry.type === "MultiPolygon" ? area.geometry.coordinates.flat() : (area.geometry as GeoJSON.Polygon).coordinates;
      for (const ring of rings) for (const coord of ring) bounds.extend(coord as [number, number]);
      areaBoundsRef.current = bounds;
      // The place's framing, now that its outline is here (a journey's
      // doesn't depend on it). The opening glide: a little longer.
      const focused = focusRef.current;
      if (focused?.points.length && focused.style === "journey") return;
      frameHome(map, 800);
    }

    if (mapLoadedRef.current) {
      applyArea();
    } else {
      map.once("load", applyArea);
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, zoom, outline]);

  // Show/hide the dropped pin marker — persists correctly now that MapView
  // is never remounted when pin mode toggles. Also zooms in on the pinned
  // spot so its immediate surroundings are visible, then flies back to the
  // view from just before the pin was dropped once it's closed again.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }

    if (pinnedCoords) {
      const marker = new maplibregl.Marker({ element: createPinElement("#BA7517"), anchor: "bottom" }).setLngLat([
        pinnedCoords.lng,
        pinnedCoords.lat,
      ]);
      // Only show a highlight popup when a label was actually resolved (the
      // click landed on/near a named map feature) - unlike the destination
      // marker, a plain manual pin drop is the normal/common case here and
      // shouldn't get a generic "Second pin"-style fallback label cluttering
      // every ordinary click.
      if (pinnedCoords.label) {
        marker.setPopup(
          new maplibregl.Popup({ offset: 24, closeButton: false, closeOnClick: false }).setHTML(popupHtml(pinnedCoords.label, ""))
        );
      }
      marker.addTo(map);
      if (pinnedCoords.label) marker.togglePopup();
      markerRef.current = marker;

      if (!preDropCameraRef.current) {
        preDropCameraRef.current = { center: map.getCenter(), zoom: map.getZoom() };
      }
      // Offset shifts the pinned point away from centre on screen: nudged
      // past zero now (was 160, 90, 40, 10) — pulls it slightly left of
      // dead centre rather than just barely right of it. Compact mode has
      // no floating column to dodge, so it centres the pin normally.
      map.flyTo({ center: [pinnedCoords.lng, pinnedCoords.lat], zoom: 13, offset: compact ? [0, 0] : [-30, -50], duration: 900 });
    } else if (preDropCameraRef.current) {
      const { center, zoom: prevZoom } = preDropCameraRef.current;
      map.flyTo({ center, zoom: prevZoom, duration: 900 });
      preDropCameraRef.current = null;
    }
  }, [pinnedCoords, compact]);

  // Show/hide the destination (second) pin marker, and keep the driving
  // route between it and the main pin up to date on our own map - this
  // replaces the earlier behaviour of opening a Google Maps tab for
  // directions. Recomputes whenever either point moves, so dragging the
  // main pin around keeps the route (and its distance/time) current rather
  // than requiring the destination to be re-picked.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (destMarkerRef.current) {
      destMarkerRef.current.remove();
      destMarkerRef.current = null;
    }
    if (destinationCoords) {
      // A permanently-open popup naming the selected place - the visible
      // "highlight" confirming what got picked as the second pin, whether
      // it came from clicking a KPI place name in PinPanel or from a map
      // click that snapped to a labelled feature. Without this, a plain
      // marker on the map gave no obvious confirmation of *what* had just
      // been selected.
      destMarkerRef.current = new maplibregl.Marker({ element: createPinElement("#3B6E8F"), anchor: "bottom" })
        .setLngLat([destinationCoords.lng, destinationCoords.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 24, closeButton: false, closeOnClick: false }).setHTML(
            popupHtml(destinationCoords.label, "Second pin")
          )
        )
        .addTo(map)
        .togglePopup();
    }

    let cancelled = false;

    function clearRoute() {
      const source = map?.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      source?.setData({ type: "FeatureCollection", features: [] } as any);
      onRouteInfo?.(null);
    }

    async function updateRoute() {
      if (!map) return;
      if (!pinnedCoords || !destinationCoords) {
        clearRoute();
        // Only fly back if a route was actually showing a moment ago (i.e.
        // this is a genuine "Clear" / destination-removed transition, not
        // just the very first pin drop before any destination ever
        // existed) - otherwise this would fight with the pin-focus flyTo
        // the marker effect above already does on first drop.
        if (pinnedCoords && hadRouteRef.current) {
          map.flyTo({ center: [pinnedCoords.lng, pinnedCoords.lat], zoom: 13, offset: compact ? [0, 0] : [-30, -50], duration: 900 });
        }
        hadRouteRef.current = false;
        return;
      }
      if (cancelled || !map) return;
      // Straight dashed line + estimated times (no routing engine - see
      // WALK_KMH's comment); PinPanel labels these as estimates.
      const coordinates: [number, number][] = [
        [pinnedCoords.lng, pinnedCoords.lat],
        [destinationCoords.lng, destinationCoords.lat],
      ];
      const source = map.getSource(ROUTE_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      source?.setData({ type: "Feature", geometry: { type: "LineString", coordinates }, properties: {} } as any);
      const straightKm = straightLineKm(pinnedCoords, destinationCoords);
      const roadKm = straightKm * ROAD_DETOUR_FACTOR;
      onRouteInfo?.({
        car: { minutes: driveMinutes(straightKm) ?? 1, km: Number(roadKm.toFixed(1)) },
        walkingMinutes: Math.max(1, Math.round((roadKm / WALK_KMH) * 60)),
      });
      hadRouteRef.current = true;

      const bounds = new maplibregl.LngLatBounds();
      for (const coord of coordinates) bounds.extend(coord);
      // Padding clears both floating UI elements the route could otherwise
      // end up hidden behind: left accounts for the fixed 320px+16px left
      // column, bottom adds the PinPanel bar's own live-measured height
      // (reservedBottomPx, from the parent) on top of a base clearance, so
      // it scales with however tall the bar actually is rather than a
      // guessed constant. Math.max floors it in case reservedBottomPx
      // hasn't been measured yet (e.g. right on the first click, before the
      // ResizeObserver has reported back).
      map.fitBounds(bounds, compact
        ? { padding: { top: 40, bottom: Math.max(40, 40 + reservedBottomPx), left: 40, right: 40 }, duration: 800, maxZoom: 15 }
        : { padding: { top: 100, bottom: Math.max(180, 60 + reservedBottomPx), left: 380, right: 80 }, duration: 800, maxZoom: 15 }
      );
    }

    if (mapLoadedRef.current) {
      updateRoute();
    } else {
      map.once("load", updateRoute);
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinnedCoords, destinationCoords, reservedBottomPx, compact]);

  // The tiles' own places, anywhere in view from DETAIL_ZOOM - only where
  // the dataset has no list of its own (an older dataset): with one, the
  // map shows the city's, and the two would double up.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const shown = new Set<NearbyKind>(loadInside ? layerKinds.filter(drawsTilesAlways) : layerKinds);
    if (focus?.style === "pin" && (!focus.complete || drawsTilesAlways(focus.kind as NearbyKind)) && focus.kind !== "capital") shown.add(focus.kind);
    for (const kind of MAP_LAYER_KINDS) map.setLayoutProperty(osmLayerId(kind), "visibility", shown.has(kind) ? "visible" : "none");
    map.setLayerZoomRange(`${LAYERS_SOURCE_ID}-icons`, 0, loadInside ? 24 : DETAIL_ZOOM);
  }, [mapReady, layerKinds, focus, loadInside]);

  // The ticked kinds' places: every one in the city from the dataset, or
  // with an older dataset those within 5 km of the centre from the tiles.
  // A Yes's kind is left to the Yes (the focus layer).
  useEffect(() => {
    const map = mapRef.current;
    const source = map?.getSource(LAYERS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!map || !mapReady || !source) return;
    const controller = new AbortController();
    const byKind = new Map<NearbyKind, { lng: number; lat: number; name: string }[]>();
    // Kinds read from the tiles that the map also draws itself (bus stops):
    // drawn without their names - hundreds of stops would take the room
    // of the city's stations, schools and hospitals; a tap still names one.
    const quietKinds = new Set<NearbyKind>();
    const counts = new Map<NearbyKind, { n: number; from: "list" | "tiles" }>();
    const found = (kind: NearbyKind, places: { lng: number; lat: number; name: string }[], from: "list" | "tiles") => {
      byKind.set(kind, places);
      if (from === "tiles" && drawsTilesAlways(kind)) quietKinds.add(kind);
      counts.set(kind, { n: places.length, from });
      drawSoon();
    };
    let timer: ReturnType<typeof setTimeout> | null = null;
    const draw = () => {
      timer = null;
      setLayerCounts(Object.fromEntries(counts));
      source.setData({
        type: "FeatureCollection",
        features: [...byKind].flatMap(([kind, places]) =>
          places.map((p) => ({
            type: "Feature",
            properties: { name: p.name, kind, icon: mapIconId(kind), labelColor: mapLabelColor(kind), quiet: quietKinds.has(kind) },
            geometry: { type: "Point", coordinates: [p.lng, p.lat] },
          }))
        ),
      } as any);
    };
    // Tiles report after each one read: drawn at most every 300 ms, not
    // dozens of times per kind (2026-10-29: big cities were slow).
    const drawSoon = () => {
      timer ??= setTimeout(draw, 300);
    };
    draw();
    for (const kind of layerKinds) {
      if (kind === focusKind) continue;
      if (loadInside) {
        loadInside(kind as InsideKind)
          .then((places) => {
            if (controller.signal.aborted) return;
            if (places) {
              found(kind, places, "list");
            } else if (hasMapPlaces(kind)) {
              // No list of its own (a tram line has no stops in the data):
              // the tiles' within 5 km.
              loadMapPlaces(kind, { lat, lng }, controller.signal, (tilePlaces) => found(kind, tilePlaces, "tiles")).catch(() => {});
            } else {
              found(kind, [], "tiles");
            }
          })
          .catch(() => {});
      } else if (hasMapPlaces(kind)) {
        loadMapPlaces(kind, { lat, lng }, controller.signal, (places) => found(kind, places, "tiles")).catch(() => {});
      }
    }
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [mapReady, layerKinds, lat, lng, focusKind, loadInside]);

  // The filter bar, the address box and a spot waiting to be placed go
  // with the expanded map. None comes with it: each has its own button
  // (2026-11-12, owner: the filters appeared with the address search and
  // the spot).
  useEffect(() => {
    if (!listHere) {
      setLayersOpen(false);
      setAddressOpen(false);
      setSpotMode(null);
      expandedByRef.current = null;
    }
  }, [listHere]);

  // A phone on its side (2026-11-07, owner): no height for the list under
  // the buttons - it runs along the top of the map instead, the kinds in a
  // row that scrolls sideways, and the shown box drops under it.
  // A phone upright too (2026-11-08, owner: "displaying the filters right
  // in the middle of the map"): along the top, over a few lines.
  const landscapeShort = useMediaQuery("(orientation: landscape) and (max-height: 520px)");
  const wideScreen = useMediaQuery("(min-width: 640px)");
  /** A phone's screen (the page's own breakpoint): a computer's expanded
   *  map is "compact" too, but keeps its own layout. */
  const phoneScreen = !useMediaQuery("(min-width: 768px)");
  // The filter bar runs along the top on every screen (2026-11-11, owner:
  // "the window is actually not needed ... only the buttons at the top").
  const listOnTop = listShown;
  const topListRef = useRef<HTMLDivElement | null>(null);
  const [topListHeight, setTopListHeight] = useState(0);
  useEffect(() => {
    const el = topListRef.current;
    if (!listOnTop || !el) return;
    const measure = () => setTopListHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [listOnTop]);
  // A phone's small map: the expand, places and spot buttons in a column
  // beside the zoom buttons rather than under them, so all fit in its
  // height (2026-11-06, owner: keep + and - there too).
  const smallMap = compact && !expanded && !!onToggleExpanded;
  // The buttons take their small-map places as soon as the map starts
  // going back into the page, and glide there with the curtain (and out
  // again as it opens) - never hidden and shown again (2026-11-08, owner).
  // On a phone they keep these places expanded too (2026-11-17, owner:
  // "strictly at the same place").
  const buttonsSmall = compact && !!onToggleExpanded && (phoneScreen || !expanded || collapsing);
  const buttonsRight = buttonsSmall ? 10 + BUTTON_STEP_PX - 1 : 10;
  const expandTop = buttonsSmall ? 10 : 76;
  const layersTop = onToggleExpanded ? expandTop + BUTTON_STEP_PX : 76;
  const spotTop = layersTop + BUTTON_STEP_PX;
  // The address search's button (2026-11-11), under the spot's. On a
  // phone's small map it's there too (2026-11-14, owner: "not available at
  // first, we have to expand the map"): under the zoom buttons, level with
  // the spot's - a fourth in that column wouldn't fit the map's height -
  // and tapping it expands the map with the box open.
  const addressButton = !!placeId;
  const addressTop = buttonsSmall ? spotTop : spotTop + BUTTON_STEP_PX;
  const addressRight = buttonsSmall ? 10 : buttonsRight;
  /** Street View (2026-11-28, owner): under the address button, on any
   *  map but a phone's small one (no room in its column). */
  const streetTop = (addressButton ? addressTop : layersTop) + BUTTON_STEP_PX;
  const streetRight = addressButton ? addressRight : buttonsRight;
  /** The address box: opened with its own button only (2026-11-12, owner:
   *  each button on its own), on the expanded map. */
  const addressShown = !!placeId && listHere && addressOpen;
  /** The shown box sits left of the buttons (under the strip, when it's
   *  open, and under the address box). */
  const shownRight = buttonsRight + 36;
  const addressBoxTop = listOnTop ? 18 + topListHeight : 10;
  const shownTop = addressBoxTop + (addressShown ? 54 : 0);
  /** The kinds the list offers: only those the city has places of
   *  (2026-11-06, owner) - not a No (its row still shows the nearest one),
   *  nor a line with no stop mapped (a tram's track). */
  const offeredKinds = listKinds.filter((kind) => {
    const count = insideFigures?.[kind as InsideKind]?.count;
    return count !== 0 && count !== INSIDE_TRACK_ONLY;
  });
  const listNote = loadInside
    ? `Every one in the city, or within 1 km of it${airportsByReach("intlAirport") ? `; airports within ${AIRPORT_REACH_KM} km` : ""}.`
    : detailed
      ? "Every one in view."
      : "Within 5 km of the centre - zoom in to see them anywhere.";
  const clearList = () => {
    setLayerKinds([]);
    if (focusKind) onCloseFocus?.();
  };
  /** The tapped figure's chip: only for a journey or a kind the filter bar
   *  doesn't offer - a Yes's kind is one of the bar's, shown as on there
   *  and by the filters button's colour. */
  const focusChip = !!focus && (focus.style !== "pin" || !offeredKinds.includes(focus.kind as NearbyKind));
  /** One button for all and none (2026-11-11, owner: "an option to select
   *  all, and to remove all, ideally the same button"): with nothing shown,
   *  "Select all" ticks every kind the city has; with anything shown,
   *  "Clear all" - which also closes the bar, so the filters button is off
   *  too (2026-11-12, owner), and takes the map back into the page if the
   *  filters button alone expanded it. */
  const anyShown = layerKinds.length > 0 || !!focusKind;
  const clearAndClose = () => {
    clearList();
    setLayersOpen(false);
    releaseFor("list");
  };
  const allToggle = () => (
    <button
      type="button"
      disabled={!anyShown && !offeredKinds.length}
      onClick={() => (anyShown ? clearAndClose() : setLayerKinds([...offeredKinds]))}
      className={CLEAR_CLASS}
    >
      {anyShown ? (
        <CloseIcon className="h-4 w-4" strokeWidth={2.25} />
      ) : (
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4.5 12.5l4.5 4.5L19.5 7" />
        </svg>
      )}
      {anyShown ? "Clear all" : "Select all"}
    </button>
  );

  // The country locator (2026-11-07, owner): bottom right (see locatorRight), smaller on a
  // phone's map in the page; out of the way while a spot is being placed,
  // or of a phone's spot card along the bottom. Tapping it glides out to
  // the whole country, and back.
  // The corner (2026-11-14, owner): the place's photo above the country,
  // each opening big on a tap and back on another - one at a time; on a
  // phone's small map a tap first expands the map.
  const [corner, setCorner] = useState<"photo" | "country" | null>(null);
  const cornerExpandedMapRef = useRef(false);
  const [photoFailed, setPhotoFailed] = useState(false);
  const photoInfo = useMemo(() => (photoFailed ? null : placePhoto(photo)), [photo, photoFailed]);
  useEffect(() => {
    // At once, before the new place frames itself (homeFrame).
    countryViewRef.current = null;
    setCorner(null);
    setPhotoFailed(false);
  }, [lat, lng]);
  useEffect(() => {
    if (!expanded && cornerExpandedMapRef.current) {
      cornerExpandedMapRef.current = false;
      setCorner(null);
    }
  }, [expanded]);
  const toggleCorner = (which: "photo" | "country") => {
    if (corner === which) {
      setCorner(null);
      if (cornerExpandedMapRef.current) {
        cornerExpandedMapRef.current = false;
        releaseFor("corner");
      }
      return;
    }
    if (!corner && smallMap) {
      cornerExpandedMapRef.current = true;
      expandFor("corner");
    }
    setCorner(which);
  };
  // The corner's two squares (the photo above the country), bottom right
  // since 2026-11-17 (owner: smaller, on the right, never over anything):
  // above the credit line; on a computer on the place column's bottom
  // line; on a phone's small map (and a short landscape one) left of the
  // buttons, which run down the right edge there. 44 px fit the shortest
  // small map (125 px); the gap scales with them, so the expanded map's
  // pair shrinks exactly onto the small one (runCurtain).
  // A phone (2026-11-17, owner): a column under its six buttons, at the
  // same place small or expanded - when the small map has room for it
  // (its height measured while small); on the shortest, beside them.
  const phoneCorner = phoneScreen && compact && !!onToggleExpanded && !landscapeShort;
  const [slotHeight, setSlotHeight] = useState<number | null>(null);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const collapseToRef = useRef(collapseTo);
  collapseToRef.current = collapseTo;
  useEffect(() => {
    const box = mapRef.current?.getContainer();
    if (!box || !phoneCorner) return;
    const measure = () => {
      if (!expandedRef.current && collapseToRef.current == null) setSlotHeight(box.clientHeight);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [mapReady, phoneCorner]);
  // Under them in a column where it fits, else side by side under them,
  // else (the shortest maps) beside them.
  const roomUnder = phoneCorner && slotHeight != null ? slotHeight - UNDER_BUTTONS_TOP - 8 : 0;
  const stacked = Math.min(48, Math.floor((roomUnder - SMALL_CORNER.gap) / 2));
  const phonePlace = phoneCorner
    ? stacked >= 40
      ? { right: 10, top: UNDER_BUTTONS_TOP, size: stacked, row: false }
      : roomUnder >= 40
        ? { right: 10, top: UNDER_BUTTONS_TOP, size: Math.min(48, roomUnder), row: true }
        : { right: SMALL_CORNER.right, top: SMALL_CORNER.top, size: SMALL_CORNER.size, row: false }
    : null;
  const locatorSize = phonePlace ? phonePlace.size : landscapeShort ? 44 : 80;
  const cornerGap = phonePlace || landscapeShort ? SMALL_CORNER.gap : 12;
  const locatorShown = !!countryCode && spotMode !== "a" && !(spotA && listHere && !wideScreen) && !pickingDestination;
  const locatorRight = phonePlace ? phonePlace.right : landscapeShort ? 10 + BUTTON_STEP_PX + 6 : 10;
  // On a computer, the photo keeps the squares where they were before it
  // opened (2026-11-17, owner) - on the column's line, though the map has
  // expanded and the column gone.
  const [photoBottom, setPhotoBottom] = useState<number | null>(null);
  const locatorBottom =
    corner === "photo" && photoBottom != null ? photoBottom : !compact && cornerBottom != null ? Math.max(24, cornerBottom) : 24;
  // The photo over the map (PhotoCover): it grows out of its thumbnail and
  // goes back to where the thumbnail is then.
  const photoSquare = (): CornerSquare => {
    if (phonePlace) {
      const height = mapRef.current?.getContainer().clientHeight ?? 0;
      const right = phonePlace.row ? phonePlace.right + phonePlace.size + SMALL_CORNER.gap : phonePlace.right;
      return { right, bottom: height - phonePlace.top - phonePlace.size, size: phonePlace.size };
    }
    return { right: locatorRight, bottom: locatorBottom + locatorSize + cornerGap, size: locatorSize };
  };
  const [photoFrom, setPhotoFrom] = useState<CornerSquare | null>(null);
  /** Bumped by the city's square over the photo: the photo shrinks away. */
  const [photoCloseSignal, setPhotoCloseSignal] = useState(0);
  // On a computer the map expands for it - the place column fades away -
  // so it's full screen; on a phone it stays in the map's own place, not
  // stretched to the whole screen (2026-11-17, owner). The city's map
  // waits in the corner.
  const openPhoto = () => {
    setPhotoFrom(photoSquare());
    setPhotoBottom(locatorBottom);
    if (!cityShotRef.current) snapshotCity().then(setCityShot);
    if (!expanded && !compact) {
      cornerExpandedMapRef.current = true;
      expandFor("corner");
    }
    setCorner("photo");
  };
  // The whole country (2026-11-16, owner: the glide out "was better" than a
  // drawing over the map): the map glides out to it - framed through
  // homeFrame, so a phone's map expanding frames it too - its buttons but
  // + and - fade,
  // and the city's map, a picture of it as it was, waits in the corner; a
  // tap there (or Escape) glides back.
  const [cityShot, setCityShot] = useState<string | null>(null);
  const cityShotRef = useRef<string | null>(null);
  cityShotRef.current = cityShot;
  const cornerRef = useRef(corner);
  cornerRef.current = corner;
  // Taken ahead (2026-11-17, owner: the country view was slow to open):
  // once the map comes to rest on the place, a moment later, so a tap on
  // the country or the photo starts at once.
  useEffect(() => {
    setCityShot(null);
    const map = mapRef.current;
    if (!map) return;
    let timer = 0;
    // The view it was taken of - the picture's own redraw ends in another
    // rest, which mustn't take it again.
    let takenOf = "";
    const onIdle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (cornerRef.current) return;
        if (!map.getBounds().contains([lng, lat])) return;
        const c = map.getCenter();
        const view = `${c.lng.toFixed(5)},${c.lat.toFixed(5)},${map.getZoom().toFixed(2)},${map.getCanvas().clientWidth}x${map.getCanvas().clientHeight}`;
        // Once per place (2026-11-28: reading the map back after every pan
        // stalled the next one); a tap on the country retakes it if needed.
        if (view === takenOf || takenOf) return;
        takenOf = view;
        const take = () =>
          snapshotCity().then((shot) => {
            if (!cornerRef.current && shot) setCityShot(shot);
          });
        if ("requestIdleCallback" in window) window.requestIdleCallback(take, { timeout: 2000 });
        else take();
      }, 400);
    };
    map.on("idle", onIdle);
    return () => {
      map.off("idle", onIdle);
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, mapReady]);
  /** The map around the place as a small picture, taken as it's drawn
   *  (the canvas keeps no copy otherwise); null if it can't be read. */
  const snapshotCity = (): Promise<string | null> =>
    new Promise((resolve) => {
      const map = mapRef.current;
      if (!map) return resolve(null);
      map.once("render", () => {
        try {
          const canvas = map.getCanvas();
          const ratio = canvas.width / Math.max(1, canvas.clientWidth);
          const crop = Math.min(canvas.clientWidth, canvas.clientHeight, 300);
          const at = map.project([lng, lat]);
          const x = Math.min(Math.max(at.x - crop / 2, 0), canvas.clientWidth - crop);
          const y = Math.min(Math.max(at.y - crop / 2, 0), canvas.clientHeight - crop);
          const out = document.createElement("canvas");
          out.width = out.height = 240;
          out.getContext("2d")?.drawImage(canvas, x * ratio, y * ratio, crop * ratio, crop * ratio, 0, 0, 240, 240);
          resolve(out.toDataURL("image/jpeg", 0.85));
        } catch {
          resolve(null);
        }
      });
      map.triggerRepaint();
    });
  const openCountry = (bounds: CountryBounds) => {
    const map = mapRef.current;
    if (!map) return;
    // At least a level out from the place, even for a country smaller
    // than its view (Andorra).
    countryViewRef.current = { bounds, maxZoom: Math.max(map.getZoom() - 1, 3) };
    // The city's picture is usually taken already (when the map last came
    // to rest): reading the map back now would hold up the glide.
    if (!cityShotRef.current) snapshotCity().then(setCityShot);
    if (smallMap) {
      // The map expanding frames the country (homeFrame).
      cornerExpandedMapRef.current = true;
      expandFor("corner");
    } else {
      frameHome(map, 1000);
    }
    setCorner("country");
  };
  const closeCountry = () => {
    countryViewRef.current = null;
    setCorner(null);
    if (cornerExpandedMapRef.current) {
      // Back into the page, to the view from before.
      cornerExpandedMapRef.current = false;
      releaseFor("corner");
    } else if (mapRef.current) {
      frameHome(mapRef.current, 1000);
    }
  };
  const closeCountryRef = useRef(closeCountry);
  closeCountryRef.current = closeCountry;
  useEffect(() => {
    if (corner !== "country") {
      countryViewRef.current = null;
      return;
    }
    // Escape glides back (before the page's Escape, which shrinks the map).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      closeCountryRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [corner]);

  // Spots. The ones saved in this browser for this place; another place
  // starts without any on the map.
  const spotsPlaceRef = useRef(placeId);
  useEffect(() => {
    setSavedSpots(placeId ? savedSpotsFor(placeId) : []);
    if (spotsPlaceRef.current && placeId !== spotsPlaceRef.current) closeSpot();
    spotsPlaceRef.current = placeId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeId]);
  const spotsRef = useRef({ a: spotA, b: spotB });
  spotsRef.current = { a: spotA, b: spotB };
  const closeSpot = () => {
    linkSpotsRef.current = false;
    setSpotA(null);
    setSpotB(null);
    setSpotTarget(null);
    setSpotMode(null);
    // (The address box is its own button's - 2026-11-12, owner.)
  };
  /** The spot button on: waiting for a tap, or a spot on the map. Off: the
   *  spot goes, and the map back into the page if this button expanded it. */
  const spotOn = spotMode === "a" || !!spotA;
  const turnSpotOff = () => {
    closeSpot();
    releaseFor("spot");
  };
  /** Cancel (or Escape) while waiting for a tap: the second spot's wait is
   *  let go; the first spot's turns the button off. */
  const cancelPlacing = () => {
    if (spotMode === "a" && !spotA) turnSpotOff();
    else setSpotMode(null);
  };
  const cancelPlacingRef = useRef(cancelPlacing);
  cancelPlacingRef.current = cancelPlacing;
  /** Room for the spot's card: beside it on a wide map, above it on a phone. */
  const spotPadding = (map: maplibregl.Map): maplibregl.PaddingOptions => {
    const box = map.getContainer();
    if (box.clientWidth >= 640) return { top: 70, right: 70, bottom: 50, left: (spotCardRef.current?.getBoundingClientRect().width ?? 300) + 50 };
    // A phone: the card's full height (its max-h-[45%], 24 px up from the
    // bottom) - not what it measures now, as it grows once its list is in.
    return { top: 70, right: 50, bottom: Math.round(box.clientHeight * 0.45) + 24 + 16, left: 40 };
  };
  const frameSpots = (map: maplibregl.Map, points: { lat: number; lng: number }[], ms?: number, maxZoom = 15) => {
    const bounds = new maplibregl.LngLatBounds();
    for (const p of points) bounds.extend([p.lng, p.lat]);
    settlePadding(map);
    map.fitBounds(bounds, { padding: spotPadding(map), maxZoom, ...cameraMotion(ms) });
  };
  /** Points brought into the room the spot's card leaves - only if one of
   *  them is outside it, and zooming out at most. */
  const revealSpots = (map: maplibregl.Map, points: { lat: number; lng: number }[]) => {
    const pad = spotPadding(map);
    const box = map.getContainer();
    const inView = points.every((p) => {
      const at = map.project([p.lng, p.lat]);
      return at.x >= pad.left && at.x <= box.clientWidth - pad.right && at.y >= pad.top && at.y <= box.clientHeight - pad.bottom;
    });
    if (inView) return;
    const bounds = new maplibregl.LngLatBounds();
    for (const p of points) bounds.extend([p.lng, p.lat]);
    settlePadding(map);
    map.fitBounds(bounds, { padding: pad, maxZoom: map.getZoom(), ...cameraMotion() });
  };
  /** A spot on its own - an address picked, a tap on the map, one of your
   *  spots reopened: one framing for all (2026-11-16, owner: "align both
   *  behaviours"): the spot in the middle of the room its card leaves, at
   *  SPOT_ZOOM - or closer, for a tap made closer in (`keepCloser`). */
  const frameSpot = (map: maplibregl.Map, spot: { lat: number; lng: number }, keepCloser = false) => {
    const zoom = keepCloser ? Math.max(map.getZoom(), SPOT_ZOOM) : SPOT_ZOOM;
    const at = new maplibregl.LngLatBounds([spot.lng, spot.lat], [spot.lng, spot.lat]);
    settlePadding(map);
    map.fitBounds(at, { padding: spotPadding(map), maxZoom: zoom, ...cameraMotion() });
  };
  const openSpot = (spot: SpotPoint) => {
    linkSpotsRef.current = false;
    if (!spotsRef.current.a) spotFramedRef.current = true;
    setSpotA(spot);
    setSpotB(null);
    setSpotTarget(null);
    // (The filter bar stays: it's along the top, clear of the spot's card.)
    if (mapRef.current) frameSpot(mapRef.current, spot);
  };
  /** The address box's button, on its own (2026-11-12, owner): on, the map
   *  expands from the page if it must, and only the box opens - no filters,
   *  no waiting for a tap; off, the box goes, and the map back into the
   *  page if this button alone expanded it. */
  const toggleAddress = () => {
    if (addressOpen) {
      closeAddress();
    } else {
      expandFor("address");
      setAddressOpen(true);
    }
  };
  const closeAddress = () => {
    setAddressOpen(false);
    releaseFor("address");
  };
  /** An address picked: the spot, named after it, framed like any spot
   *  (frameSpot). The box closes; the spot keeps the map expanded (it's
   *  the spot button's now). */
  const pickAddress = (found: { lat: number; lng: number; title: string }) => {
    const by = expandedByRef.current;
    if (by?.has("address")) {
      by.delete("address");
      by.add("spot");
    }
    setAddressOpen(false);
    if (spotMode === "a") setSpotMode(null);
    openSpot({ lat: found.lat, lng: found.lng, name: found.title });
  };

  // Spots from a shared link, once the map is up: framed now, and in place
  // of the place's own framing after (homeFrame).
  useEffect(() => {
    if (!initialSpots || !mapReady) return;
    const { a, b } = initialSpots;
    setSpotA({ ...a, name: null });
    setSpotB(b ? { ...b, name: null } : null);
    setSpotTarget(b ? "second" : null);
    linkSpotsRef.current = true;
    spotFramedRef.current = true;
    if (mapRef.current) frameSpots(mapRef.current, b ? [a, b] : [a]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialSpots, mapReady]);

  // Waiting for a tap, or a spot a tap will move: a crosshair; Escape lets
  // a wait go (before the page's Escape, which shrinks the map).
  useEffect(() => {
    const canvas = mapRef.current?.getCanvas();
    if (canvas) canvas.style.cursor = restingCursorRef.current();
    if (streetMode) {
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== "Escape") return;
        e.stopImmediatePropagation();
        setStreetMode(false);
      };
      window.addEventListener("keydown", onKey, true);
      return () => window.removeEventListener("keydown", onKey, true);
    }
    if (!spotMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      cancelPlacingRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [spotMode, streetMode, onMapClick, !!spotA]);

  // The spots saved here, small - a tap reopens one.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    for (const marker of spotMarkersRef.current) marker.remove();
    const markers: maplibregl.Marker[] = [];
    for (const saved of savedSpots) {
      if (spotA && sameSpot(saved, spotA)) continue;
      const el = createSavedSpotElement(saved.name);
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        openSpot({ lat: saved.lat, lng: saved.lng, name: saved.name });
      });
      markers.push(new maplibregl.Marker({ element: el }).setLngLat([saved.lng, saved.lat]).addTo(map));
    }
    spotMarkersRef.current = markers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotA, savedSpots, mapReady]);

  // The spot (amber) and the second one (blue), both draggable to
  // fine-tune. Moved by a tap, a pin glides to its new place rather than
  // jumping (2026-11-07, owner: "very fluid").
  const spotPinsRef = useRef<{ a: maplibregl.Marker | null; b: maplibregl.Marker | null }>({ a: null, b: null });
  const placePin = (which: "a" | "b", spot: SpotPoint | null) => {
    const map = mapRef.current;
    if (!map) return;
    const pins = spotPinsRef.current;
    const marker = pins[which];
    if (!spot) {
      marker?.remove();
      pins[which] = null;
      return;
    }
    if (marker) {
      glideMarker(marker, [spot.lng, spot.lat]);
      return;
    }
    const created = new maplibregl.Marker({ element: createPinElement(which === "a" ? SPOT_COLOR : SECOND_SPOT_COLOR), anchor: "bottom", draggable: true })
      .setLngLat([spot.lng, spot.lat])
      .addTo(map);
    created.on("dragend", () => {
      linkSpotsRef.current = false;
      const { lat: mlat, lng: mlng } = created.getLngLat();
      (which === "a" ? setSpotA : setSpotB)({ lat: mlat, lng: mlng, name: null });
    });
    pins[which] = created;
  };
  useEffect(() => {
    placePin("a", spotA);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotA?.lat, spotA?.lng, !!spotA, mapReady]);
  // The spot's card opening takes room from the map - the bottom of a
  // phone's, the left of a computer's: the place and the spot are framed
  // in the room left (2026-11-08, owner: "the window ... is hiding the
  // part of the city"), and the place's own framing comes back when the
  // card closes. A spot reopened from the list or a link frames itself.
  const hadSpotRef = useRef(false);
  const spotFramedRef = useRef(false);
  useEffect(() => {
    const had = hadSpotRef.current;
    hadSpotRef.current = !!spotA;
    const selfFramed = spotFramedRef.current;
    if (had !== !!spotA) spotFramedRef.current = false;
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current || !listHere || had === !!spotA) return;
    if (!spotA) {
      // Closed - not when the map is going back into the page anyway.
      if (!headingBackRef.current) frameHome(map);
      return;
    }
    if (selfFramed) return;
    // A tap: framed like an address (2026-11-16, owner), once its card is in.
    const frame = requestAnimationFrame(() => frameSpot(map, spotA, true));
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotA]);
  useEffect(() => {
    placePin("b", spotB);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotB?.lat, spotB?.lng, !!spotB, mapReady]);

  // What's near the spot: the nearest of each SPOT_KINDS from the city's
  // own lists (or, for a kind it has none of, its nearest one). A moved
  // spot keeps the lines it had until the new ones are in - their
  // distances update at once - so the card never blanks.
  useEffect(() => {
    if (!spotA) {
      setSpotNearest(null);
      return;
    }
    let cancelled = false;
    const centre = { key: "centre", kind: "large" as MapKind, label: "Centre", name: areaName?.split(",")[0] ?? "City centre", lat, lng };
    Promise.all(
      SPOT_KINDS.map(async (kind) => {
        const places = loadInside ? await loadInside(kind).catch(() => null) : null;
        let best: { lng: number; lat: number; name: string } | null = null;
        let bestKm = Infinity;
        for (const place of places ?? []) {
          const km = straightLineKm(spotA, place);
          if (km < bestKm) [best, bestKm] = [place, km];
        }
        // Everyday places too far to be this spot's: left off its card.
        if (bestKm > (SPOT_NEAR_MAX_KM[kind] ?? Infinity)) return null;
        return best && { key: kind, kind: kind as MapKind, label: KIND_NAMES[kind], name: best.name || KIND_NAMES[kind], lat: best.lat, lng: best.lng };
      })
    ).then((found) => {
      if (!cancelled) setSpotNearest([centre, ...found.filter((row): row is NonNullable<typeof row> => !!row)]);
    });
    return () => {
      cancelled = true;
    };
  }, [spotA, loadInside, lat, lng, areaName]);

  // The journey to the line tapped (or the second spot): the straight line
  // at once, then along the roads (lib/routing.ts) when the server answers.
  const spotTo = spotTarget === "second" ? spotB : spotNearest?.find((row) => row.key === spotTarget) ?? null;
  const spotTravelMode = spotA && spotTo ? (straightLineKm(spotA, spotTo) <= WALK_MAX_KM ? "foot" : "car") : "car";
  const framedTargetRef = useRef<string | null>(null);
  /** How far from the spot - "<100 m" rather than "0 km" right beside it. */
  const spotDistance = (km: number) => (km < 0.1 ? (prefs.distance === "imperial" ? "<0.1 mi" : "<100 m") : formatDistanceKm(km, prefs));

  // The card's nearest places on the map too: each one's icon with what it
  // is and how far, and a fine line from the spot - the chosen one's
  // journey drawn instead of its line.
  useEffect(() => {
    const map = mapRef.current;
    const source = map?.getSource(SPOT_NEAR_ID) as maplibregl.GeoJSONSource | undefined;
    if (!map || !source) return;
    if (!spotA || !spotNearest) {
      source.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    const features: GeoJSON.Feature[] = [];
    spotNearest.forEach((row, rank) => {
      const chosen = row.key === spotTarget;
      const km = straightLineKm(spotA, row);
      const far = spotDistance(km);
      // No line across half the country to a far beach or airport.
      if (km <= SPOT_LINE_MAX_KM) features.push({ type: "Feature", properties: { chosen }, geometry: { type: "LineString", coordinates: [[spotA.lng, spotA.lat], [row.lng, row.lat]] } });
      features.push({
        type: "Feature",
        properties: { key: row.key, icon: mapIconId(row.kind), what: row.label, far, rank: chosen ? -1 : rank },
        geometry: { type: "Point", coordinates: [row.lng, row.lat] },
      });
    });
    source.setData({ type: "FeatureCollection", features });
  }, [spotA, spotNearest, spotTarget, prefs, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    const source = map?.getSource(SPOT_ROUTE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!map || !source) return;
    if (!spotA || !spotTo) {
      source.setData({ type: "FeatureCollection", features: [] });
      setSpotJourney(null);
      framedTargetRef.current = null;
      return;
    }
    let cancelled = false;
    const from = { lat: spotA.lat, lng: spotA.lng };
    const to = { lat: spotTo.lat, lng: spotTo.lng };
    source.setData({ type: "Feature", properties: { straight: true }, geometry: { type: "LineString", coordinates: [[from.lng, from.lat], [to.lng, to.lat]] } });
    setSpotJourney("finding");
    // When a journey is picked, both ends brought into view if they aren't
    // - never zooming in (2026-11-08, owner: tapping a bus station near the
    // spot zoomed right in); not again each time the spot is moved with it.
    if (framedTargetRef.current !== spotTarget) revealSpots(map, [from, to]);
    framedTargetRef.current = spotTarget;
    fetchRoute(from, to, spotTravelMode).then((route) => {
      if (cancelled) return;
      setSpotJourney(route && { km: route.km, minutes: route.minutes, mode: route.mode });
      if (route) source.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route.coordinates } });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotA?.lat, spotA?.lng, spotTo?.lat, spotTo?.lng, mapReady]);

  const spotSaved = !!spotA && savedSpots.some((saved) => sameSpot(saved, spotA));
  const toggleSaveSpot = () => {
    if (!spotA || !placeId) return;
    if (spotSaved) removeSpot(spotA);
    else saveSpot({ placeId, lat: spotA.lat, lng: spotA.lng, name: spotA.name });
    setSavedSpots(savedSpotsFor(placeId));
  };
  const shareNoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** A link that opens this map on the spot (and the second one): the
   *  phone's share sheet, or copied. */
  const shareSpot = async () => {
    if (!spotA || !placeId) return;
    // Commas kept as they are, for a link that reads well.
    const link = `${window.location.origin}${cityUrl(placeId)}&spot=${formatSpotParam(spotA)}${spotB ? `&to=${formatSpotParam(spotB)}` : ""}`;
    let note: string | null = null;
    try {
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) {
        await navigator.share({ title: `A spot in ${areaName ?? "this place"} · Piltri`, url: link });
      } else {
        await navigator.clipboard.writeText(link);
        note = "Link copied";
      }
    } catch (error) {
      // Not a share sheet closed: the browser wouldn't copy - show it.
      if ((error as Error)?.name !== "AbortError") window.prompt("Copy this link:", link);
    }
    setShareNote(note);
    if (shareNoteTimer.current) clearTimeout(shareNoteTimer.current);
    shareNoteTimer.current = setTimeout(() => setShareNote(null), 2500);
  };
  /** A line of the card: how far from the spot, and roughly how long. */
  const spotRow = (row: { key: string; kind: MapKind | "spot"; label: string; name: string; lat: number; lng: number }, from: SpotPoint): SpotRow => {
    const km = straightLineKm(from, row);
    const time =
      km <= WALK_MAX_KM
        ? `~${Math.max(1, Math.round(((km * ROAD_DETOUR_FACTOR) / WALK_KMH) * 60))} min walk`
        : `~${formatDriveTime(driveMinutes(km) ?? 1)} by car`;
    return { key: row.key, kind: row.kind, label: row.label, name: row.name, distance: spotDistance(km), time };
  };
  const spotJourneyText =
    spotJourney === "finding"
      ? "Finding the roads…"
      : spotJourney
        ? `${formatDriveTime(Math.max(1, Math.round(spotJourney.minutes)))} ${spotJourney.mode === "foot" ? "on foot" : "by car"} · ${formatDistanceKm(spotJourney.km, prefs)} by road`
        : spotTo
          ? "No road route found - straight line shown"
          : null;

  // Expanding or shrinking - from any of the three buttons, a figure's
  // place on a phone, a phone or a computer - goes through here, the same
  // every time (2026-11-07, owner: "align strictly"): resized and drawn at
  // once, before the screen updates (never a stretched or blank frame),
  // then one camera move on the shared curve while the page animates the
  // box: expanding frames the place in the whole map; shrinking goes back
  // to the view from before (2026-11-06, owner).
  const firstExpandedRef = useRef(true);
  useLayoutEffect(() => {
    const map = mapRef.current;
    const first = firstExpandedRef.current;
    firstExpandedRef.current = false;
    if (!map || first) return;
    const back = preExpandCameraRef.current;
    const before = { center: map.getCenter(), zoom: map.getZoom() };
    const fromHeight = lastHeightRef.current;
    if (expanded) preExpandCameraRef.current = before;
    else preExpandCameraRef.current = null;
    map.resize();
    if (mapLoadedRef.current) map.redraw();
    framedThisCommitRef.current = true;
    const height = map.getContainer().clientHeight;
    if (expanded && height - fromHeight > 20 && !prefersReducedMotion()) {
      // A phone: the map now fills the screen, but the page's curtain
      // shows only its old slot at first - the same view there (the place
      // held in the slot's middle by padding the rest), then the curtain
      // opens and the camera glides to the place's framing in the whole
      // map, together (2026-11-08, owner: "like a curtain").
      const frame = homeFrame(map);
      const target = frame ? map.cameraForBounds(frame.bounds, { padding: frame.padding, ...(frame.maxZoom != null && { maxZoom: frame.maxZoom }) }) : undefined;
      map.jumpTo({ ...before, padding: { ...NO_PADDING, bottom: height - fromHeight } });
      map.easeTo({ ...(target && { center: target.center, zoom: target.zoom }), padding: NO_PADDING, ...cameraMotion() });
      runCurtain(fromHeight, height);
    } else if (expanded) {
      frameHome(map);
    } else if (back && headingBackRef.current) {
      // Already there (collapsing): settle exactly, the padding let go now
      // the map is the slot's size.
      for (const a of curtainRef.current) a.cancel();
      curtainRef.current = [];
      map.jumpTo({ ...back, padding: NO_PADDING });
    } else if (back && !focusRef.current) {
      map.easeTo({ ...back, padding: NO_PADDING, ...cameraMotion() });
    } else {
      frameHome(map);
    }
    headingBackRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  // A computer's section panel opening or closing beside the column: the
  // map glides across by half the room it takes or gives back, so what's
  // in the middle of the free room stays there.
  const panelWasRef = useRef(sidePanelOpen);
  useEffect(() => {
    const map = mapRef.current;
    const was = panelWasRef.current;
    panelWasRef.current = sidePanelOpen;
    if (!map || was === sidePanelOpen || compactRef.current || !mapLoadedRef.current) return;
    const width = map.getContainer().clientWidth;
    const shift = (leftRoom(width, sidePanelOpen) - leftRoom(width, was)) / 2;
    if (shift) map.panBy([-shift, 0], cameraMotion(520));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sidePanelOpen]);

  // A phone taking the map back into the page: the curtain closes up to
  // the slot, and at the same pace the camera heads back to the view from
  // before, held in the middle of what stays open - so the slot lands on
  // exactly that view. The lists fade; the locator and the credit line
  // ride the curtain's edge.
  useLayoutEffect(() => {
    const map = mapRef.current;
    if (collapseTo == null || !map) return;
    const height = map.getContainer().clientHeight;
    // No view from before (the place changed while expanded): the place's
    // own framing in the slot - its middle, and the zoom that fits it in
    // the slot's height.
    if (!preExpandCameraRef.current) {
      const frame = homeFrame(map);
      const pad = frame?.padding as { top: number; right: number; bottom: number; left: number } | undefined;
      const fit = frame && pad ? map.cameraForBounds(frame.bounds, { padding: { ...pad, bottom: pad.bottom + Math.max(0, height - collapseTo) } }) : undefined;
      if (frame && fit?.zoom != null) preExpandCameraRef.current = { center: frame.bounds.getCenter(), zoom: Math.min(fit.zoom, frame.maxZoom ?? 22) };
    }
    const back = preExpandCameraRef.current;
    if (!back) return;
    headingBackRef.current = true;
    map.easeTo({ ...back, padding: { ...NO_PADDING, bottom: Math.max(0, height - collapseTo) }, ...cameraMotion() });
    runCurtain(height, collapseTo);
    for (const el of [topListRef.current]) el?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: "ease-out", fill: "forwards" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collapseTo]);

  // A Yes: look for every place of its kind in the map's tiles (lib/
  // mapPlaces.ts) - the dataset's own nearest 6 show meanwhile, and stay
  // where the tiles have nothing near them.
  useEffect(() => {
    setTilePlaces(null);
    if (!focus || focus.style !== "pin" || focus.complete || focus.kind === "capital" || !hasMapPlaces(focus.kind)) return;
    const controller = new AbortController();
    // Redrawn at most every 300 ms while tiles come in (a redraw per tile
    // slowed big cities down).
    let shownAt = 0;
    loadMapPlaces(focus.kind, { lat, lng }, controller.signal, (places, done) => {
      tilePlacesRef.current = { focus, places };
      if (done || Date.now() - shownAt > 300) {
        shownAt = Date.now();
        setTilePlaces({ places, done });
      }
    }).catch(() => {});
    return () => controller.abort();
  }, [focus, lat, lng]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoadedRef.current || !focus || !tilePlaces) return;
    drawFocusPoints(map, focus, mergePlaces({ lat, lng }, focus.points, tilePlaces.places));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tilePlaces]);

  // Show (or clear) a figure's place: the point, a dashed line from the
  // centre, framed together - back to the place's own framing when closed.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // The expanded layout effect has just framed this (a phone opening a
    // figure's place full screen): not a second move on top of it.
    const framedAlready = framedThisCommitRef.current;
    const frame = (ms?: number) => frameHome(map, ms);
    const apply = () => {
      const source = map.getSource(FOCUS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
      if (!source) return;
      const point = focus?.points[0];
      // Redrawn when the map changes size too: with every place the tiles
      // gave, once they're in.
      const tiles = tilePlacesRef.current?.focus === focus ? tilePlacesRef.current.places : null;
      drawFocusPoints(map, focus, focus && tiles ? mergePlaces({ lat, lng }, focus.points, tiles) : focus?.points ?? []);
      (map.getSource(FOCUS_CIRCLE_ID) as maplibregl.GeoJSONSource | undefined)?.setData(
        focus?.style === "pin" && !focus.complete && focus.kind !== "capital"
          ? (circlePolygon(lat, lng, yesRadiusKm(focus.kind)) as any)
          : { type: "FeatureCollection", features: [] }
      );
      source.setData({
        type: "FeatureCollection",
        features: point && focus?.style === "journey"
          ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[lng, lat], [point.lng, point.lat]] } }]
          : [],
      } as any);
      // The road journey replaces the straight line once it's back (on
      // foot for a short one); if the server can't answer, the line stays.
      const routeSource = map.getSource(FOCUS_ROUTE_ID) as maplibregl.GeoJSONSource | undefined;
      const token = ++routeTokenRef.current;
      routeBoundsRef.current = null;
      routeSource?.setData({ type: "FeatureCollection", features: [] });
      setRouteInfo(null);
      if (point && focus?.style === "journey") {
        const mode = straightLineKm({ lat, lng }, point) <= WALK_MAX_KM ? "foot" : "car";
        fetchRoute({ lng, lat }, point, mode).then((route) => {
          if (!route || token !== routeTokenRef.current) return;
          source.setData({ type: "FeatureCollection", features: [] });
          routeSource?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route.coordinates } } as any);
          const bounds = new maplibregl.LngLatBounds();
          for (const c of route.coordinates) bounds.extend(c);
          routeBoundsRef.current = bounds;
          setRouteInfo(`${formatDistanceKm(route.km, prefs)} · ${formatDriveTime(Math.max(1, Math.round(route.minutes)))} ${mode === "foot" ? "on foot" : "by car"}`);
          frame();
        });
      }
      if (!framedAlready) frame();
      // Shown before the map had loaded: once it has fully drawn, frame
      // again - the outline may have arrived, or the size settled, since.
      if (late) map.once("idle", () => frame(0));
    };
    const late = !mapLoadedRef.current;
    if (mapLoadedRef.current) apply();
    else map.once("load", apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, lat, lng]);

  // The end of every commit: the next one starts unframed.
  useEffect(() => {
    framedThisCommitRef.current = false;
  });

  return (
    // Its own layer (isolate): what floats on the map stays under the
    // page's own panels - a computer's place column above all.
    <div className={cn("relative isolate w-full h-full", corner === "country" && "map-country-view", corner === "photo" && "map-photo-view")}>
      <div ref={containerRef} className="w-full h-full" />
      {focusChip && (
        // Only what the filter bar can't say (2026-11-12, owner: a "Forest"
        // chip stayed in the corner once the bar was closed - "not useful";
        // the filters button stays coloured while any kind is on instead): a
        // journey - how far, how long, and the same one in Google Maps - or
        // a figure of a kind the bar doesn't offer. Top right, beside the
        // buttons, under the bar and the address box; kept clear of the
        // floating city card and panel on a computer.
        <div
          style={{
            top: shownTop,
            right: shownRight,
            maxWidth: `min(46rem, calc(100% - ${shownRight + 10 + (compact ? 0 : sidePanelOpen ? 784 : 384)}px))`,
          }}
          className={cn(
            "absolute z-10 flex max-h-[96px] flex-wrap items-start justify-end gap-1.5 overflow-y-auto p-0.5 [scrollbar-width:thin] sm:max-h-[142px]",
            BUTTON_GLIDE
          )}
        >
          {focus && focusChip && (
            <ShownChip
              kind={focus.kind}
              label={focus.style === "pin" ? LAYER_LABELS[focus.kind as InsideKind] ?? focus.title : focus.title}
              detail={[
                focus.style === "pin" ? yesCount(focus, tilePlaces, { lat, lng }, insideFigures?.[focus.kind as InsideKind]?.count) : "",
                !focus.points.length && !tilePlaces?.places.length ? "none found nearby" : "",
                routeInfo ?? "",
              ].filter(Boolean).join(" · ")}
              link={
                focus.style === "journey" && focus.points[0]
                  ? {
                      href: googleMapsDirectionsUrl({ lat, lng }, focus.points[0], straightLineKm({ lat, lng }, focus.points[0]) <= WALK_MAX_KM ? "foot" : "car"),
                      label: "Open this journey in Google Maps",
                    }
                  : null
              }
              onClose={() => onCloseFocus?.()}
            />
          )}
        </div>
      )}
      {addressShown && (
        // The address box: left of the buttons, above what's shown.
        <div style={{ top: addressBoxTop, right: shownRight, width: `min(22rem, calc(100% - ${shownRight + 10}px))` }} className={cn("absolute z-20", BUTTON_GLIDE)}>
          <AddressSearch
            placeName={areaName?.split(",")[0]}
            box={searchBoxFor(
              { lat, lng },
              areaBoundsRef.current && {
                west: areaBoundsRef.current.getWest(),
                south: areaBoundsRef.current.getSouth(),
                east: areaBoundsRef.current.getEast(),
                north: areaBoundsRef.current.getNorth(),
              }
            )}
            near={{ lat, lng }}
            autoFocus={addressOpen}
            onPick={pickAddress}
            onClose={closeAddress}
          />
        </div>
      )}
      {pickingDestination && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 rounded-pill bg-ink-900/80 text-white text-xs px-4 py-2">
          Click the map to place your second pin
        </div>
      )}
      {onMapClick && !pinnedCoords && !pickingDestination && (
        <div className="absolute bottom-6 right-4 rounded-pill bg-ink-900/80 text-white text-xs px-4 py-2">
          Drop a pin for local details
        </div>
      )}
      {onToggleExpanded && (
        // Under the zoom buttons, in their style.
        <button
          type="button"
          onClick={onToggleExpanded}
          aria-label={expanded ? "Make the map smaller" : "Expand the map"}
          title={expanded ? "Make the map smaller" : "Expand the map"}
          style={{ top: expandTop, right: buttonsRight }}
          className={cn("absolute z-10 flex h-[29px] w-[29px] items-center justify-center rounded bg-white text-ink-900 shadow-[0_0_0_2px_rgba(0,0,0,0.1)] hover:bg-surface-muted", BUTTON_GLIDE)}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            {expanded ? (
              <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
            ) : (
              <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
            )}
          </svg>
        </button>
      )}
      {(expanded || !compact || onToggleExpanded) && (
        // The layer list and spots: under the zoom and expand buttons, in
        // their style. On the page's map each expands it, and turning the
        // last one off takes it back (expandFor / releaseFor).
        <>
          <button
            type="button"
            onClick={() => {
              if (listShown) {
                // What's ticked stays shown.
                setLayersOpen(false);
                releaseFor("list");
              } else {
                expandFor("list");
                setLayersOpen(true);
              }
            }}
            aria-label="Places to show on the map"
            aria-expanded={listShown}
            title="Places to show on the map"
            style={{ top: layersTop, right: buttonsRight }}
            className={cn(
              "absolute z-10 flex h-[29px] w-[29px] items-center justify-center rounded shadow-[0_0_0_2px_rgba(0,0,0,0.1)]",
              BUTTON_GLIDE,
              listShown || layerKinds.length || focusKind ? "bg-piltri-amber text-white" : "bg-white text-ink-900 hover:bg-surface-muted"
            )}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 3l9 5-9 5-9-5z" />
              <path d="M3 13l9 5 9-5" />
            </svg>
          </button>
          {placeId && (
            // Drop a spot (2026-10-31, owner): under the layer button. On,
            // it waits for a tap; off, the spot goes (a saved one stays on
            // the map).
            <button
              type="button"
              onClick={() => {
                if (spotOn) {
                  turnSpotOff();
                } else {
                  expandFor("spot");
                  setStreetMode(false);
                  setSpotMode("a");
                }
              }}
              aria-label="Drop a spot on the map"
              aria-pressed={spotOn}
              title={spotOn ? "Remove the spot" : "Drop a spot: what's near it, journeys, save and share"}
              style={{ top: spotTop, right: buttonsRight }}
              className={cn(
                "absolute z-10 flex h-[29px] w-[29px] items-center justify-center rounded shadow-[0_0_0_2px_rgba(0,0,0,0.1)]",
                BUTTON_GLIDE,
                spotOn ? "bg-piltri-amber text-white" : "bg-white text-ink-900 hover:bg-surface-muted"
              )}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 21s-6.5-6.2-6.5-11.2a6.5 6.5 0 0 1 13 0C18.5 14.8 12 21 12 21z" />
                <circle cx="12" cy="9.8" r="2.3" />
              </svg>
            </button>
          )}
          {addressButton && (
            // Search an address (2026-11-11, owner): under the spot button -
            // the address found becomes the spot.
            <button
              type="button"
              onClick={toggleAddress}
              aria-label="Search an address"
              aria-pressed={addressOpen}
              title={areaName ? `Search an address in ${areaName.split(",")[0]}` : "Search an address"}
              style={{ top: addressTop, right: addressRight }}
              className={cn(
                "absolute z-10 flex h-[29px] w-[29px] items-center justify-center rounded shadow-[0_0_0_2px_rgba(0,0,0,0.1)]",
                BUTTON_GLIDE,
                addressOpen ? "bg-piltri-amber text-white" : "bg-white text-ink-900 hover:bg-surface-muted"
              )}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="11" cy="11" r="6.5" />
                <path d="M16 16l4.5 4.5" />
              </svg>
            </button>
          )}
          {!smallMap && (
            // Street View, as in Google (2026-11-29, owner): on, it waits
            // for a tap on a street, which opens Google Street View there -
            // a link out, no API (Google's coverage lines can't be shown on
            // another map).
            <button
              type="button"
              onClick={() => {
                if (!streetMode && spotMode) setSpotMode(null);
                setStreetMode(!streetMode);
              }}
              aria-label="Street View: tap a street to open it in Google"
              aria-pressed={streetMode}
              title={streetMode ? "Cancel Street View" : "Street View: tap a street (opens Google)"}
              style={{ top: streetTop, right: streetRight }}
              className={cn(
                "absolute z-10 flex h-[29px] w-[29px] items-center justify-center rounded shadow-[0_0_0_2px_rgba(0,0,0,0.1)]",
                BUTTON_GLIDE,
                streetMode ? "bg-piltri-amber text-white" : "bg-white text-ink-900 hover:bg-surface-muted"
              )}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="12" cy="5" r="2.2" />
                <path d="M9 21v-6H7.5v-4.5a2 2 0 0 1 2-2h5a2 2 0 0 1 2 2V15H15v6" />
              </svg>
            </button>
          )}
          {listShown && (
            // The filter bar (2026-11-11, owner: "the window is actually not
            // needed ... only the buttons at the top, smaller, on all the
            // screen horizontally ... click on the one you want, it changes
            // colour and appears clicked"): a row of small buttons along the
            // top of the map, left of the map's own buttons, scrolling
            // sideways when they don't all fit (a mouse wheel scrolls it
            // too). A kind on fills with its icon's colour and says how
            // many. Select all / Clear all first; the spots saved here last.
            <div
              ref={topListRef}
              role="toolbar"
              aria-label="Places to show on the map"
              title={listNote}
              style={{ right: buttonsRight + 38 }}
              onWheel={(e) => {
                const el = e.currentTarget;
                if (el.scrollWidth > el.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
              }}
              className="absolute left-[10px] top-[10px] z-20 flex items-center gap-1.5 overflow-x-auto px-0.5 py-1 [scrollbar-width:none] motion-safe:animate-fade-in"
            >
              {allToggle()}
              {offeredKinds.map((kind) => {
                const on = layerKinds.includes(kind) || kind === focusKind;
                const n = insideFigures?.[kind as InsideKind]?.count ?? layerCounts[kind]?.n ?? 0;
                const color = mapIconColor(kind as MapKind);
                return (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={on}
                    title={LAYER_LABELS[kind as InsideKind]}
                    onClick={() => toggleLayer(kind)}
                    style={on ? { backgroundColor: color, borderColor: color } : undefined}
                    className={cn(
                      "flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border pl-1 pr-2.5 text-[12px] font-medium shadow-[0_1px_3px_rgba(30,26,22,0.18)] transition-colors",
                      on ? "text-white shadow-[inset_0_1px_2px_rgba(0,0,0,0.25)]" : "border-white bg-white text-ink-700 hover:bg-surface-muted"
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={mapIconUrl(kind)} alt="" width={22} height={22} className="shrink-0" />
                    {BAR_LABELS[kind as InsideKind]}
                    {on && n > 0 && <span className="font-normal text-white/85 tabular-nums">{COMPACT_COUNT.format(n)}</span>}
                  </button>
                );
              })}
              {savedSpots.map((saved) => (
                <button
                  key={`${saved.lat},${saved.lng}`}
                  type="button"
                  title={`Your spot, ${formatDistanceKm(straightLineKm({ lat, lng }, saved), prefs)} from the centre`}
                  onClick={() => openSpot({ lat: saved.lat, lng: saved.lng, name: saved.name })}
                  className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-pill border border-white bg-white pl-2 pr-2.5 text-[12px] font-medium text-ink-700 shadow-[0_1px_3px_rgba(30,26,22,0.18)] hover:bg-surface-muted"
                >
                  <svg viewBox="0 0 24 24" width="13" height="13" fill={SPOT_COLOR} aria-hidden className="shrink-0">
                    <path d="M12 20.3s-7.6-4.6-9.2-9.4C1.6 7.3 3.7 4.2 7 4.2c2.1 0 3.6 1.2 5 3 1.4-1.8 2.9-3 5-3 3.3 0 5.4 3.1 4.2 6.7-1.6 4.8-9.2 9.4-9.2 9.4z" />
                  </svg>
                  {saved.name ?? "Your spot"}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {streetMode && (
        <div className="absolute bottom-8 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-pill bg-ink-900/80 py-1.5 pl-4 pr-1.5 text-xs text-white">
          Tap a street to open Street View
          <button type="button" onClick={() => setStreetMode(false)} className="rounded-pill bg-white/15 px-2.5 py-0.5 hover:bg-white/25">
            Cancel
          </button>
        </div>
      )}
      {spotMode === "a" && (
        <div className="absolute bottom-8 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-pill bg-ink-900/80 py-1.5 pl-4 pr-1.5 text-xs text-white">
          Tap the map to drop your spot
          <button type="button" onClick={cancelPlacing} className="rounded-pill bg-white/15 px-2.5 py-0.5 hover:bg-white/25">
            Cancel
          </button>
        </div>
      )}
      {listHere && spotA && spotMode !== "a" && (
        // Bottom left, above the credit line; on a phone, at most about half
        // the map, scrolling inside.
        <div ref={spotCardRef} className="absolute bottom-6 left-3 z-10 flex max-h-[45%] w-[calc(100%-1.5rem)] flex-col sm:max-h-[calc(100%-110px)] sm:w-[300px]">
          <SpotCard
            name={spotA.name}
            coords={`${spotA.lat.toFixed(5)}, ${spotA.lng.toFixed(5)}`}
            rows={spotNearest && spotNearest.map((row) => spotRow(row, spotA))}
            second={spotB && spotRow({ key: "second", kind: "spot", label: "Second spot", name: spotB.name ?? "Your second spot", lat: spotB.lat, lng: spotB.lng }, spotA)}
            placingSecond={spotMode === "b"}
            target={spotTarget}
            journey={spotJourneyText}
            journeyUrl={spotTo ? googleMapsDirectionsUrl(spotA, spotTo, spotTravelMode) : null}
            streetViewUrl={streetViewUrl(spotA)}
            saved={spotSaved}
            shareNote={shareNote}
            onPick={(key) => setSpotTarget((current) => (current === key ? null : key))}
            onAddSecond={() => setSpotMode((mode) => (mode === "b" ? null : "b"))}
            onClearSecond={() => {
              setSpotB(null);
              setSpotTarget((current) => (current === "second" ? null : current));
            }}
            onToggleSave={toggleSaveSpot}
            onShare={shareSpot}
            onClose={turnSpotOff}
          />
        </div>
      )}
      {/* What sits along the map's bottom edge, on a layer that follows
       *  the curtain's edge as a phone's map opens and closes (runCurtain). */}
      <div ref={overlayRef} className="pointer-events-none absolute inset-x-0 top-0 z-10 h-full">
        {corner === "photo" && photoInfo && photoFrom && (
          <PhotoCover
            photo={photoInfo}
            placeName={areaName?.split(",")[0]}
            from={photoFrom}
            to={photoSquare()}
            reserveRight={locatorRight + locatorSize + 12}
            closeSignal={photoCloseSignal}
            loadGallery={
              placeId && countryCode
                ? () => getCityGallery(countryCode, placeId).then((list) => list?.map(placePhoto).filter((p): p is PlacePhoto => p != null) ?? null)
                : undefined
            }
            onClosed={() => toggleCorner("photo")}
          />
        )}
        {locatorShown && countryCode && (
          // Over the photo too (2026-11-17, owner: keep the country and the
          // city's map): the city's map takes the photo's place.
          <div
            ref={locatorWrapRef}
            className={cn("pointer-events-auto absolute flex", phonePlace?.row ? "flex-row-reverse items-start" : "flex-col-reverse items-end")}
            style={{
              right: locatorRight,
              ...(phonePlace ? { top: phonePlace.top } : { bottom: locatorBottom }),
              gap: cornerGap,
              transformOrigin: "100% 100%",
            }}
          >
            {corner === "country" ? (
              <CityCorner shot={cityShot} placeName={areaName?.split(",")[0]} size={locatorSize} onBack={closeCountry} />
            ) : (
              <CountryLocator
                countryCode={countryCode}
                countryName={countryName}
                placeName={areaName?.split(",")[0]}
                lat={lat}
                lng={lng}
                size={locatorSize}
                onOpen={(bounds) => {
                  // From the photo: straight to the country.
                  if (corner === "photo") setCorner(null);
                  openCountry(bounds);
                }}
              />
            )}
            {photoInfo && corner === "photo" && (
              <CityCorner shot={cityShot} placeName={areaName?.split(",")[0]} size={locatorSize} onBack={() => setPhotoCloseSignal((n) => n + 1)} />
            )}
            {photoInfo && (!corner || corner === "country") && (
              // In the country view too (2026-11-17, owner): back to the
              // city, and the photo opens.
              <PlacePhotoCorner
                photo={photoInfo}
                placeName={areaName?.split(",")[0]}
                size={locatorSize}
                onOpen={() => {
                  if (corner === "country") closeCountry();
                  openPhoto();
                }}
                onFail={() => setPhotoFailed(true)}
              />
            )}
          </div>
        )}
        <div className="pointer-events-auto">
          <MapCredit routes={!!routeInfo || !!spotTo} />
        </div>
      </div>
    </div>
  );
}
