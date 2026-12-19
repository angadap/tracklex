import { Check, Trophy } from "lucide-react";
import { stageState, entryName } from "../../lib/db.js";

// The category's journey as a dotted trail, like the logo: stage dots, then the trophy.
// Finished stages are white ticks, the stage in play carries the orange ball, later ones are hollow. Tap a dot to look at that stage.
export default function StageTrail({ db, stages, selectedId, onSelect, champion }) {
  const states = stages.map((st) => stageState(db, st));
  const nowIdx = states.findIndex((x) => x !== "finished"); // -1 when every stage is finished
  const line = (on) => `absolute left-1/2 right-[-50%] top-[13px] border-t-2 border-dotted ${on ? "border-primary/60" : "border-hair"}`;
  return (
    <ol className="mb-5 flex items-start" aria-label="Stages">
      {stages.map((st, i) => {
        const done = states[i] === "finished";
        const now = i === nowIdx;
        const sel = st.id === selectedId;
        const node = done ? "bg-primary text-void" : now ? "bg-[#FF8A1F] text-ink" : "bg-void text-muted ring-2 ring-hair";
        return (
          <li key={st.id} className="relative min-w-0 flex-1">
            <span aria-hidden="true" className={line(done)} />
            <button
              type="button"
              onClick={() => onSelect(st.id)}
              aria-current={sel ? "step" : undefined}
              aria-label={`${st.name}, ${done ? "finished" : now ? (states[i] === "empty" ? "ready to start" : "in play") : "not started"}`}
              className="relative z-10 flex w-full flex-col items-center gap-1.5"
            >
              <span className="relative grid h-7 w-7 place-items-center">
                {now && <span aria-hidden="true" className="absolute inset-0 rounded-full bg-[#FF8A1F]/45 motion-safe:animate-ping" />}
                <span className={`relative grid h-7 w-7 place-items-center rounded-full font-display text-sm font-extrabold italic ${node}`}>
                  {done ? <Check size={15} strokeWidth={3} aria-hidden="true" /> : i + 1}
                </span>
              </span>
              <span className={`max-w-full truncate px-1 text-[11px] font-bold ${sel ? "text-ink" : "text-muted"}`}>{st.name}</span>
              <span aria-hidden="true" className={`h-0.5 w-5 rounded-full ${sel ? "bg-primary" : "bg-transparent"}`} />
            </button>
          </li>
        );
      })}
      <li className="relative min-w-0 flex-1">
        <div className="relative z-10 flex w-full flex-col items-center gap-1.5">
          <span className={`grid h-7 w-7 place-items-center rounded-full ${champion ? "bg-primary text-void" : "bg-void text-muted ring-2 ring-hair"}`}>
            <Trophy size={14} aria-hidden="true" />
          </span>
          <span className={`max-w-full truncate px-1 text-[11px] font-bold ${champion ? "text-ink" : "text-muted"}`}>{champion ? entryName(db, champion) : "Champion"}</span>
        </div>
      </li>
    </ol>
  );
}
