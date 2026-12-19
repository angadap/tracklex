import { Link, useNavigate } from "react-router-dom";
import Logo from "../components/Logo.jsx";
import Rally from "../components/Rally.jsx";
import { Btn, Chip } from "../components/ui.jsx";
import { continueAsGuest, useDb, activeTournament, categoriesIn } from "../lib/db.js";

// The live scoreboard: only real numbers from the tournament people can see. Nothing is shown until a tournament exists.
function Scoreboard({ db }) {
  const t = activeTournament(db, "table-tennis");
  if (!t) return null;
  const cats = categoriesIn(db, t.id);
  const ids = new Set(cats.map((c) => c.id));
  const entries = db.entries.filter((e) => ids.has(e.categoryId)).length;
  return (
    <section aria-label="Current tournament" className="mt-8 rounded-2xl bg-surface p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate font-bold">{t.name}</p>
        <Chip tone={t.regOpen ? "good" : "neutral"}>{t.regOpen ? "Entries open" : "Entries closed"}</Chip>
      </div>
      <dl className="mt-3 flex gap-8">
        <div>
          <dd className="font-display text-[44px] font-extrabold italic leading-none tabular-nums">{entries}</dd>
          <dt className="mt-1 text-xs text-soft">{entries === 1 ? "entry so far" : "entries so far"}</dt>
        </div>
        <div>
          <dd className="font-display text-[44px] font-extrabold italic leading-none tabular-nums">{cats.length}</dd>
          <dt className="mt-1 text-xs text-soft">{cats.length === 1 ? "category" : "categories"}</dt>
        </div>
      </dl>
    </section>
  );
}

// What a signed-out visitor sees first.
export default function Landing() {
  const nav = useNavigate();
  const db = useDb();
  return (
    <main className="mx-auto flex min-h-[calc(100vh-7rem)] max-w-md flex-col px-6 pb-10 pt-7">
      <Logo size="lg" animate />

      <h1 className="mt-9 font-display text-[64px] font-extrabold italic uppercase leading-[0.92]">
        From first serve to final score.
      </h1>
      <p className="mt-4 max-w-[34ch] text-[15px] leading-relaxed text-soft">
        Enter tournaments, follow every match and see who won. Home of the Warje Olympics.
      </p>

      <Rally className="-mx-6 mt-5 w-[calc(100%+3rem)] max-w-none" />

      <div className="mt-6 space-y-3">
        <Btn to="/login" className="w-full">Sign in</Btn>
        <Btn to="/signup" variant="soft" className="w-full">New registration</Btn>
      </div>

      <div className="mt-7 flex flex-col items-center gap-3 text-sm font-bold text-soft">
        <button onClick={() => { continueAsGuest(); nav("/", { replace: true }); }} className="underline">
          Continue without signing in
        </button>
        <Link to="/staff" className="text-muted underline">
          Admin or organiser sign in
        </Link>
      </div>

      <Scoreboard db={db} />

      <p className="mt-10 text-center text-xs text-muted">
        <Link to="/privacy" className="underline">Privacy policy</Link> · <Link to="/delete-account" className="underline">Delete account</Link>
      </p>
    </main>
  );
}
