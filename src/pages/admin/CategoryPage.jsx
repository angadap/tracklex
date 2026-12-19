import { useState } from "react";
import { useParams, Navigate } from "react-router-dom";
import { Plus, Pencil, Trash2, CalendarPlus, Eye, EyeOff, Lock, MoreHorizontal, Shuffle, ArrowUp, ArrowDown, LayoutGrid, Play } from "lucide-react";
import {
  useDb, can, categoryLabel, tournamentById, stagesOf, stageMatches, stageSummary, entryCount, STAGE_KINDS,
  BEST_OF_CHOICES, GAME_POINT_CHOICES, TIE_FORMATS, tieRubbers, rubbersOf, teamMembersOf, saveTeam, deleteTeam, saveRubber, scoreFromGames, publishStage, saveStage, deleteStage, moveStage, generateStage, clearStage, saveMatch, deleteMatch, setSchedule, saveScore, clearScore, entryName,
  stageState, isFreshCategory, groupPlan, champion,
} from "../../lib/db.js";
import { TopBar, Page, Btn, Chip, Empty, Sheet, Field, ErrorText, SectionTitle, inputCls } from "../../components/ui.jsx";
import ManualDraw from "../../components/ManualDraw.jsx";
import StageTrail from "../../components/match/StageTrail.jsx";
import SetupPicker from "../../components/match/SetupPicker.jsx";
import MatchList from "../../components/match/MatchList.jsx";
import Rankings from "../../components/match/Rankings.jsx";

// One row of the Options sheet.
function Opt({ Icon, label, note, onClick, danger, ...rest }) {
  return (
    <li>
      <button type="button" onClick={onClick} {...rest} className={`flex w-full items-center gap-3 rounded-xl px-4 py-3.5 text-left ${danger ? "bg-danger-bg text-danger" : "bg-surface-2"}`}>
        <Icon size={18} aria-hidden="true" className="shrink-0" />
        <span className="min-w-0">
          <span className="block text-sm font-bold">{label}</span>
          {note && <span className="block text-[13px] opacity-70">{note}</span>}
        </span>
      </button>
    </li>
  );
}

const toLocal = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocal = (v) => (v ? new Date(v).toISOString() : null);

const blankStage = { name: "", kind: "knockout", groups: 1, legs: 1, advance: 0, bestOf: null, gamePoints: 11, tieFormat: null, rounds: 3, thirdPlace: false };

export default function CategoryPage() {
  const { cid } = useParams();
  const db = useDb();
  const cat = db.categories.find((c) => c.id === cid);
  const [stageForm, setStageForm] = useState(null);
  const [matchForm, setMatchForm] = useState(null);
  const [teamForm, setTeamForm] = useState(null);
  const [handStage, setHandStage] = useState(null);
  const [handError, setHandError] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [selId, setSelId] = useState(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [forceSetup, setForceSetup] = useState(false);
  const [skipSetup, setSkipSetup] = useState(false);
  if (!cat) return <Navigate to="/admin/tournaments" replace />;

  const sport = cat.sport;
  const mayEdit = can(db, sport, "categories");
  const mayDraw = can(db, sport, "draws");
  const mayScore = can(db, sport, "scores");
  const mayEntries = can(db, sport, "entries");
  const isTeam = cat.format === "team";
  const t = tournamentById(db, cat.tournamentId);
  const stages = stagesOf(db, cat.id);
  const entries = db.entries.filter((e) => e.categoryId === cat.id);
  const n = entryCount(db, cat.id);

  const run = async (p) => {
    const res = await p;
    setNote(res.ok ? "" : res.error);
    return res;
  };

  async function saveStageForm(e) {
    e.preventDefault();
    const res = await saveStage({ ...stageForm, categoryId: cat.id });
    if (!res.ok) return setError(res.error);
    setStageForm(null);
    setError("");
  }
  async function removeStage() {
    const res = await deleteStage(stageForm.id);
    if (!res.ok) return setError(res.error);
    setStageForm(null);
  }
  async function clear(st) {
    const later = stages.filter((x) => x.seq > st.seq && stageMatches(db, x.id).length);
    const extra = later.length ? ` The matches of ${later.map((x) => `"${x.name}"`).join(", ")} will be cleared too.` : "";
    if (confirm(`Clear all matches and results in "${st.name}"?${extra}`)) await run(clearStage(st.id));
  }

  // ---- setup: the chosen format turns into stages and the matches are made straight away.
  // The setup is only offered while no stage has matches, so any stage already there (the empty default Knockout) is reused.
  async function build(cfg) {
    setNote("");
    const base = { categoryId: cat.id, groups: 1, legs: 1, advance: 0, bestOf: cfg.bestOf ?? null, gamePoints: 11, tieFormat: isTeam ? "bo3" : null, rounds: 3, thirdPlace: false };
    const wanted =
      cfg.kind === "rr" ? [{ name: "Round robin", kind: "round_robin" }]
      : cfg.kind === "groups" ? [{ name: "Group stage", kind: "round_robin", groups: groupPlan(n, cfg.size).groups, advance: cfg.advance }, ...(cfg.thenKnockout ? [{ name: "Knockout", kind: "knockout" }] : [])]
      : [{ name: "Knockout", kind: "knockout" }];
    const ids = [];
    for (let i = 0; i < wanted.length; i++) {
      const r = await saveStage({ ...base, ...wanted[i], id: stages[i]?.id });
      if (!r.ok) return r;
      ids.push(r.id);
    }
    for (const x of stages.slice(wanted.length)) {
      const r = await deleteStage(x.id);
      if (!r.ok) return r;
    }
    setSelId(ids[0]);
    setForceSetup(false);
    if (cfg.kind === "hand") { setHandStage({ id: ids[0] }); setHandError(""); return { ok: true }; }
    return generateStage(ids[0]);
  }
  async function saveHand(pairs) {
    setHandError("");
    for (const [a, b] of pairs) {
      const res = await saveMatch({ stageId: handStage.id, p1RegId: a || b, p2RegId: a && b ? b : "", label: "", round: 1, scheduledAt: null });
      if (!res.ok) return setHandError(res.error);
    }
    setHandStage(null);
  }

  // ---- match sheet
  const openMatch = (m) => {
    const bo = stages.find((x) => x.id === m.stageId)?.bestOf;
    const rows = Array.from({ length: bo || 0 }, (_, i) => (m.games?.[i] ? [String(m.games[i][0]), String(m.games[i][1])] : ["", ""]));
    const winner = m.status === "done" ? (m.winnerRegId === m.p1RegId ? 1 : 2) : 0;
    const tf = stages.find((x) => x.id === m.stageId)?.tieFormat;
    const old = rubbersOf(db, m.id);
    const rub = tieRubbers(tf).map((kind, i) => { const r = old.find((x) => x.seq === i + 1); return { kind, p1: r?.p1Name || "", p2: r?.p2Name || "", s1: r ? String(r.score1) : "", s2: r ? String(r.score2) : "" }; });
    setMatchForm({ ...m, rub, when: toLocal(m.scheduledAt), s1: m.score1 ?? "", s2: m.score2 ?? "", label: m.roundLabel, rows, result: m.status === "done" ? m.resultType || "played" : "played", winner });
    setError("");
  };
  const newMatch = (st) => {
    const last = Math.max(0, ...stageMatches(db, st.id).map((m) => m.round));
    setMatchForm({ id: null, stageId: st.id, p1RegId: "", p2RegId: "", label: "", round: last || 1, when: "", s1: "", s2: "", note: "", status: "scheduled", rows: [], rub: [], result: "played", winner: 0 });
    setError("");
  };
  const mf = (k) => (e) => setMatchForm({ ...matchForm, [k]: e.target.value });

  async function saveSlot(e) {
    e.preventDefault();
    const res = await saveMatch({ id: matchForm.id, stageId: matchForm.stageId, p1RegId: matchForm.p1RegId, p2RegId: matchForm.p2RegId, label: matchForm.label, round: matchForm.round, scheduledAt: fromLocal(matchForm.when) });
    if (!res.ok) return setError(res.error);
    setMatchForm(null);
  }
  async function saveTime(e) {
    e.preventDefault();
    const res = await setSchedule(matchForm.id, fromLocal(matchForm.when));
    if (!res.ok) return setError(res.error);
    setMatchForm(null);
  }
  const num = (v) => (String(v).trim() === "" ? null : Number(v));
  const filledGames = () => (matchForm.rows || []).filter(([a, b]) => String(a).trim() !== "" || String(b).trim() !== "").map(([a, b]) => [num(a), num(b)]);
  async function saveResult(e) {
    e.preventDefault();
    if (stageOfMatch?.tieFormat && matchForm.result !== "walkover") {
      let any = false;
      for (let i = 0; i < matchForm.rub.length; i++) {
        const r = matchForm.rub[i];
        if (String(r.s1).trim() === "" && String(r.s2).trim() === "") continue;
        any = true;
        const res = await saveRubber(matchForm.id, { seq: i + 1, p1: r.p1, p2: r.p2, score1: r.s1, score2: r.s2 });
        if (!res.ok) return setError(`Rubber ${i + 1}: ${res.error}`);
      }
      if (!any) return setError("Enter the result of at least one rubber.");
      setMatchForm(null);
      return;
    }
    const res = await saveScore(matchForm.id, {
      score1: matchForm.s1, score2: matchForm.s2, note: matchForm.note,
      result: matchForm.result, winner: matchForm.winner || null, games: stageOfMatch?.bestOf ? filledGames() : null,
    });
    if (!res.ok) return setError(res.error);
    setMatchForm(null);
  }
  const openTeam = (tm) => { setTeamForm(tm ? { id: tm.id, name: tm.name, society: tm.society || "", members: teamMembersOf(db, tm.id).join("\n") } : { id: null, name: "", society: "", members: "" }); setError(""); };
  async function saveTeamForm(e) {
    e.preventDefault();
    const res = await saveTeam({ ...teamForm, categoryId: cat.id });
    if (!res.ok) return setError(res.error);
    setTeamForm(null);
  }
  async function removeTeam() {
    if (!confirm(`Remove team "${teamForm.name}"?`)) return;
    const res = await deleteTeam(teamForm.id);
    if (!res.ok) return setError(res.error);
    setTeamForm(null);
  }
  const setRub = (i, k, v) => { setError(""); setMatchForm({ ...matchForm, rub: matchForm.rub.map((r, n) => (n === i ? { ...r, [k]: v } : r)) }); };
  async function clearResult() {
    const res = await clearScore(matchForm.id);
    if (!res.ok) return setError(res.error);
    setMatchForm(null);
  }
  async function removeSlot() {
    if (!confirm("Delete this match slot?")) return;
    const res = await deleteMatch(matchForm.id);
    if (!res.ok) return setError(res.error);
    setMatchForm(null);
  }

  const playerOptions = (
    <>
      <option value="">To be decided</option>
      {entries.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
    </>
  );
  const editing = matchForm?.id ? db.matches.find((m) => m.id === matchForm.id) : null;
  const bothSet = editing?.p1RegId && editing?.p2RegId;
  const stageOfMatch = editing ? stages.find((x) => x.id === editing.stageId) : null;
  const bo = stageOfMatch?.bestOf || null;
  const setRow = (i, k, v) => { setError(""); setMatchForm({ ...matchForm, rows: matchForm.rows.map((r, n) => (n === i ? (k === 0 ? [v, r[1]] : [r[0], v]) : r)) }); };
  // live check while typing: who is winning and whether every game is legal
  const live = bo && matchForm?.result === "played" && filledGames_safe();
  function filledGames_safe() {
    const g = (matchForm.rows || []).filter(([a, b]) => String(a).trim() !== "" || String(b).trim() !== "").map(([a, b]) => [num(a), num(b)]);
    if (!g.length) return null;
    return scoreFromGames(g, { bestOf: bo, gamePoints: stageOfMatch.gamePoints || 11 });
  }

  // ---- what the screen shows
  const states = Object.fromEntries(stages.map((x) => [x.id, stageState(db, x)]));
  const noMatches = stages.every((x) => states[x.id] === "empty");
  const showSetup = mayEdit && mayDraw && noMatches && (!skipSetup || stages.length === 0) && (isFreshCategory(db, cat.id) || forceSetup);
  const active = stages.find((x) => x.id === selId) || stages.find((x) => states[x.id] !== "finished") || stages[stages.length - 1] || null;
  const ai = active ? stages.indexOf(active) : -1;
  const ams = active ? stageMatches(db, active.id) : [];
  const aState = active ? states[active.id] : null;
  const real = ams.filter((m) => !m.bye);
  const playedN = real.filter((m) => m.status === "done").length;
  const prev = ai > 0 ? stages[ai - 1] : null;
  const next = ai >= 0 ? stages[ai + 1] : null;
  const goHand = () => { setHandStage({ id: active.id }); setHandError(""); };
  const groupHint = (g) => {
    g = Number(g);
    if (!Number.isInteger(g) || g < 1 || n < 2 * g) return "Players are split evenly.";
    return `${n} ${isTeam ? "teams" : "players"}: ${Array.from({ length: g }, (_, i) => Math.floor(n / g) + (i < n % g ? 1 : 0)).join(", ")} per group.`;
  };

  // the one thing to do next in this stage
  let step = null;
  if (active && mayDraw) {
    if (aState === "empty") {
      if (prev && states[prev.id] !== "finished") step = { title: `Waiting for ${prev.name}`, sub: "Finish every match there first." };
      else if (active.kind === "custom") step = { title: "Add the matches", sub: "This stage is made by hand, one match at a time.", primary: { label: "Add match slot", Icon: CalendarPlus, run: () => newMatch(active) } };
      else step = { title: "Ready to make the matches", sub: `${n} ${isTeam ? "teams" : "players"} · ${stageSummary(active)}`, primary: { label: "Make matches", Icon: Shuffle, run: () => run(generateStage(active.id)) }, hand: n >= 2 && active.kind !== "round_robin" };
    } else if (aState === "playing" && !active.published) {
      step = { title: "Show the draw to players", sub: "Players cannot see these matches yet. Once published, the draw is locked.", primary: { label: "Publish to players", Icon: Eye, run: () => run(publishStage(active.id, true)) } };
    } else if (aState === "between") {
      step = { title: "This round is finished", sub: "Everyone has played. Make the next round.", primary: { label: "Make next round", Icon: Shuffle, run: () => run(generateStage(active.id)) } };
    } else if (aState === "finished" && next) {
      step = states[next.id] === "empty"
        ? { title: `${next.name} is next`, sub: active.advance ? `The top ${active.advance} of each group go through.` : "", primary: { label: `Start ${next.name}`, Icon: Play, run: async () => { const r = await run(generateStage(next.id)); if (r.ok) setSelId(next.id); } } }
        : { title: `${next.name} is under way`, primary: { label: `Go to ${next.name}`, Icon: Play, run: () => setSelId(next.id) } };
    }
  }
  const closeThen = (f) => () => { setOptionsOpen(false); f(); };

  return (
    <>
      <TopBar title={categoryLabel(cat)} back={`/admin/tournaments/${cat.tournamentId}`} backLabel={t?.name || "Tournament"} sub={`Ages ${cat.minAge}–${cat.maxAge} · ${n} ${n === 1 ? "entry" : "entries"}`} />
      <Page>
        {isTeam && (
          <section className="mb-6">
            <SectionTitle>Teams</SectionTitle>
            <p className="-mt-2 mb-3 text-sm text-soft">Add each team with its society and members. A team is one entry in the draw; its members play the rubbers.</p>
            {db.teams.filter((x) => x.categoryId === cat.id).length === 0 && <Empty title="No teams yet">Add the first team to start this category.</Empty>}
            <ul className="space-y-1.5">
              {db.teams.filter((x) => x.categoryId === cat.id).map((tm) => (
                <li key={tm.id} className="rounded-xl bg-surface px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{tm.name}</p>
                      <p className="truncate text-[13px] text-soft">{tm.society ? `${tm.society} · ` : ""}{teamMembersOf(db, tm.id).length} members{teamMembersOf(db, tm.id).length ? `: ${teamMembersOf(db, tm.id).join(", ")}` : ""}</p>
                    </div>
                    {mayEntries && <button aria-label={`Edit ${tm.name}`} onClick={() => openTeam(tm)} className="grid h-9 w-9 place-items-center rounded-full bg-surface-2"><Pencil size={15} aria-hidden="true" /></button>}
                  </div>
                </li>
              ))}
            </ul>
            {mayEntries && !db.matches.some((m) => m.categoryId === cat.id) && <Btn variant="soft" className="mt-3 w-full" onClick={() => openTeam(null)}><Plus size={18} aria-hidden="true" /> Add team</Btn>}
          </section>
        )}
        {note && <div className="mb-3"><ErrorText>{note}</ErrorText></div>}

        {showSetup && <SetupPicker n={n} isTeam={isTeam} onBuild={build} onMore={() => { setSkipSetup(true); setForceSetup(false); setStageForm(stages[0] ? { ...stages[0] } : { ...blankStage, name: "Knockout" }); setError(""); }} />}

        {!showSetup && !active && (
          <Empty title="Nothing set up yet" action={mayEdit ? <Btn variant="soft" onClick={() => { setStageForm({ ...blankStage, name: "Knockout" }); setError(""); }}><Plus size={18} aria-hidden="true" /> Add stage</Btn> : undefined}>
            {mayEdit ? "Add a stage to say how this category is played." : "The organiser has not set up the matches yet."}
          </Empty>
        )}

        {!showSetup && active && (
          <>
            <StageTrail db={db} stages={stages} selectedId={active.id} onSelect={setSelId} champion={champion(db, cat.id)} />

            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-3xl font-extrabold italic uppercase leading-none">{active.name}</h2>
                <p className="mt-1.5 text-[13px] text-soft">{stageSummary(active)}</p>
              </div>
              {(mayEdit || mayDraw) && (
                <button type="button" onClick={() => setOptionsOpen(true)} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-surface-2 px-4 text-sm font-bold">
                  <MoreHorizontal size={16} aria-hidden="true" /> Options
                </button>
              )}
            </div>

            <div className="mt-3">
              {real.length > 0 && (
                <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Matches played" aria-valuemin={0} aria-valuemax={real.length} aria-valuenow={playedN}>
                  <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((playedN / real.length) * 100)}%` }} />
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                <Chip tone={ams.length && playedN === real.length ? "good" : "neutral"}>{ams.length ? `${playedN} of ${real.length} played` : "No matches yet"}</Chip>
                {ams.length > 0 && (active.published ? <Chip tone="good"><Lock size={11} className="mr-1 inline" aria-hidden="true" />Published</Chip> : <Chip tone="warn">Draft, hidden from players</Chip>)}
              </div>
            </div>

            {step && (
              <div className="mt-5 rounded-2xl bg-surface p-4">
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted">Next step</p>
                <p className="mt-1 text-lg font-bold leading-snug">{step.title}</p>
                {step.sub && <p className="mt-1 text-sm text-soft">{step.sub}</p>}
                {step.primary && <Btn className="mt-3 w-full" onClick={step.primary.run}><step.primary.Icon size={16} aria-hidden="true" /> {step.primary.label}</Btn>}
                {step.hand && <Btn variant="soft" className="mt-2 w-full" onClick={goHand}><Pencil size={16} aria-hidden="true" /> Pick players by hand</Btn>}
              </div>
            )}

            {ams.length > 0 && (
              <section>
                <SectionTitle>Matches</SectionTitle>
                {mayScore && aState === "playing" && <p className="-mt-1 mb-3 text-[13px] text-soft">Tap a match to enter its score.</p>}
                <MatchList key={active.id} db={db} stage={active} matches={ams} onPick={mayDraw || mayScore ? openMatch : undefined} />
              </section>
            )}

            <Rankings db={db} categoryId={cat.id} />
          </>
        )}
      </Page>

      {/* ---- stage options: everything that is not the next step ---- */}
      <Sheet open={optionsOpen && !!active} onClose={() => setOptionsOpen(false)} title="Options">
        {active && (
          <ul className="space-y-2">
            {mayEdit && <Opt Icon={Pencil} label="Edit stage" note="Name, format, scoring, who advances" onClick={closeThen(() => { setStageForm({ ...active }); setError(""); })} />}
            {mayDraw && <Opt Icon={CalendarPlus} label="Add match slot" note="One extra match, any players, any time" onClick={closeThen(() => newMatch(active))} />}
            {mayDraw && aState === "empty" && n >= 2 && active.kind !== "round_robin" && <Opt Icon={Pencil} label="Pick players by hand" note="Drag players into matches yourself" onClick={closeThen(goHand)} />}
            {mayDraw && ams.length > 0 && active.published && <Opt Icon={EyeOff} label="Unpublish" note="Hide these matches from players and unlock the draw" onClick={closeThen(() => run(publishStage(active.id, false)))} />}
            {mayEdit && ai > 0 && <Opt Icon={ArrowUp} label="Move earlier" onClick={closeThen(() => run(moveStage(active.id, -1)))} />}
            {mayEdit && ai < stages.length - 1 && <Opt Icon={ArrowDown} label="Move later" onClick={closeThen(() => run(moveStage(active.id, 1)))} />}
            {mayEdit && <Opt Icon={Plus} label="Add another stage" note="For example a knockout after the groups" onClick={closeThen(() => { setStageForm({ ...blankStage, name: stages.length ? `Stage ${stages.length + 1}` : "Knockout" }); setError(""); })} />}
            {mayEdit && mayDraw && noMatches && <Opt Icon={LayoutGrid} label="Choose how it is played" note="Go back to the format choices" onClick={closeThen(() => { setSkipSetup(false); setForceSetup(true); })} />}
            {mayDraw && ams.length > 0 && !active.published && <Opt danger Icon={Trash2} label="Clear all matches" aria-label={`Clear matches of ${active.name}`} onClick={closeThen(() => clear(active))} />}
          </ul>
        )}
      </Sheet>

      <Sheet open={!!handStage} onClose={() => setHandStage(null)} title="Pick players by hand">
        {handStage && <ManualDraw entries={entries} onSave={saveHand} error={handError} />}
      </Sheet>

      {/* ---- team sheet ---- */}
      <Sheet open={!!teamForm} onClose={() => setTeamForm(null)} title={teamForm?.id ? "Edit team" : "Add team"}>
        {teamForm && (
          <form onSubmit={saveTeamForm} className="space-y-4">
            <Field label="Team name"><input className={inputCls} value={teamForm.name} onChange={(e) => setTeamForm({ ...teamForm, name: e.target.value })} placeholder="For example, Kumar Park A" required /></Field>
            <Field label="Society" hint="Teams of the same society are kept apart in round 1 where possible."><input className={inputCls} value={teamForm.society} onChange={(e) => setTeamForm({ ...teamForm, society: e.target.value })} /></Field>
            <Field label="Members" hint="One name per line."><textarea className={`${inputCls} !h-32 py-3`} value={teamForm.members} onChange={(e) => setTeamForm({ ...teamForm, members: e.target.value })} /></Field>
            <ErrorText>{error}</ErrorText>
            <Btn type="submit" className="w-full">Save team</Btn>
            {teamForm.id && <Btn variant="danger" className="w-full" onClick={removeTeam}>Remove team</Btn>}
          </form>
        )}
      </Sheet>

      {/* ---- stage sheet ---- */}
      <Sheet open={!!stageForm} onClose={() => setStageForm(null)} title={stageForm?.id ? "Edit stage" : "Add stage"}>
        {stageForm && (
          <form onSubmit={saveStageForm} className="space-y-4">
            <Field label="Name"><input className={inputCls} value={stageForm.name} onChange={(e) => setStageForm({ ...stageForm, name: e.target.value })} placeholder="For example, Group stage" required /></Field>
            <fieldset>
              <legend className="mb-2 text-sm font-bold">How is it played?</legend>
              <ul className="space-y-1.5">
                {STAGE_KINDS.map((k) => (
                  <li key={k.key}>
                    <label className={`flex items-start gap-3 rounded-xl px-3.5 py-3 ${stageForm.kind === k.key ? "bg-primary text-void" : "bg-surface-2"}`}>
                      <input type="radio" name="kind" className="mt-1 accent-black" checked={stageForm.kind === k.key} onChange={() => setStageForm({ ...stageForm, kind: k.key })} />
                      <span>
                        <span className="block text-sm font-bold">{k.label}</span>
                        <span className={`block text-[13px] ${stageForm.kind === k.key ? "text-void/70" : "text-soft"}`}>{k.note}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
            {stageForm.kind === "round_robin" && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Groups" hint={groupHint(stageForm.groups)}><input className={inputCls} inputMode="numeric" value={stageForm.groups} onChange={(e) => setStageForm({ ...stageForm, groups: e.target.value })} /></Field>
                <Field label="Each pair plays">
                  <select className={inputCls} value={stageForm.legs} onChange={(e) => setStageForm({ ...stageForm, legs: Number(e.target.value) })}>
                    <option value={1}>Once</option><option value={2}>Twice</option>
                  </select>
                </Field>
              </div>
            )}
            {stageForm.kind === "swiss" && (
              <Field label="Number of rounds" hint="Players are paired afresh each round. 3 to 5 rounds suit most groups."><input className={inputCls} inputMode="numeric" value={stageForm.rounds ?? 3} onChange={(e) => setStageForm({ ...stageForm, rounds: e.target.value })} /></Field>
            )}
            {stageForm.kind === "knockout" && (
              <label className="flex items-center gap-3 rounded-xl bg-surface-2 px-3.5 py-3 text-sm font-semibold">
                <input type="checkbox" className="accent-black" checked={!!stageForm.thirdPlace} onChange={(e) => setStageForm({ ...stageForm, thirdPlace: e.target.checked })} />
                Add a third-place match between the semi-final losers
              </label>
            )}
            {stageForm.kind !== "knockout" && stageForm.kind !== "double_elim" && (
              <Field label={stageForm.kind === "round_robin" ? "Advance from each group" : "Advance to the next stage"} hint="0 means nobody moves on (this is the last stage).">
                <input className={inputCls} inputMode="numeric" value={stageForm.advance} onChange={(e) => setStageForm({ ...stageForm, advance: e.target.value })} />
              </Field>
            )}
            {isTeam && (
              <Field label="Team match" hint="Each match between two teams is played as rubbers.">
                <select className={inputCls} value={stageForm.tieFormat || "bo3"} onChange={(e) => setStageForm({ ...stageForm, tieFormat: e.target.value })}>
                  {TIE_FORMATS.map((f) => <option key={f.key} value={f.key}>{f.label} ({f.note})</option>)}
                </select>
              </Field>
            )}
            <Field label={isTeam ? "How is each rubber scored?" : "How are scores entered?"} hint="Game by game lets the app check the points and pick the winner.">
              <select className={inputCls} value={stageForm.bestOf || ""} onChange={(e) => setStageForm({ ...stageForm, bestOf: e.target.value ? Number(e.target.value) : null })}>
                <option value="">{isTeam ? "Games won only (rubber score)" : "Final games won only"}</option>
                {BEST_OF_CHOICES.map((n) => <option key={n} value={n}>Best of {n}, each game's points</option>)}
              </select>
            </Field>
            {stageForm.bestOf && (
              <Field label="Points per game" hint="Won by 2 clear points.">
                <select className={inputCls} value={stageForm.gamePoints || 11} onChange={(e) => setStageForm({ ...stageForm, gamePoints: Number(e.target.value) })}>
                  {GAME_POINT_CHOICES.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </Field>
            )}
            {stageForm.id && <p className="text-[13px] text-soft">The format of a stage cannot change once it has matches. Clear them first.</p>}
            <ErrorText>{error}</ErrorText>
            <Btn type="submit" className="w-full">Save stage</Btn>
            {stageForm.id && <Btn variant="danger" className="w-full" onClick={removeStage}>Delete stage</Btn>}
          </form>
        )}
      </Sheet>

      {/* ---- match slot sheet ---- */}
      <Sheet open={!!matchForm} onClose={() => setMatchForm(null)} title={matchForm?.id ? "Match" : "Add match slot"}>
        {matchForm && (
          <div className="space-y-6">
            {mayDraw && !editing?.bye && (
              <form onSubmit={saveSlot} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Player 1"><select className={inputCls} value={matchForm.p1RegId || ""} onChange={mf("p1RegId")}>{playerOptions}</select></Field>
                  <Field label="Player 2"><select className={inputCls} value={matchForm.p2RegId || ""} onChange={mf("p2RegId")}>{playerOptions}</select></Field>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Round name" hint="Shown to players."><input className={inputCls} value={matchForm.label} onChange={mf("label")} placeholder="Semi-final" /></Field>
                  <Field label="Round number" hint="Groups matches together."><input className={inputCls} inputMode="numeric" value={matchForm.round} onChange={mf("round")} /></Field>
                </div>
                <Field label="Date and time"><input className={inputCls} type="datetime-local" value={matchForm.when} onChange={mf("when")} /></Field>
                <ErrorText>{error}</ErrorText>
                <Btn type="submit" className="w-full">{matchForm.id ? "Save match" : "Add match slot"}</Btn>
              </form>
            )}
            {!mayDraw && mayScore && editing && !editing.bye && (
              <form onSubmit={saveTime} className="space-y-4">
                <Field label="Date and time"><input className={inputCls} type="datetime-local" value={matchForm.when} onChange={mf("when")} /></Field>
                <Btn type="submit" variant="soft" className="w-full">Save time</Btn>
              </form>
            )}
            {editing?.bye && <p className="rounded-xl bg-surface-2 px-4 py-3 text-sm">{entryName(db, editing.p1RegId)} advances without playing.</p>}

            {mayScore && editing && !editing.bye && (
              <form onSubmit={saveResult} className="space-y-4">
                <p className="text-sm font-bold">Result</p>
                {!bothSet ? (
                  <p className="text-sm text-soft">Set both players before entering a result.</p>
                ) : (
                  <>
                    <div role="radiogroup" aria-label="Result type" className="grid grid-cols-3 gap-1.5 rounded-xl bg-surface-2 p-1">
                      {[["played", "Played"], ["walkover", "Walkover"], ["retired", "Retired"]].filter(([k]) => !(stageOfMatch?.tieFormat && k === "retired")).map(([k, label]) => (
                        <button key={k} type="button" role="radio" aria-checked={matchForm.result === k} onClick={() => setMatchForm({ ...matchForm, result: k, winner: k === "played" ? 0 : matchForm.winner })}
                          className={`h-10 rounded-lg text-sm font-bold ${matchForm.result === k ? "bg-primary text-void" : "text-soft"}`}>{label}</button>
                      ))}
                    </div>
                    {matchForm.result === "played" && stageOfMatch?.tieFormat && (
                      <>
                        <p className="text-[13px] text-soft">Enter each rubber as games won. The match ends when a team has won {Math.ceil(matchForm.rub.length / 2)} rubbers; leave the rest empty.</p>
                        <datalist id="members1">{teamMembersOf(db, db.registrations.find((g) => g.id === editing.p1RegId)?.teamId).map((x) => <option key={x} value={x} />)}</datalist>
                        <datalist id="members2">{teamMembersOf(db, db.registrations.find((g) => g.id === editing.p2RegId)?.teamId).map((x) => <option key={x} value={x} />)}</datalist>
                        <div className="space-y-3">
                          {matchForm.rub.map((r, i) => (
                            <div key={i} className="rounded-xl bg-surface-2 p-3">
                              <p className="mb-2 text-xs font-bold text-soft">Rubber {i + 1} · {r.kind}</p>
                              <div className="grid grid-cols-[1fr_4rem] gap-2">
                                <input aria-label={`Rubber ${i + 1}, ${entryName(db, editing.p1RegId)} player`} list="members1" className={inputCls} placeholder={`${entryName(db, editing.p1RegId)} player`} value={r.p1} onChange={(e) => setRub(i, "p1", e.target.value)} />
                                <input aria-label={`Rubber ${i + 1}, ${entryName(db, editing.p1RegId)} games`} className={`${inputCls} text-center`} inputMode="numeric" placeholder="0" value={r.s1} onChange={(e) => setRub(i, "s1", e.target.value)} />
                                <input aria-label={`Rubber ${i + 1}, ${entryName(db, editing.p2RegId)} player`} list="members2" className={inputCls} placeholder={`${entryName(db, editing.p2RegId)} player`} value={r.p2} onChange={(e) => setRub(i, "p2", e.target.value)} />
                                <input aria-label={`Rubber ${i + 1}, ${entryName(db, editing.p2RegId)} games`} className={`${inputCls} text-center`} inputMode="numeric" placeholder="0" value={r.s2} onChange={(e) => setRub(i, "s2", e.target.value)} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                    {matchForm.result === "played" && bo && !stageOfMatch?.tieFormat && (
                      <>
                        <p className="text-[13px] text-soft">Best of {bo}. Games go to {stageOfMatch.gamePoints || 11}, won by 2 clear points. Leave unused games empty.</p>
                        <div className="grid grid-cols-[auto_1fr_1fr] items-end gap-x-3 gap-y-2">
                          <span />
                          <span className="truncate text-xs font-bold text-soft">{entryName(db, editing.p1RegId)}</span>
                          <span className="truncate text-xs font-bold text-soft">{entryName(db, editing.p2RegId)}</span>
                          {matchForm.rows.map((r, i) => (
                            <div key={i} className="contents">
                              <span className="pb-3 text-sm font-bold text-soft">G{i + 1}</span>
                              <input aria-label={`Game ${i + 1}, ${entryName(db, editing.p1RegId)}`} className={inputCls} inputMode="numeric" value={r[0]} onChange={(e) => setRow(i, 0, e.target.value)} />
                              <input aria-label={`Game ${i + 1}, ${entryName(db, editing.p2RegId)}`} className={inputCls} inputMode="numeric" value={r[1]} onChange={(e) => setRow(i, 1, e.target.value)} />
                            </div>
                          ))}
                        </div>
                        {live && (
                          <p className={`rounded-xl px-4 py-2.5 text-sm font-bold ${live.ok ? "bg-surface-2" : "bg-surface-2 text-soft"}`} aria-live="polite">
                            {live.ok ? `${entryName(db, live.winner === 1 ? editing.p1RegId : editing.p2RegId)} wins ${Math.max(live.s1, live.s2)}–${Math.min(live.s1, live.s2)}` : live.error}
                          </p>
                        )}
                      </>
                    )}
                    {matchForm.result === "played" && !bo && !stageOfMatch?.tieFormat && (
                      <div className="grid grid-cols-2 gap-3">
                        <Field label={`${entryName(db, editing.p1RegId)} · games won`}><input className={inputCls} inputMode="numeric" value={matchForm.s1} onChange={mf("s1")} required /></Field>
                        <Field label={`${entryName(db, editing.p2RegId)} · games won`}><input className={inputCls} inputMode="numeric" value={matchForm.s2} onChange={mf("s2")} required /></Field>
                      </div>
                    )}
                    {matchForm.result === "retired" && (
                      <>
                        {bo ? (
                          <>
                            <p className="text-[13px] text-soft">Enter the games played so far. The last one may be unfinished.</p>
                            <div className="grid grid-cols-[auto_1fr_1fr] items-end gap-x-3 gap-y-2">
                              {matchForm.rows.map((r, i) => (
                                <div key={i} className="contents">
                                  <span className="pb-3 text-sm font-bold text-soft">G{i + 1}</span>
                                  <input aria-label={`Game ${i + 1}, ${entryName(db, editing.p1RegId)}`} className={inputCls} inputMode="numeric" value={r[0]} onChange={(e) => setRow(i, 0, e.target.value)} />
                                  <input aria-label={`Game ${i + 1}, ${entryName(db, editing.p2RegId)}`} className={inputCls} inputMode="numeric" value={r[1]} onChange={(e) => setRow(i, 1, e.target.value)} />
                                </div>
                              ))}
                            </div>
                          </>
                        ) : (
                          <div className="grid grid-cols-2 gap-3">
                            <Field label={`${entryName(db, editing.p1RegId)} · games won`}><input className={inputCls} inputMode="numeric" value={matchForm.s1} onChange={mf("s1")} required /></Field>
                            <Field label={`${entryName(db, editing.p2RegId)} · games won`}><input className={inputCls} inputMode="numeric" value={matchForm.s2} onChange={mf("s2")} required /></Field>
                          </div>
                        )}
                      </>
                    )}
                    {matchForm.result !== "played" && (
                      <fieldset>
                        <legend className="mb-2 text-sm font-bold">{matchForm.result === "walkover" ? "Who gets the win? (the other did not play)" : "Who wins? (the other player retired)"}</legend>
                        <div className="grid grid-cols-2 gap-2">
                          {[[1, editing.p1RegId], [2, editing.p2RegId]].map(([w, id]) => (
                            <label key={w} className={`flex items-center gap-2 rounded-xl px-3.5 py-3 text-sm font-bold ${matchForm.winner === w ? "bg-primary text-void" : "bg-surface-2"}`}>
                              <input type="radio" name="winner" className="accent-black" checked={matchForm.winner === w} onChange={() => setMatchForm({ ...matchForm, winner: w })} />
                              <span className="truncate">{entryName(db, id)}</span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    )}
                    <Field label="Note"><input className={inputCls} value={matchForm.note} onChange={mf("note")} placeholder="Optional" /></Field>
                    {!mayDraw && <ErrorText>{error}</ErrorText>}
                    <Btn type="submit" className="w-full">Save result</Btn>
                    {editing.status === "done" && <Btn variant="soft" className="w-full" onClick={clearResult}>Clear result</Btn>}
                  </>
                )}
              </form>
            )}
            {mayDraw && editing && <Btn variant="danger" className="w-full" onClick={removeSlot}>Delete match slot</Btn>}
          </div>
        )}
      </Sheet>
    </>
  );
}
