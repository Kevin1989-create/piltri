import type { Map as MaplibreMap } from "maplibre-gl";

/**
 * Piltri's own map look (2026-12-05, owner: the map looked "not clean, too
 * kiddy ... it has to look amazing"). The "liberty" basemap's every colour
 * set by hand to one quiet palette, rather than its own toned down: an
 * atlas on warm paper - sage greens, soft slate water, white streets with
 * fine warm edges, the motorways alone in a pale gold, ink labels on a
 * paper halo, no outlines round parks, no pink hospitals or yellow roads.
 * The place itself, drawn on top in Piltri's amber, is what stands out.
 */

export const PAPER = "#F4F1EB";
const PAPER_DEEP = "#EDE8E0";
const SAGE = "#DCE4D2";
const SAGE_DEEP = "#CFDBC5";
const WATER = "#B9CFDC";
const WATER_LINE = "#A9C3D2";
const WATER_TEXT = "#5F7A89";
const BUILDING = "#E6E2DB";
const BUILDING_EDGE = "#DAD4CA";
const EDGE = "#DDD4C7";
const EDGE_MAJOR = "#D2C6B5";
const GOLD = "#F1E2C2";
const GOLD_EDGE = "#D6BE8F";
const RAIL = "#C4BBAF";
const INK = "#2E2822";
const INK_SOFT = "#5C534A";
const INK_FAINT = "#8A7F72";

type Paint = Record<string, unknown>;

/** Each layer's paint, by the liberty style's layer id (a prefix ending in
 *  "*" matches every layer starting with it). */
const PAINT: [string, Paint][] = [
  ["background", { "background-color": PAPER }],
  ["park", { "fill-color": SAGE, "fill-opacity": 0.85, "fill-outline-color": "rgba(0,0,0,0)" }],
  ["park_outline", { "line-opacity": 0 }],
  ["landuse_residential", { "fill-color": PAPER_DEEP, "fill-opacity": 0.55 }],
  ["landcover_wood", { "fill-color": SAGE_DEEP, "fill-opacity": 0.7 }],
  ["landcover_grass", { "fill-color": SAGE, "fill-opacity": 0.7 }],
  ["landcover_ice", { "fill-color": "#EEF2F2" }],
  ["landcover_wetland", { "fill-opacity": 0.25 }],
  ["landcover_sand", { "fill-color": "#EEE5D2" }],
  ["landuse_pitch", { "fill-color": SAGE }],
  ["landuse_track", { "fill-color": SAGE }],
  ["landuse_cemetery", { "fill-color": SAGE_DEEP }],
  ["landuse_hospital", { "fill-color": PAPER_DEEP }],
  ["landuse_school", { "fill-color": PAPER_DEEP }],
  ["water", { "fill-color": WATER }],
  ["waterway_*", { "line-color": WATER_LINE }],
  ["aeroway_fill", { "fill-color": PAPER_DEEP }],
  ["aeroway_runway", { "line-color": "#E4DDD2" }],
  ["aeroway_taxiway", { "line-color": "#E4DDD2" }],
  // Roads: white, on a fine warm edge; the motorways pale gold.
  ["*_motorway_casing", { "line-color": GOLD_EDGE }],
  ["*_motorway_link_casing", { "line-color": GOLD_EDGE }],
  ["*_motorway", { "line-color": GOLD }],
  ["*_motorway_link", { "line-color": GOLD }],
  ["*_trunk_primary_casing", { "line-color": EDGE_MAJOR }],
  ["*_trunk_primary", { "line-color": "#FFFFFF" }],
  ["*_secondary_tertiary_casing", { "line-color": EDGE }],
  ["*_secondary_tertiary", { "line-color": "#FFFFFF" }],
  ["*_link_casing", { "line-color": EDGE }],
  ["*_link", { "line-color": "#FFFFFF" }],
  ["*_minor_casing", { "line-color": EDGE }],
  ["road_minor_casing", { "line-color": EDGE }],
  ["bridge_street_casing", { "line-color": EDGE }],
  ["tunnel_street_casing", { "line-color": EDGE }],
  ["*_minor", { "line-color": "#FFFFFF" }],
  ["bridge_street", { "line-color": "#FFFFFF" }],
  ["*_service_track_casing", { "line-color": EDGE }],
  ["*_service_track", { "line-color": "#FFFFFF" }],
  ["*_path_pedestrian_casing", { "line-color": EDGE }],
  ["*_path_pedestrian", { "line-color": "#FFFFFF", "line-opacity": 0.9 }],
  ["*_rail", { "line-color": RAIL }],
  ["*_rail_hatching", { "line-color": RAIL }],
  ["building", { "fill-color": BUILDING, "fill-outline-color": BUILDING_EDGE }],
  ["boundary_3", { "line-color": "#C3B8AA" }],
  ["boundary_2", { "line-color": "#A89C8D" }],
  ["boundary_disputed", { "line-color": "#A89C8D" }],
  // Labels: ink on a paper halo.
  ["waterway_line_label", { "text-color": WATER_TEXT, "text-halo-color": PAPER, "text-halo-width": 1.2 }],
  ["water_name_*", { "text-color": WATER_TEXT, "text-halo-color": "rgba(198,214,223,0.6)", "text-halo-width": 1 }],
  ["poi_*", { "text-color": INK_FAINT, "text-halo-color": PAPER, "text-halo-width": 1.4, "icon-opacity": 0.7 }],
  ["highway-name-*", { "text-color": INK_FAINT, "text-halo-color": "#FFFFFF", "text-halo-width": 1.4 }],
  ["airport", { "text-color": INK_SOFT, "text-halo-color": PAPER, "text-halo-width": 1.4 }],
  ["label_other", { "text-color": INK_FAINT, "text-halo-color": PAPER, "text-halo-width": 1.5 }],
  ["label_village", { "text-color": INK_SOFT, "text-halo-color": PAPER, "text-halo-width": 1.5 }],
  ["label_town", { "text-color": INK, "text-halo-color": PAPER, "text-halo-width": 1.5 }],
  ["label_state", { "text-color": INK_FAINT, "text-halo-color": PAPER, "text-halo-width": 1.5 }],
  ["label_city*", { "text-color": INK, "text-halo-color": PAPER, "text-halo-width": 1.8 }],
  ["label_country_*", { "text-color": INK_SOFT, "text-halo-color": PAPER, "text-halo-width": 1.8 }],
];

const matches = (pattern: string, id: string) => {
  const [head, tail] = pattern.split("*");
  return pattern.includes("*") ? id.startsWith(head) && id.endsWith(tail) && id.length >= head.length + tail.length : id === pattern;
};

/** A width expression ["interpolate", curve, ["zoom"], z, w, ...] times `factor`. */
function widen(value: unknown, factor: number): unknown {
  if (!Array.isArray(value) || value[0] !== "interpolate") return typeof value === "number" ? value * factor : value;
  return value.map((v, i) => (i >= 4 && i % 2 === 1 && typeof v === "number" ? v * factor : v));
}

/** Applies the look - call once the basemap has loaded, before adding any
 *  layers of our own. */
export function applyMapTheme(map: MaplibreMap): void {
  const layers = map.getStyle()?.layers ?? [];
  for (const layer of layers) {
    // The first, most specific match wins (the list runs specific to general
    // within each group).
    const hit = PAINT.find(([pattern]) => matches(pattern, layer.id));
    if (!hit) continue;
    for (const [prop, value] of Object.entries(hit[1])) {
      // Only what the layer type has (a fill's "line-color" would throw).
      if (!prop.startsWith(layer.type === "symbol" ? "text-" : `${layer.type}-`) && !(layer.type === "symbol" && prop.startsWith("icon-"))) continue;
      try {
        map.setPaintProperty(layer.id, prop, value as any);
      } catch {
        // A property this layer doesn't take: left as it was.
      }
    }
  }

  // The shaded relief of the zoomed-out world: in the paper's tones, faint.
  const relief = layers.find((l) => l.type === "raster");
  if (relief) {
    map.setPaintProperty(relief.id, "raster-saturation", -0.85);
    map.setPaintProperty(relief.id, "raster-opacity", 0.35);
    map.setPaintProperty(relief.id, "raster-contrast", -0.2);
  }

  // A clear hierarchy by width: the main streets a touch wider than the
  // style's, side streets as they are; their white middle from zoom 13.5
  // and, before it, the edge alone as a fine warm line from zoom 11.
  for (const id of ["road_trunk_primary", "bridge_trunk_primary", "road_trunk_primary_casing", "bridge_trunk_primary_casing"]) {
    if (map.getLayer(id)) map.setPaintProperty(id, "line-width", widen(map.getPaintProperty(id, "line-width"), 1.2) as any);
  }
  for (const id of ["road_secondary_tertiary", "bridge_secondary_tertiary", "road_secondary_tertiary_casing", "bridge_secondary_tertiary_casing"]) {
    if (map.getLayer(id)) map.setPaintProperty(id, "line-width", widen(map.getPaintProperty(id, "line-width"), 1.1) as any);
  }
  const sideStreetEdge = ["interpolate", ["exponential", 1.2], ["zoom"], 11, 0.4, 12, 0.8, 13, 1.3, 14, 4.4, 20, 21];
  for (const id of ["road_minor_casing", "bridge_street_casing"]) {
    if (!map.getLayer(id)) continue;
    map.setPaintProperty(id, "line-width", sideStreetEdge as any);
    map.setLayerZoomRange(id, 11, 24);
  }

  // Flat buildings from zoom 14, not 3D blocks (2026-11-28, owner: the map
  // felt slow) - the map is always seen from straight above.
  if (map.getLayer("building-3d")) map.setLayoutProperty("building-3d", "visibility", "none");
  if (map.getLayer("building")) {
    map.setLayerZoomRange("building", 14, 24);
    map.setPaintProperty("building", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 14, 0, 15, 1] as any);
  }

  // Shops and offices, where the high streets are (2026-11-08, owner: "like
  // in Google Maps"): kept, as the faintest warm tint under the roads.
  const firstRoad = layers.find((l) => "source-layer" in l && l["source-layer"] === "transportation")?.id;
  if (!map.getLayer("piltri-shopping-areas")) {
    map.addLayer(
      {
        id: "piltri-shopping-areas",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landuse",
        filter: ["match", ["get", "class"], ["retail", "commercial"], true, false],
        paint: {
          "fill-color": "#EBDDCB",
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 12, 0, 13.5, 0.25, 16, 0.22],
        },
      },
      firstRoad
    );
  }

  // Fewer places named, smaller: the minor ones (poi_r20) left out, the
  // rest in small grey type - the streets and the place itself first.
  if (map.getLayer("poi_r20")) map.setLayoutProperty("poi_r20", "visibility", "none");
  for (const id of ["poi_r7", "poi_r1"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "text-size", ["interpolate", ["linear"], ["zoom"], 15, 10.5, 18, 12] as any);
  }

  // Water names in italic, as on a printed map.
  for (const layer of layers) {
    if (layer.type === "symbol" && (layer.id.startsWith("water_name") || layer.id === "waterway_line_label")) {
      try {
        map.setLayoutProperty(layer.id, "text-font", ["Noto Sans Italic"]);
      } catch {
        // The font list as the style has it.
      }
    }
  }
}
