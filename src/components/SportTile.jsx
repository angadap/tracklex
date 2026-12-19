import { Link } from "react-router-dom";
import { SPORT_ICONS } from "./SportIcons.jsx";

// Each sport's signature flight path, drawn as the dotted trail from the logo. The ball travels along it on a sport that is set up.
// path: where the ball goes; table: draw the table line; still: where the ball rests when motion is off.
const ART = {
  "table-tennis": { path: "M4 14 Q16 27 25 40 Q50 -6 75 40 Q84 27 96 14", ball: "#FF8A1F", table: true, still: [60, 20.7] },
  badminton: { path: "M6 40 Q50 -10 94 40", ball: "#fff", table: false, still: [61, 16.7] },
};

const noMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function Trail({ art, live }) {
  const still = !live || noMotion();
  return (
    <svg viewBox="0 0 100 46" aria-hidden="true" className="absolute inset-x-0 top-[13%] w-full">
      <path d={art.path} stroke="#fff" strokeOpacity="0.6" strokeWidth="1.3" strokeLinecap="round" strokeDasharray="0.1 3" fill="none" />
      {art.table && <rect x="0" y="42.4" width="100" height="1.4" fill="#fff" fillOpacity="0.55" />}
      {still ? (
        <circle cx={art.still[0]} cy={art.still[1]} r="2.7" fill={art.ball} />
      ) : (
        <circle r="2.7" fill={art.ball}>
          <animateMotion dur="3.4s" repeatCount="indefinite" path={art.path} keyPoints="0;1;0" keyTimes="0;0.5;1" calcMode="linear" />
        </circle>
      )}
    </svg>
  );
}

// A square sport tile: the sport's gradient, its flight path, its name, and a real status line.
export default function SportTile({ sport, status }) {
  const Icon = SPORT_ICONS[sport.slug];
  const art = ART[sport.slug];
  return (
    <Link
      to={`/sport/${sport.slug}`}
      className="card-press relative block aspect-square overflow-hidden rounded-[26px] p-4 text-white"
      style={{ background: sport.gradient }}
    >
      {Icon && <Icon className="absolute -bottom-8 -right-8 h-36 w-36 text-white/15" />}
      {art && <Trail art={art} live={sport.ready} />}
      <span className="relative inline-flex rounded-full bg-black/30 px-2.5 py-1 text-[11px] font-bold">{status}</span>
      <span className="absolute inset-x-4 bottom-4 block font-display text-[28px] font-extrabold italic uppercase leading-[0.92]">
        {sport.name}
      </span>
    </Link>
  );
}
