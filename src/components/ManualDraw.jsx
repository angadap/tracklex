import { useEffect, useRef, useState } from "react";
import { Plus, Shuffle, X, Eraser } from "lucide-react";
import { Btn, ErrorText } from "./ui.jsx";

// Build round-1 pairs by hand. Drag a player onto a slot (works with finger or mouse), or tap a player and then tap a slot.
export default function ManualDraw({ entries, onSave, error }) {
  const [pairs, setPairs] = useState(() => Array.from({ length: Math.max(1, Math.ceil(entries.length / 2)) }, () => [null, null]));
  const [picked, setPicked] = useState(null);
  const [drag, setDrag] = useState(null); // { id, x, y, moving }
  const dragRef = useRef(null);
  const pairsRef = useRef(pairs);
  pairsRef.current = pairs;

  const used = new Set(pairs.flat().filter(Boolean));
  const pool = entries.filter((e) => !used.has(e.id));
  const nameOf = (id) => entries.find((e) => e.id === id)?.name || "";

  const place = (id, key) => {
    const next = pairsRef.current.map((p) => p.map((x) => (x === id ? null : x)));
    if (key !== "pool") {
      const [i, j] = key.split(":").map(Number);
      next[i][j] = id;
    }
    setPairs(next);
    setPicked(null);
  };

  const keyAt = (x, y) => document.elementFromPoint(x, y)?.closest("[data-slot]")?.getAttribute("data-slot") || null;

  useEffect(() => {
    if (!drag) return;
    const move = (e) => {
      const d = dragRef.current;
      if (!d) return;
      const moving = d.moving || Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 6;
      dragRef.current = { ...d, moving };
      setDrag({ id: d.id, x: e.clientX, y: e.clientY, moving });
    };
    const up = (e) => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d) return;
      if (d.moving) {
        const k = keyAt(e.clientX, e.clientY);
        if (k) place(d.id, k);
      } else setPicked((p) => (p === d.id ? null : d.id));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
  }, [!!drag]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = (id) => (e) => {
    e.preventDefault();
    dragRef.current = { id, sx: e.clientX, sy: e.clientY, moving: false };
    setDrag({ id, x: e.clientX, y: e.clientY, moving: false });
  };

  const Chip = ({ id }) => (
    <button type="button" onPointerDown={start(id)} style={{ touchAction: "none" }}
      className={`max-w-full cursor-grab select-none truncate rounded-full px-3 py-2 text-sm font-semibold ${picked === id ? "bg-primary text-void" : "bg-surface-2"} ${drag?.moving && drag.id === id ? "opacity-40" : ""}`}>
      {nameOf(id)}
    </button>
  );

  const Slot = ({ k, id }) => (
    <div data-slot={k} onClick={() => { if (picked && !id) place(picked, k); }}
      className={`flex h-12 min-w-0 flex-1 items-center justify-center rounded-xl border border-dashed px-2 ${id ? "border-transparent bg-surface-2" : picked ? "border-primary/70 bg-surface-2/50" : "border-hair"}`}>
      {id ? <Chip id={id} /> : <span className="text-[13px] text-muted">Drop player</span>}
    </div>
  );

  const shuffleRest = () => {
    const rest = [...pool].sort(() => Math.random() - 0.5).map((e) => e.id);
    const next = pairs.map((p) => [...p]);
    for (const row of next) for (let j = 0; j < 2; j++) if (!row[j] && rest.length) row[j] = rest.shift();
    while (rest.length) next.push([rest.shift(), rest.shift() || null]);
    setPairs(next);
  };
  const full = pairs.filter(([a, b]) => a || b);

  return (
    <div className="space-y-4">
      <p className="text-sm text-soft">Drag a player into a match. Or tap a player, then tap the empty spot. A match with only one player gives that player a bye.</p>

      <div data-slot="pool" className="min-h-14 rounded-xl bg-surface p-2">
        <p className="mb-1.5 px-1 text-[13px] font-bold text-soft">Players not placed ({pool.length})</p>
        <div className="flex flex-wrap gap-1.5">
          {pool.map((e) => <Chip key={e.id} id={e.id} />)}
          {pool.length === 0 && <span className="px-1 text-[13px] text-muted">Everyone is placed.</span>}
        </div>
      </div>

      <ul className="space-y-2">
        {pairs.map((p, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="w-6 text-center font-display text-lg font-extrabold italic text-soft">{i + 1}</span>
            <Slot k={`${i}:0`} id={p[0]} />
            <span className="text-xs font-bold text-muted">vs</span>
            <Slot k={`${i}:1`} id={p[1]} />
            <button type="button" aria-label={`Remove match ${i + 1}`} onClick={() => setPairs(pairs.filter((_, n) => n !== i))} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-2"><X size={15} aria-hidden="true" /></button>
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-2">
        <Btn type="button" variant="soft" className="h-11 flex-1 px-4 text-sm" onClick={() => setPairs([...pairs, [null, null]])}><Plus size={16} aria-hidden="true" /> Add match</Btn>
        <Btn type="button" variant="soft" className="h-11 flex-1 px-4 text-sm" onClick={shuffleRest} disabled={!pool.length}><Shuffle size={16} aria-hidden="true" /> Shuffle the rest</Btn>
        <Btn type="button" variant="ghost" className="h-11 px-4 text-sm" onClick={() => setPairs(pairs.map(() => [null, null]))}><Eraser size={16} aria-hidden="true" /> Reset</Btn>
      </div>
      <ErrorText>{error}</ErrorText>
      <Btn type="button" className="w-full" disabled={!full.length} onClick={() => onSave(full)}>Save {full.length} {full.length === 1 ? "match" : "matches"}</Btn>

      {drag?.moving && (
        <div style={{ position: "fixed", left: drag.x, top: drag.y, transform: "translate(-50%, -120%)", pointerEvents: "none", zIndex: 100 }}
          className="rounded-full bg-primary px-3 py-2 text-sm font-bold text-void shadow-lg">{nameOf(drag.id)}</div>
      )}
    </div>
  );
}
