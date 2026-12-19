import { Link } from "react-router-dom";

// The Tracklex logo: the name on eight scoreboard tiles that climb like a leaderboard, with the X on top in the ball's orange.
// Each tile is a split-flap tile (a thin line through the middle). Resting shape = the staircase.
// `animate` (landing page only): the tiles reshuffle like a live ranking a few times, then settle back into the staircase.
// With "reduce motion" on, or `animate` off, it is always the still staircase.
const NAME = "TRACKLEX";
const TILE = "#123A2F";
const CREAM = "#F5F3EC";
const BALL = "#FF8A1F";
const W = 27;
const GAP = 3;
const B = 56; // baseline of the row
const H0 = 28; // height of the first tile
const STEP = 3.5; // each tile is this much taller than the one before
const heightOf = (i) => H0 + STEP * i;
const DUR = 4;
const CYCLES = 3;

const still = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function Tiles({ animate = false, className = "" }) {
  const moving = animate && !still();
  return (
    <svg viewBox={`0 0 ${NAME.length * (W + GAP) - GAP} ${B}`} aria-hidden="true" className={className}>
      {[...NAME].map((ch, i) => {
        const x = i * (W + GAP);
        const h = heightOf(i);
        const last = i === NAME.length - 1;
        // two other heights this tile visits while the board "reshuffles"
        const v = [h, heightOf((i * 3 + 1) % 8), heightOf((i * 5 + 2) % 8), h, h];
        const kt = "0;0.25;0.5;0.72;1";
        const spl = "0.4 0 0.2 1;0.4 0 0.2 1;0.4 0 0.2 1;0.4 0 0.2 1";
        return (
          <g key={i}>
            <rect x={x} y={B - h} width={W} height={h} rx="4" fill={last ? BALL : TILE}>
              {moving && (
                <>
                  <animate attributeName="height" values={v.join(";")} keyTimes={kt} keySplines={spl} calcMode="spline" dur={`${DUR}s`} repeatCount={CYCLES} />
                  <animate attributeName="y" values={v.map((q) => B - q).join(";")} keyTimes={kt} keySplines={spl} calcMode="spline" dur={`${DUR}s`} repeatCount={CYCLES} />
                </>
              )}
            </rect>
            <line x1={x} y1={B - 17} x2={x + W} y2={B - 17} stroke={last ? "#B85F0E" : "#0A2A21"} strokeWidth="1" />
            <text x={x + W / 2} y={B - 5} textAnchor="middle" fontSize="29" fill={last ? TILE : CREAM} className="font-display" style={{ fontWeight: 800, fontStyle: "italic" }}>
              {ch}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// Always a link to "/": signed out that is the landing page, signed in it is the main home screen.
export default function Logo({ size = "lg", animate = false, className = "" }) {
  return (
    <Link to="/" className={`inline-flex rounded-lg ${className}`}>
      <Tiles animate={animate} className={size === "lg" ? "h-[64px] w-auto" : "h-10 w-auto"} />
      <span className="sr-only">Tracklex - Tournaments Tracker</span>
    </Link>
  );
}
