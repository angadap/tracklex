import { useState } from "react";
import { Shuffle, LayoutGrid, Users, Hand, Minus, Plus } from "lucide-react";
import { Btn, Sheet, ErrorText } from "../ui.jsx";
import { groupPlan, maxAdvance, qualifierCount, groupName } from "../../lib/db.js";

const TILES = [
  { key: "knockout", title: "Knockout", note: "Random draw. Lose and you are out.", Icon: Shuffle },
  { key: "groups", title: "Groups, then knockout", note: "Group A, B, C... the best of each group go through.", Icon: LayoutGrid, min: 4 },
  { key: "rr", title: "Round robin", note: "Everyone plays everyone. Most wins ranks first.", Icon: Users },
  { key: "hand", title: "Pick by hand", note: "A knockout where you drag players into matches.", Icon: Hand },
];

const SCORING = [
  { value: null, label: "Final score" },
  { value: 3, label: "Best of 3" },
  { value: 5, label: "Best of 5" },
];

function Seg({ options, value, onChange, label, disabled = () => false }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-1.5 rounded-xl bg-surface-2 p-1">
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={value === o.value} disabled={disabled(o)} onClick={() => onChange(o.value)}
          className={`h-10 flex-1 rounded-lg text-sm font-bold disabled:opacity-30 ${value === o.value ? "bg-primary text-void" : "text-soft"}`}>{o.label}</button>
      ))}
    </div>
  );
}

// "How should this category be played?" One tap on a format opens a short sheet (groups: players per group and how many go through).
// `onBuild(config)` makes the stages and the matches and answers { ok, error }.
export default function SetupPicker({ n, isTeam, onBuild, onMore }) {
  const [kind, setKind] = useState(null);
  const [bestOf, setBestOf] = useState(null);
  const [size, setSize] = useState(4);
  const [advance, setAdvance] = useState(2);
  const [thenKo, setThenKo] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const maxSize = Math.max(2, Math.ceil(n / 2));
  const plan = groupPlan(n, size);
  const cap = maxAdvance(plan.sizes);
  const adv = Math.min(advance, cap);

  const open = (k) => {
    const s = n >= 8 ? 4 : Math.max(2, Math.ceil(n / 2));
    setSize(s);
    setAdvance(Math.min(2, maxAdvance(groupPlan(n, s).sizes)));
    setThenKo(true);
    setError("");
    setKind(k);
  };
  const tile = TILES.find((t) => t.key === kind);

  async function go() {
    setBusy(true);
    setError("");
    const res = await onBuild({ kind, bestOf: isTeam ? null : bestOf, size, advance: kind === "groups" && thenKo ? adv : 0, thenKnockout: thenKo });
    setBusy(false);
    if (res?.ok) setKind(null);
    else setError(res?.error || "Something went wrong. Try again.");
  }

  return (
    <section className="mb-6">
      <div className="rounded-2xl border border-dashed border-hair p-4">
        <p className="font-display text-3xl font-extrabold italic uppercase leading-none">How should this category be played?</p>
        {n < 2 ? (
          <p className="mt-2 text-sm text-soft">At least 2 entries are needed. Entries appear here when players register{isTeam ? ", or add teams above" : ""}.</p>
        ) : (
          <>
            <p className="mt-2 text-sm text-soft">{n} {isTeam ? "teams" : "players"} entered. Pick one. Matches are made straight away.</p>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {TILES.filter((t) => !t.min || n >= t.min).map(({ key, title, note, Icon }) => (
                <button key={key} type="button" onClick={() => open(key)} className="card-press flex min-h-[132px] flex-col items-start rounded-2xl bg-surface p-4 text-left">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-surface-2"><Icon size={18} aria-hidden="true" /></span>
                  <span className="mt-3 text-[15px] font-bold leading-tight">{title}</span>
                  <span className="mt-1 text-[12.5px] leading-snug text-soft">{note}</span>
                </button>
              ))}
            </div>
            {onMore && <button type="button" onClick={onMore} className="mt-3 h-11 w-full rounded-xl text-sm font-bold text-soft underline underline-offset-4">More formats: Swiss, double elimination, third-place match</button>}
          </>
        )}
      </div>

      <Sheet open={!!kind} onClose={() => setKind(null)} title={tile?.title || ""}>
        {kind && (
          <div className="space-y-5">
            {kind === "groups" && (
              <>
                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-muted">Players in one group</p>
                  <div className="flex items-center justify-between rounded-xl bg-surface-2 p-1.5">
                    <button type="button" aria-label="Fewer players per group" disabled={size <= 2} onClick={() => setSize(size - 1)} className="grid h-11 w-11 place-items-center rounded-lg bg-surface disabled:opacity-30"><Minus size={18} aria-hidden="true" /></button>
                    <p className="font-display text-3xl font-extrabold italic" aria-live="polite">{size}<span className="ml-1.5 text-base not-italic text-soft">per group</span></p>
                    <button type="button" aria-label="More players per group" disabled={size >= maxSize} onClick={() => setSize(size + 1)} className="grid h-11 w-11 place-items-center rounded-lg bg-surface disabled:opacity-30"><Plus size={18} aria-hidden="true" /></button>
                  </div>
                </div>

                <label className="flex items-center gap-3 rounded-xl bg-surface-2 px-3.5 py-3 text-sm font-semibold">
                  <input type="checkbox" className="accent-black" checked={thenKo} onChange={(e) => setThenKo(e.target.checked)} />
                  Then a knockout for the players who go through
                </label>

                {thenKo && (
                  <div>
                    <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-muted">Who goes through from each group</p>
                    <Seg label="Players going through from each group" value={adv} onChange={setAdvance}
                      options={[1, 2, 3, 4].map((v) => ({ value: v, label: `Top ${v}` }))} disabled={(o) => o.value > cap} />
                  </div>
                )}

                <div>
                  <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-muted">Your groups</p>
                  <ul className="space-y-1.5">
                    {plan.sizes.map((z, i) => (
                      <li key={i} className="flex items-center gap-3 rounded-xl bg-surface-2 px-3.5 py-2.5">
                        <span className="w-[4.5rem] shrink-0 text-sm font-bold">{groupName(i + 1)}</span>
                        <span className="flex flex-1 flex-wrap gap-1" aria-hidden="true">
                          {Array.from({ length: z }).map((_, k) => <span key={k} className={`h-2.5 w-2.5 rounded-full ${thenKo && k < adv ? "bg-primary" : "bg-primary/25"}`} />)}
                        </span>
                        <span className="shrink-0 text-[13px] text-soft">{z} players</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-[13px] text-soft">
                    {thenKo
                      ? `Everyone plays everyone in their group. The top ${adv} of each group (the green dots) go through: ${qualifierCount(plan.sizes, adv)} players reach the knockout.`
                      : "Everyone plays everyone in their group. The group tables decide the ranking."}
                    {" "}Players are put in groups at random.
                  </p>
                </div>
              </>
            )}

            {kind === "knockout" && <p className="text-sm text-soft">Players are drawn at random. If the number is odd, someone gets a bye. Each round is made when the one before is played.</p>}
            {kind === "rr" && <p className="text-sm text-soft">One table. Everyone plays everyone once, and the player with most wins ranks first.</p>}
            {kind === "hand" && <p className="text-sm text-soft">Next you drag each player into a match yourself.</p>}

            {!isTeam && (
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-muted">How do you enter scores?</p>
                <Seg label="How scores are entered" value={bestOf} onChange={setBestOf} options={SCORING} />
                <p className="mt-2 text-[13px] text-soft">{bestOf ? `Best of ${bestOf}: you type the points of each game and the app checks them and picks the winner.` : "Final score: you type the games each player won, for example 2 and 1."}</p>
              </div>
            )}

            <ErrorText>{error}</ErrorText>
            <Btn className="w-full" disabled={busy} onClick={go}>{kind === "hand" ? "Choose players" : "Make matches"}</Btn>
          </div>
        )}
      </Sheet>
    </section>
  );
}
