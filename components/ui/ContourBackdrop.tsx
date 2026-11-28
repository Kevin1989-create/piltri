/**
 * Faint contour lines, as on a topographic map, behind the home page's
 * title (2026-11-28, owner: "make it freaking cool"): the one decorative
 * touch on the page, in the brand's amber, fading out towards the search.
 * Drawn once on the server - a few closed, gently irregular loops around a
 * summit off to the right, each a little wobblier than the one inside it.
 */

const CENTRE = { x: 330, y: 120 };
const RINGS = 14;
const POINTS = 72;

function ring(k: number): string {
  const base = 26 + k * 24;
  const pts: string[] = [];
  for (let i = 0; i <= POINTS; i++) {
    const a = (i / POINTS) * Math.PI * 2;
    // Three slow waves, shifting from ring to ring, so the loops never
    // repeat yet stay roughly nested like a real hill.
    const wobble =
      1 +
      0.1 * Math.sin(3 * a + k * 0.45) +
      0.06 * Math.sin(5 * a - k * 0.3 + 1.2) +
      0.035 * Math.sin(9 * a + k * 0.8);
    const r = base * wobble;
    const x = CENTRE.x + r * Math.cos(a) * 1.35;
    const y = CENTRE.y + r * Math.sin(a) * 0.9;
    pts.push(`${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  return pts.join("") + "Z";
}

const PATHS = Array.from({ length: RINGS }, (_, k) => ring(k));

export function ContourBackdrop({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 400 320"
      preserveAspectRatio="xMaxYMin slice"
      className={className}
      style={{
        // Strong near the summit, gone by the search.
        maskImage: "radial-gradient(ellipse 85% 75% at 78% 30%, black 20%, transparent 75%)",
        WebkitMaskImage: "radial-gradient(ellipse 85% 75% at 78% 30%, black 20%, transparent 75%)",
      }}
    >
      <g fill="none" stroke="currentColor" strokeLinejoin="round">
        {PATHS.map((d, k) => (
          // Every fourth line a little firmer, like an index contour.
          <path key={k} d={d} strokeWidth={k % 4 === 3 ? 1.1 : 0.6} opacity={k % 4 === 3 ? 0.9 : 0.6} />
        ))}
      </g>
    </svg>
  );
}
