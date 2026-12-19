import { Link } from "react-router-dom";
import { Trophy } from "lucide-react";
import { useDb, me, isStaffAccount, myMatches, dateTimeText, resultNote, gamesText } from "../lib/db.js";
import { TopBar, Page, Card, Chip, Empty, Btn, SectionTitle } from "../components/ui.jsx";

function Row({ x }) {
  const m = x.match;
  return (
    <Card>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{x.myName} <span className="font-normal text-soft">vs</span> {x.opponent}</p>
          <p className="mt-0.5 text-[13px] text-soft">{x.category.name} · {m.roundLabel}{m.groupNo ? ` · Group ${String.fromCharCode(64 + m.groupNo)}` : ""}</p>
          <p className="mt-0.5 text-[12px] text-muted">{x.tournament?.name}</p>
        </div>
        {x.done ? (
          <Chip tone={x.won ? "good" : "neutral"}>{x.won ? "Won" : "Lost"} {x.mine}–{x.theirs}</Chip>
        ) : (
          <Chip tone={m.scheduledAt ? "warn" : "neutral"}>{m.scheduledAt ? dateTimeText(m.scheduledAt) : "Time to be announced"}</Chip>
        )}
      </div>
      {x.done && (gamesText(m) || resultNote(m)) && <p className="mt-2 text-[12px] text-muted">{[resultNote(m), gamesText(m)].filter(Boolean).join(" · ")}</p>}
    </Card>
  );
}

export default function MyMatches() {
  const db = useDb();
  if (!me(db) || isStaffAccount(db)) {
    return (
      <>
        <TopBar title="My matches" />
        <Page><Empty title="Sign in as a player" action={<Btn to="/login">Sign in</Btn>}>Your matches and results appear here once you are entered.</Empty></Page>
      </>
    );
  }
  const all = myMatches(db);
  const upcoming = all.filter((x) => !x.done);
  const played = all.filter((x) => x.done);
  const waiting = db.registrations.length && !all.length;
  return (
    <>
      <TopBar title="My matches" back="/" backLabel="Home" />
      <Page>
        {all.length === 0 ? (
          <Empty title="No matches yet" action={<Btn to="/profile" variant="soft">View my entries</Btn>}>
            {waiting ? "The organiser has not published the draw yet. Your matches will appear here as soon as they do." : "Enter a tournament and your matches will appear here."}
          </Empty>
        ) : (
          <>
            <SectionTitle>Coming up</SectionTitle>
            {upcoming.length ? <ul className="space-y-2.5">{upcoming.map((x) => <li key={x.match.id}><Row x={x} /></li>)}</ul> : <Empty title="Nothing scheduled right now">The next round appears when the current one finishes.</Empty>}
            {played.length > 0 && (
              <>
                <SectionTitle>Results</SectionTitle>
                <ul className="space-y-2.5">{played.map((x) => <li key={x.match.id}><Row x={x} /></li>)}</ul>
              </>
            )}
            <Link to="/sport/table-tennis" className="mt-6 flex items-center justify-center gap-2 text-sm font-bold text-soft underline"><Trophy size={15} aria-hidden="true" /> See all draws and rankings</Link>
          </>
        )}
      </Page>
    </>
  );
}
