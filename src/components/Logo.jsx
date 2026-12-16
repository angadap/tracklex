import { TableTennisIcon } from "./SportIcons.jsx";

// The Tracklex mark: a gradient tile with the paddle, and the wordmark in the display face.
export default function Logo({ size = "lg", className = "" }) {
  const big = size === "lg";
  return (
    <div className={`flex items-center gap-4 ${className}`}>
      <span
        aria-hidden="true"
        className={`grid shrink-0 place-items-center ${big ? "h-[72px] w-[72px] rounded-[22px]" : "h-10 w-10 rounded-[13px]"}`}
        style={{ background: "linear-gradient(135deg, #2B2BFF, #00A6FF)" }}
      >
        <TableTennisIcon className={`text-white ${big ? "h-11 w-11" : "h-6 w-6"}`} />
      </span>
      <span className={`font-display font-extrabold italic uppercase leading-[0.9] ${big ? "text-[60px]" : "text-[32px]"}`}>Tracklex</span>
    </div>
  );
}
