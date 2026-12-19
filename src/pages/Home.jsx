import { Link } from "react-router-dom";
import { Plus, User, CalendarClock, UserPlus, Trophy } from "lucide-react";
import { SPORTS } from "../data/sports.js";
import Logo from "../components/Logo.jsx";
import SportTile from "../components/SportTile.jsx";
import { Announcements, Sponsors } from "../components/extras.jsx";
import { useDb, me, tournamentsOf, isStaffAccount, nextMatch, myPartnerRequests, dateTimeText } from "../lib/db.js";

// A short, real status for a sport's tile.
function statusOf(db, sport) {
  if (!sport.ready) return "Setup coming soon";
  const list = tournamentsOf(db, sport.slug);
  if (!list.length) return "No tournaments yet";
  if (list.some((t) => t.regOpen)) return "Entries open";
  return `${list.length} ${list.length === 1 ? "tournament" : "tournaments"}`;
}

export default function Home() {
  const db = useDb();
  const account = me(db);
  const first = account?.name.split(" ")[0];

  return (
    <div className="mx-auto max-w-md">
      <div className="flex items-center justify-between px-6 pt-7">
        <Logo size="sm" />
        {account ? (
          <Link to="/profile" aria-label="My profile" className="grid h-9 w-9 place-items-center rounded-full bg-surface-2 text-soft">
            <User size={17} aria-hidden="true" />
          </Link>
        ) : (
          <Link to="/login" className="inline-flex h-9 items-center rounded-full bg-primary px-4 text-sm font-bold text-void">Sign in</Link>
        )}
      </div>

      <header className="px-6 pt-8">
        {first ? (
          <p className="text-sm font-bold text-muted">Hi, {first}</p>
        ) : (
          <p className="text-sm text-soft">
            Browsing as a guest. <Link to="/signup" className="font-bold text-ink underline">Register</Link> to enter events.
          </p>
        )}
        <h1 className="mt-2 font-display text-[56px] font-extrabold italic uppercase leading-[0.92]">Pick your game</h1>
      </header>

      {account && !isStaffAccount(db) && <PlayerStrip db={db} />}

      <section aria-label="Sports" className="mt-5 grid grid-cols-2 gap-3 px-4">
        {SPORTS.map((sport) => (
          <SportTile key={sport.slug} sport={sport} status={statusOf(db, sport)} />
        ))}
        <div className="grid aspect-square place-items-center rounded-[26px] border-2 border-dashed border-hair p-4 text-center">
          <div>
            <span className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-surface-2 text-soft">
              <Plus size={20} aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-bold">More sports coming</p>
            <p className="mt-1 text-xs text-muted">They will appear here.</p>
          </div>
        </div>
      </section>

      <div className="px-4">
        <Announcements db={db} tournamentId={null} />
        <Link to="/records" className="mt-5 flex items-center gap-3 rounded-2xl bg-surface px-4 py-3.5">
          <span className="grid h-9 w-9 place-items-center rounded-full bg-surface-2"><Trophy size={17} aria-hidden="true" /></span>
          <span className="flex-1 font-bold">Past champions</span>
          <span className="text-sm text-muted">Hall of fame</span>
        </Link>
        <Sponsors db={db} tournamentId={null} />
      </div>
    </div>
  );
}

// Next match and waiting partner requests, for a signed-in player.
function PlayerStrip({ db }) {
  const next = nextMatch(db);
  const { incoming } = myPartnerRequests(db);
  if (!next && !incoming.length) return null;
  return (
    <div className="mt-5 space-y-2.5 px-4">
      {incoming.length > 0 && (
        <Link to="/profile#requests" className="flex items-center gap-3 rounded-2xl bg-warn-bg px-4 py-3 text-warn">
          <UserPlus size={19} aria-hidden="true" />
          <span className="flex-1 text-sm"><b>{incoming.length === 1 ? `${incoming[0].requesterName} wants you as a doubles partner` : `${incoming.length} doubles partner requests`}</b><span className="block text-[12px]">Tap to approve or decline</span></span>
        </Link>
      )}
      {next && (
        <Link to="/my-matches" className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary text-void"><CalendarClock size={18} aria-hidden="true" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-bold uppercase tracking-[0.14em] text-muted">Your next match</span>
            <span className="block truncate font-bold">{next.myName} vs {next.opponent}</span>
            <span className="block truncate text-[13px] text-soft">{next.category.name} · {next.match.roundLabel}{next.match.scheduledAt ? ` · ${dateTimeText(next.match.scheduledAt)}` : " · time to be announced"}</span>
          </span>
        </Link>
      )}
    </div>
  );
}
