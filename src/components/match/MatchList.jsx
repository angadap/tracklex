import { useState } from "react";
import MatchRow from "../MatchRow.jsx";
import { groupName } from "../../lib/db.js";

function Pills({ items, value, onChange, label }) {
  return (
    <div role="tablist" aria-label={label} className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
      {items.map((it) => (
        <button key={it.key} type="button" role="tab" aria-selected={value === it.key} onClick={() => onChange(it.key)}
          className={`flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-bold ${value === it.key ? "bg-primary text-void" : "bg-surface text-soft"}`}>
          {it.label}
          {it.pending > 0 && <span aria-label={`${it.pending} to play`} className={`h-1.5 w-1.5 rounded-full ${value === it.key ? "bg-void" : "bg-primary"}`} />}
        </button>
      ))}
    </div>
  );
}

const pending = (m) => !m.bye && m.status !== "done";
const order = (a, b) => (a.groupNo ?? 0) - (b.groupNo ?? 0) || a.round - b.round || a.seq - b.seq;

// The matches of one stage, one slice at a time: a chip per group (group stages) or a chip per round (everything else).
// The first chip that still has matches to play is opened by default.
export default function MatchList({ db, stage, matches, onPick }) {
  const byGroup = stage.kind === "round_robin" && stage.groups > 1;
  const [picked, setPicked] = useState(null);

  const keyOf = (m) => (byGroup ? String(m.groupNo ?? 0) : `${m.round}|${m.roundLabel}`);
  const keys = [...new Map([...matches].sort((a, b) => (byGroup ? (a.groupNo ?? 0) - (b.groupNo ?? 0) : a.round - b.round || a.seq - b.seq)).map((m) => [keyOf(m), m])).entries()];
  const items = keys.map(([key, m]) => ({
    key,
    label: byGroup ? groupName(m.groupNo) : m.roundLabel,
    pending: matches.filter((x) => keyOf(x) === key && pending(x)).length,
  }));
  const firstOpen = items.find((i) => i.pending > 0) || items[items.length - 1];
  const value = items.some((i) => i.key === picked) ? picked : firstOpen?.key;
  const shown = matches.filter((m) => keyOf(m) === value).sort(order);
  // "Up next" is the first match still to play in the group or round on screen (organiser screen only, where a tap scores it).
  const nextId = onPick ? shown.find((m) => pending(m) && m.p1RegId && m.p2RegId)?.id : null;
  const showRoundTag = items.length <= 1 || stage.kind === "round_robin";

  return (
    <div>
      {items.length > 1 && <Pills items={items} value={value} onChange={setPicked} label={byGroup ? "Groups" : "Rounds"} />}
      <div className="space-y-2">
        {shown.map((m, i) => (
          <div key={m.id}>
            {showRoundTag && (i === 0 || shown[i - 1].round !== m.round) && <p className="mb-1 mt-1 px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-muted">{m.roundLabel}</p>}
            <MatchRow m={m} db={db} next={m.id === nextId} onClick={onPick ? () => onPick(m) : undefined}
              cta={onPick ? (m.bye ? undefined : m.status === "done" ? "Edit" : m.p1RegId && m.p2RegId ? "Score" : "Set players") : undefined} />
          </div>
        ))}
      </div>
    </div>
  );
}
