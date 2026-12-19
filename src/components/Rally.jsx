// A side view of a table-tennis table with the ball rallying across the net. It is the one moving thing on the landing page.
// The ball ping-pongs along a path with two bounces; short-lived copies a moment behind it make the comet trail.
// With "reduce motion" on, it shows one frozen moment of the rally instead.
const PATH = "M14 48 Q62 96 96 140 Q195 -20 294 140 Q328 96 376 48";
const DUR = "2.8s";
const GHOSTS = [
  { lag: 0.05, r: 5, o: 0.55 },
  { lag: 0.1, r: 4, o: 0.38 },
  { lag: 0.15, r: 3, o: 0.24 },
  { lag: 0.2, r: 2.2, o: 0.14 },
];
const FROZEN = { ball: [230, 70], trail: [[214, 63, 5, 0.55], [198, 60.5, 4, 0.38], [182, 61.5, 3, 0.24], [166, 66.5, 2.2, 0.14]] };

const still = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function Moving({ r, fill, opacity = 1, lag = 0 }) {
  return (
    <circle r={r} fill={fill} opacity={opacity} visibility={lag ? "hidden" : "visible"}>
      {lag > 0 && <set attributeName="visibility" to="visible" begin={`${lag}s`} />}
      <animateMotion
        dur={DUR}
        begin={lag ? `${lag}s` : "0s"}
        repeatCount="indefinite"
        path={PATH}
        keyPoints="0;1;0"
        keyTimes="0;0.5;1"
        calcMode="linear"
      />
    </circle>
  );
}

export default function Rally({ className = "" }) {
  const frozen = still();
  return (
    <svg viewBox="0 0 390 200" role="img" aria-label="A table tennis ball rallying back and forth over the net" className={`block ${className}`}>
      {/* the path the ball keeps tracing */}
      <path d={PATH} stroke="#17261F" strokeOpacity="0.28" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="0.1 7" fill="none" />
      {/* table: legs, top, white edge line, net */}
      <rect x="44" y="156" width="6" height="44" rx="2" fill="#17261F" />
      <rect x="340" y="156" width="6" height="44" rx="2" fill="#17261F" />
      <rect x="0" y="146" width="390" height="10" fill="#0F5C47" />
      <rect x="0" y="146" width="390" height="2" fill="#fff" fillOpacity="0.85" />
      <rect x="189" y="122" width="12" height="24" fill="#17261F" fillOpacity="0.14" />
      <rect x="189" y="122" width="12" height="2" fill="#17261F" />
      <rect x="187.5" y="122" width="2" height="24" rx="1" fill="#17261F" fillOpacity="0.8" />
      {frozen ? (
        <>
          {FROZEN.trail.map(([x, y, r, o]) => <circle key={x} cx={x} cy={y} r={r} fill="#FF8A1F" opacity={o} />)}
          <circle cx={FROZEN.ball[0]} cy={FROZEN.ball[1]} r="6" fill="#FF8A1F" />
        </>
      ) : (
        <>
          {GHOSTS.map((g) => <Moving key={g.lag} r={g.r} fill="#FF8A1F" opacity={g.o} lag={g.lag} />)}
          <Moving r={6} fill="#FF8A1F" />
        </>
      )}
    </svg>
  );
}
