import { useId } from "react";
import { Link } from "react-router-dom";

// The Tracklex mark is the ball's own trail: a dotted path with two bounces that ends in the ball.
export function Mark({ className = "" }) {
  const g = useId();
  return (
    <svg viewBox="0 0 60 44" aria-hidden="true" className={className} fill="none">
      <defs>
        <linearGradient id={g} x1="2" y1="0" x2="54" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0.4" />
          <stop offset="1" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
      </defs>
      <path
        d="M3 6 Q10 24 17 38 Q30 -12 43 38 Q47 26 54 14"
        stroke={`url(#${g})`}
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="0.1 6.2"
      />
      <circle cx="54" cy="13" r="6" fill="#FF8A1F" />
    </svg>
  );
}

// Always a link to "/": signed out that is the landing page, signed in it is the main home screen.
export default function Logo({ size = "lg", className = "" }) {
  const big = size === "lg";
  return (
    <Link to="/" className={`flex items-center gap-2.5 rounded-lg ${className}`}>
      <Mark className={big ? "h-14 w-[76px]" : "h-8 w-11"} />
      <span className={`font-display font-extrabold italic uppercase leading-[0.9] tracking-[0.01em] ${big ? "text-[52px]" : "text-[28px]"}`}>
        Tracklex<span className="sr-only"> - Tournaments Tracker</span>
      </span>
    </Link>
  );
}
