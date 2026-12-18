import { Trophy } from "lucide-react";
import { StandingsTable } from "../CategoryResults.jsx";
import { entryName, stagesOf, stageMatches, stageState, knockoutPlacings } from "../../lib/db.js";

const PLACE = { 1: "Champion", 2: "Runner-up", 3: "Third place" };

// Rankings of a category: the table of every group / round-robin / Swiss stage, and the final places of a finished knockout.
// Returns nothing until there is something to rank.
export default function Rankings({ db, categoryId }) {
  const blocks = stagesOf(db, categoryId)
    .filter((st) => stageMatches(db, st.id).length > 0)
    .map((st) => {
      if (st.kind === "double_elim") return null;
      if (st.kind === "knockout") {
        const places = stageState(db, st) === "finished" ? knockoutPlacings(db, st.id) : [];
        return places.length ? { st, places } : null;
      }
      return { st };
    })
    .filter(Boolean);
  if (!blocks.length) return null;
  return (
    <section>
      <h2 className="mb-3 mt-7 text-xs font-bold uppercase tracking-[0.18em] text-muted">Rankings</h2>
      <div className="space-y-5">
        {blocks.map(({ st, places }) => (
          <div key={st.id}>
            {blocks.length > 1 && <p className="mb-2 text-sm font-bold">{st.name}</p>}
            {places ? (
              <ul className="space-y-1.5">
                {places.map((p, i) => (
                  <li key={i} className={`flex items-center gap-3 rounded-xl px-4 py-3 ${p.place === 1 ? "bg-[#33270f] text-[#fbbf24]" : "bg-surface"}`}>
                    {p.place === 1 ? <Trophy size={16} aria-hidden="true" /> : <span className="w-4 text-center font-display text-lg font-extrabold italic text-soft">{p.place}</span>}
                    <span className="min-w-0 flex-1 truncate text-sm font-bold">{entryName(db, p.regId)}</span>
                    <span className={`shrink-0 text-xs font-bold ${p.place === 1 ? "" : "text-muted"}`}>{p.joint ? "Joint third" : PLACE[p.place]}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <StandingsTable db={db} stage={st} />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
