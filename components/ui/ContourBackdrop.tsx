/**
 * Faint contour lines, as on a topographic map, behind the home page's
 * title (2026-11-28, owner: "make it freaking cool"): the one decorative
 * touch on the page, in the brand's amber, fading out towards the search.
 * Drawn once on the server - a few closed, gently irregular loops around a
 * summit, each a little wobblier than the one inside it.
 *
 * Two hills, not one mirrored (2026-12-01, owner: the two sides looked
 * "aligned ... make them a bit more natural"): each `variant` has its own
 * summit, its own waves and its own lean.
 */

const RINGS = 14;
const POINTS = 72;

interface Hill {
  /** The summit, in the 400x320 drawing. */
  x: number;
  y: number;
  /** Phases and strengths of the three waves, so no two hills match. */
  phase: [number, number, number];
  wave: [number, number, number];
  /** Stretch across and down, and the lean of the whole hill (radians). */
  sx: number;
  sy: number;
  tilt: number;
  /** How far apart the rings are. */
  step: number;
}

const HILLS: Record<"right" | "left", Hill> = {
  right: { x: 170, y: 110, phase: [0, 1.2, 0], wave: [0.1, 0.06, 0.035], sx: 1.35, sy: 0.9, tilt: 0, step: 24 },
  left: { x: 250, y: 185, phase: [2.1, 0.4, 1.7], wave: [0.13, 0.05, 0.045], sx: 1.15, sy: 1.0, tilt: -0.35, step: 21 },
};

function ring(h: Hill, k: number): string {
  const base = 22 + k * h.step;
  const pts: string[] = [];
  const cos = Math.cos(h.tilt);
  const sin = Math.sin(h.tilt);
  for (let i = 0; i <= POINTS; i++) {
    const a = (i / POINTS) * Math.PI * 2;
    // Three slow waves, shifting from ring to ring, so the loops never
    // repeat yet stay roughly nested like a real hill.
    const wobble =
      1 +
      h.wave[0] * Math.sin(3 * a + k * 0.45 + h.phase[0]) +
      h.wave[1] * Math.sin(5 * a - k * 0.3 + h.phase[1]) +
      h.wave[2] * Math.sin(9 * a + k * 0.8 + h.phase[2]);
    const r = base * wobble;
    const dx = r * Math.cos(a) * h.sx;
    const dy = r * Math.sin(a) * h.sy;
    const x = h.x + dx * cos - dy * sin;
    const y = h.y + dx * sin + dy * cos;
    pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return pts.join("") + "Z";
}

const PATHS = {
  right: Array.from({ length: RINGS }, (_, k) => ring(HILLS.right, k)),
  left: Array.from({ length: RINGS }, (_, k) => ring(HILLS.left, k)),
};

export function ContourBackdrop({ className, variant = "right" }: { className?: string; variant?: "right" | "left" }) {
  const h = HILLS[variant];
  const at = `${Math.round((h.x / 400) * 100)}% ${Math.round((h.y / 320) * 100)}%`;
  return (
    <svg
      aria-hidden
      viewBox="0 0 400 320"
      preserveAspectRatio={variant === "right" ? "xMaxYMin slice" : "xMinYMin slice"}
      className={className}
      style={{
        // Strong near the summit, gone by the search.
        maskImage: `radial-gradient(ellipse 85% 75% at ${at}, black 20%, transparent 75%)`,
        WebkitMaskImage: `radial-gradient(ellipse 85% 75% at ${at}, black 20%, transparent 75%)`,
      }}
    >
      <g fill="none" stroke="currentColor" strokeLinejoin="round">
        {PATHS[variant].map((d, k) => (
          // Every fourth line a little firmer, like an index contour.
          <path key={k} d={d} strokeWidth={k % 4 === 3 ? 1.1 : 0.6} opacity={k % 4 === 3 ? 0.9 : 0.6} />
        ))}
      </g>
    </svg>
  );
}
