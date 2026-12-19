import { Link } from "react-router-dom";
import { Plus, User } from "lucide-react";
import { SPORTS } from "../data/sports.js";
import Logo from "../components/Logo.jsx";
import SportTile from "../components/SportTile.jsx";
import { useDb, me, tournamentsOf } from "../lib/db.js";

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
    </div>
  );
}
