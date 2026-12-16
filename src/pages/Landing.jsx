import { Link, useNavigate } from "react-router-dom";
import Logo from "../components/Logo.jsx";
import { Btn } from "../components/ui.jsx";
import { continueAsGuest } from "../lib/db.js";

// What a signed-out visitor sees first: the Tracklex logo and the two ways in.
export default function Landing() {
  const nav = useNavigate();
  return (
    <main className="mx-auto flex min-h-[calc(100vh-8rem)] max-w-md flex-col justify-center px-6 py-10">
      <div className="rise">
        <Logo />
        <p className="mt-5 text-[13px] font-bold uppercase tracking-[0.2em] text-soft">Tournaments tracker</p>
        <p className="mt-2 max-w-[32ch] text-[15px] leading-relaxed text-soft">
          Register for events, follow matches and see results. Home of the Warje Olympics.
        </p>
      </div>

      <div className="rise-2 mt-10 space-y-3">
        <Btn to="/login" className="w-full">Sign in</Btn>
        <Btn to="/signup" variant="soft" className="w-full">New registration</Btn>
      </div>

      <div className="rise-2 mt-8 flex flex-col items-center gap-3 text-sm font-bold text-soft">
        <button onClick={() => { continueAsGuest(); nav("/", { replace: true }); }} className="underline">
          Continue without signing in
        </button>
        <Link to="/login" state={{ from: "/admin" }} className="text-muted underline">
          Admin or organiser sign in
        </Link>
      </div>
    </main>
  );
}
