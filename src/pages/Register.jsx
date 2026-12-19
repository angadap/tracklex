import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { Check } from "lucide-react";
import { useDb, me, isStaffAccount, myPlayers, tournamentsOf, activeTournament, categoriesIn, isEligible, entryStatus, categoryLabel, formatMoney, register, requestPartner, partnerCandidates, ageOn, dateText } from "../lib/db.js";
import { TopBar, Page, Btn, Card, Empty, Chip, ErrorText, inputCls } from "../components/ui.jsx";

// Doubles: the partner is chosen from registered players and must approve before the pair is entered.
function PartnerPicker({ categoryId, playerId, value, onChange }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let live = true;
    setRows(null);
    partnerCandidates(categoryId, playerId).then((r) => { if (!live) return; r.ok ? setRows(r.rows) : setErr(r.error); });
    return () => { live = false; };
  }, [categoryId, playerId]);
  if (err) return <p className="mt-2 text-sm text-danger">{err}</p>;
  if (!rows) return <p className="mt-2 text-sm text-soft">Loading partners…</p>;
  if (!rows.length) return <p className="mt-2 rounded-xl bg-warn-bg px-3 py-2 text-sm text-warn">No registered player fits this category yet. Ask your partner to register on Tracklex first, or ask the organiser to enter the pair.</p>;
  return (
    <div className="mt-2">
      <select className={inputCls} aria-label="Doubles partner" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose your partner</option>
        {rows.map((r) => <option key={r.id} value={r.id}>{r.name}{r.society ? ` · ${r.society}` : ""}</option>)}
      </select>
      <p className="mt-1.5 text-xs text-muted">Your partner gets a request and must approve it. The pair is entered once they do.</p>
    </div>
  );
}

export default function Register() {
  const db = useDb();
  const loc = useLocation();
  const account = me(db);
  const players = myPlayers(db);
  const [params, setParams] = useSearchParams();
  const [chosenId, setPlayerId] = useState(loc.state?.playerId || "");
  const [picked, setPicked] = useState({}); // categoryId -> partnerName
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);

  const back = params.get("t") ? `/sport/table-tennis/t/${params.get("t")}` : "/sport/table-tennis";
  if (!account) {
    return (
      <>
        <TopBar title="Register" back={back} backLabel="Table Tennis" />
        <Page>
          <Empty
            title="Sign in to register"
            action={<div className="flex gap-3"><Btn to="/login" state={{ from: "/sport/table-tennis/register" }}>Sign in</Btn><Btn to="/signup" variant="soft" state={{ from: "/sport/table-tennis/register" }}>Create account</Btn></div>}
          >
            Your mobile number and PIN keep your entries together.
          </Empty>
        </Page>
      </>
    );
  }
  if (isStaffAccount(db)) {
    return (
      <>
        <TopBar title="Register" back={back} backLabel="Table Tennis" />
        <Page>
          <Empty title="You are signed in as staff" action={<Btn to="/admin/players">Open players and payments</Btn>}>
            Players register from their own accounts. You can see and manage their entries in the console.
          </Empty>
        </Page>
      </>
    );
  }
  if (players.length === 0) {
    return (
      <>
        <TopBar title="Register" back={back} backLabel="Table Tennis" />
        <Page>
          <Empty title="Add a player first" action={<Btn to="/profile">Go to profile</Btn>}>
            Add yourself or your child on your profile, then come back to enter events.
          </Empty>
        </Page>
      </>
    );
  }

  const tournaments = tournamentsOf(db, "table-tennis");
  const tour = tournaments.find((t) => t.id === params.get("t")) || activeTournament(db, "table-tennis");
  // A player who is already entered in this tournament and has nothing left to enter is not offered again (a parent still sees the children).
  const doneHere = players.filter((p) => entryStatus(db, p, tour).done);
  const choices = players.filter((p) => !doneHere.includes(p));
  // The first player left is selected unless the person picks another.
  const playerId = choices.some((p) => p.id === chosenId) ? chosenId : choices[0]?.id || "";
  const player = choices.find((p) => p.id === playerId);
  const all = tour ? categoriesIn(db, tour.id) : [];
  const eligible = player && tour ? all.filter((c) => c.format !== "team" && isEligible(player, c)) : [];
  const entered = new Set(db.registrations.filter((r) => r.playerId === playerId || r.partnerPlayerId === playerId).map((r) => r.categoryId));
  // A pending doubles request also blocks asking again in that category.
  (db.partnerRequests || []).filter((q) => q.status === "pending" && q.requesterPlayerId === playerId).forEach((q) => entered.add(q.categoryId));
  const locked = (c) => db.matches.some((m) => m.categoryId === c.id);
  const total = Object.keys(picked).filter((id) => all.find((c) => c.id === id)?.format !== "doubles").reduce((s, id) => s + (all.find((c) => c.id === id)?.fee || 0), 0);

  function toggle(c) {
    const next = { ...picked };
    if (c.id in next) delete next[c.id];
    else next[c.id] = "";
    setPicked(next);
  }

  async function submit() {
    setError("");
    setBusy(true);
    const ids = Object.keys(picked);
    let asked = 0, entered = 0, feeNow = 0;
    for (const id of ids) {
      const c = all.find((x) => x.id === id);
      let res;
      if (c.format === "doubles") {
        if (!picked[id]) { setBusy(false); return setError(`Choose a partner for ${c.name}.`); }
        res = await requestPartner({ playerId, categoryId: id, partnerId: picked[id] });
        if (res.ok) res.status === "entered" ? (entered++, (feeNow += c.fee)) : asked++;
      } else {
        res = await register({ playerId, categoryId: id });
        if (res.ok) { entered++; feeNow += c.fee; }
      }
      if (!res.ok) {
        setBusy(false);
        return setError(res.error);
      }
    }
    setBusy(false);
    setDone({ count: entered, asked, total: feeNow, name: player.name });
    setPicked({});
  }

  if (done) {
    return (
      <>
        <TopBar title="You're in" back={back} backLabel="Table Tennis" />
        <Page>
          <Card className="text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-good-bg text-live"><Check size={28} aria-hidden="true" /></span>
            <p className="mt-3 text-lg font-bold">
              {done.count > 0 ? `${done.name} is entered in ${done.count} ${done.count === 1 ? "category" : "categories"}` : `Partner request sent`}
            </p>
            {done.asked > 0 && (
              <p className="mt-1 text-sm text-soft">{done.asked} doubles {done.asked === 1 ? "request is" : "requests are"} waiting for your partner to approve. The pair is entered once they do. You can see it on your profile.</p>
            )}
            {done.count > 0 && (
              <p className="mt-1 text-sm text-soft">
                {done.total > 0 ? `Pay ${formatMoney(done.total)} to the organiser. They will mark it paid in the app.` : "There is nothing to pay for these events."}
                {done.total > 0 && db.config?.paymentNote ? ` ${db.config.paymentNote}` : ""}
              </p>
            )}
          </Card>
          <div className="mt-4 flex gap-3">
            <Btn to="/profile" className="flex-1">View my entries</Btn>
            <Btn variant="soft" onClick={() => setDone(null)}>Enter more</Btn>
          </div>
        </Page>
      </>
    );
  }

  const Step = ({ n, title, note }) => (
    <div className="mb-3 mt-7 flex items-start gap-3 first:mt-0">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-sm font-extrabold text-void">{n}</span>
      <div>
        <p className="font-bold leading-7">{title}</p>
        {note && <p className="text-[13px] text-soft">{note}</p>}
      </div>
    </div>
  );

  return (
    <>
      <TopBar title="Register" back={back} backLabel="Table Tennis" sub="Three quick steps" />
      <Page>
        <Step n={1} title="Choose the tournament" note={tournaments.length > 1 ? "Tap the tournament you want to play in." : undefined} />
        {tournaments.length === 0 ? (
          <Empty title="No tournaments yet">The organiser has not set up a tournament. Check back soon.</Empty>
        ) : (
          <ul className="space-y-2.5">
            {tournaments.map((t) => {
              const on = tour?.id === t.id;
              return (
                <li key={t.id}>
                  <button
                    onClick={() => { setParams({ t: t.id }, { replace: true }); setPicked({}); setError(""); }}
                    aria-pressed={on}
                    className={`flex w-full items-center gap-3 rounded-2xl p-4 text-left ${on ? "bg-primary text-void" : "bg-surface"}`}
                  >
                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ${on ? "bg-void text-primary" : "bg-surface-2"}`}>
                      {on && <Check size={14} aria-hidden="true" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-bold">{t.name}</span>
                      <span className={`text-[13px] ${on ? "text-void/70" : "text-soft"}`}>
                        {t.startsOn ? `${dateText(t.startsOn)}${t.endsOn ? ` to ${dateText(t.endsOn)}` : ""}` : `Season ${t.season}`}
                      </span>
                    </span>
                    <Chip tone={t.regOpen ? "good" : "neutral"}>{t.regOpen ? "Entries open" : "Closed"}</Chip>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <Step n={2} title="Who is playing?" note={choices.length > 1 ? "Tap a player. You can enter each player separately." : undefined} />
        {choices.length === 0 && tour ? (
          <Empty title={`Everyone is entered in ${tour.name}`} action={<Btn to="/profile" variant="soft">View my entries</Btn>}>
            {doneHere.map((p) => p.name).join(", ")} {doneHere.length === 1 ? "is" : "are"} already in. To enter someone else, add them as a player on your profile first.
          </Empty>
        ) : (
        <div className="flex flex-wrap gap-2">
          {choices.map((p) => (
            <button
              key={p.id}
              onClick={() => { setPlayerId(p.id); setPicked({}); setError(""); }}
              aria-pressed={playerId === p.id}
              className={`h-11 rounded-full px-5 text-sm font-bold ${playerId === p.id ? "bg-primary text-void" : "bg-surface text-soft"}`}
            >
              {p.name}
            </button>
          ))}
        </div>
        )}
        {choices.length > 0 && doneHere.length > 0 && (
          <p className="mt-2 text-[13px] text-soft">Already entered in {tour.name}: {doneHere.map((p) => p.name).join(", ")}.</p>
        )}

        {player && tour && (
          <>
            <Step n={3} title="Choose the categories" note={`Showing the categories in ${tour.name} that fit ${player.name} (age ${ageOn(player.dob)}). Tap to select, you can pick more than one.`} />
            {all.length === 0 ? (
              <Empty title="No categories yet">The organiser has not added categories to this tournament.</Empty>
            ) : !tour.regOpen ? (
              <Empty title="Entries are closed">{tour.name} is not taking entries right now.</Empty>
            ) : eligible.length === 0 ? (
              <Empty title="No matching categories">None of this tournament's categories fit {player.name}'s age and gender.</Empty>
            ) : (
              <ul className="space-y-2.5">
                {eligible.map((c) => {
                  const already = entered.has(c.id);
                  const closed = !already && locked(c);
                  const on = c.id in picked;
                  return (
                    <li key={c.id}>
                      <button
                        disabled={already || closed}
                        onClick={() => toggle(c)}
                        aria-pressed={on}
                        className={`flex w-full items-center gap-3 rounded-2xl p-4 text-left ${on ? "bg-primary text-void" : "bg-surface"} disabled:opacity-50`}
                      >
                        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${on ? "bg-void text-primary" : "bg-surface-2"}`}>
                          {(on || already) && <Check size={14} aria-hidden="true" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-bold">{categoryLabel(c)}</span>
                          <span className={`text-[13px] ${on ? "text-void/70" : "text-soft"}`}>Ages {c.minAge}–{c.maxAge}</span>
                        </span>
                        {already ? <Chip tone="good">{(db.partnerRequests || []).some((q) => q.status === "pending" && q.categoryId === c.id && q.requesterPlayerId === playerId) ? "Requested" : "Entered"}</Chip> : closed ? <Chip>Closed</Chip> : <Chip>{formatMoney(c.fee)}</Chip>}
                      </button>
                      {on && c.format === "doubles" && (
                        <PartnerPicker categoryId={c.id} playerId={playerId} value={picked[c.id]} onChange={(v) => setPicked({ ...picked, [c.id]: v })} />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="mt-5 space-y-3">
              <ErrorText>{error}</ErrorText>
              <Btn className="w-full" disabled={busy || !Object.keys(picked).length} onClick={submit}>
                {Object.keys(picked).length
                  ? `${Object.keys(picked).every((id) => all.find((c) => c.id === id)?.format === "doubles") ? "Send request" : "Enter"} ${Object.keys(picked).length} ${Object.keys(picked).length === 1 ? "category" : "categories"}${total ? ` · ${formatMoney(total)}` : ""}`
                  : "Choose at least one category"}
              </Btn>
              <p className="text-center text-xs text-muted">Fees are paid to the organiser directly. Nothing is charged in the app.</p>
            </div>
          </>
        )}
      </Page>
    </>
  );
}
