import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import Logo from "../components/Logo.jsx";
import { signIn, signUp, staffSignIn, continueAsGuest, MODE } from "../lib/db.js";
import { Field, Btn, ErrorText, Card } from "../components/ui.jsx";

// One job per screen: /login signs a player in, /signup registers one (two short steps), /staff is for admins and organisers.
const field =
  "h-14 w-full rounded-xl bg-surface-2 px-4 text-lg text-white placeholder:text-muted outline-none ring-1 ring-hair focus:ring-2 focus:ring-white";
const pinField =
  "h-14 w-full rounded-xl bg-surface-2 px-4 text-center font-display text-3xl font-bold tracking-[0.5em] text-white placeholder:font-sans placeholder:text-base placeholder:font-medium placeholder:text-muted placeholder:tracking-normal outline-none ring-1 ring-hair focus:ring-2 focus:ring-white";

// Progress for registration, drawn like the ball's trail in the logo: dots joined by a dotted line, the ball on the current step.
function TrailSteps({ step, total }) {
  return (
    <div className="flex items-center gap-3" role="img" aria-label={`Step ${step} of ${total}`}>
      <div className="flex flex-1 items-center gap-2" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => {
          const n = i + 1;
          return (
            <div key={n} className="flex flex-1 items-center gap-2 last:flex-none">
              <span className={`h-3.5 w-3.5 shrink-0 rounded-full ${n === step ? "bg-[#FF8A1F]" : n < step ? "bg-white" : "bg-surface-2"}`} />
              {n < total && <span className={`flex-1 border-t-2 border-dotted ${n < step ? "border-white/70" : "border-hair"}`} />}
            </div>
          );
        })}
      </div>
      <span className="text-xs font-bold text-muted">Step {step} of {total}</span>
    </div>
  );
}

const COPY = {
  login: ["Welcome back", "Sign in with your mobile number and PIN."],
  register1: ["Join in", "Create an account to enter events for yourself or your children."],
  register2: ["Set your PIN", "You will sign in with your mobile number and this PIN. Choose 4 to 6 digits."],
  staff: ["Staff sign in", "For admins and organisers."],
};

export default function Auth({ initialMode = "login" }) {
  const nav = useNavigate();
  const loc = useLocation();
  const from = loc.state?.from;
  const mode = initialMode; // "login" | "register" | "staff"
  const [step, setStep] = useState(1);
  const [f, setF] = useState({ name: "", mobile: "", pin: "", pin2: "", username: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const digits = (k) => (e) => setF({ ...f, [k]: e.target.value.replace(/\D/g, "") });
  const text = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const key = mode === "register" ? `register${step}` : mode;
  const [title, lead] = COPY[key];

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (mode === "register" && step === 1) {
      if (!f.name.trim()) return setError("Enter your name.");
      if (!/^[6-9]\d{9}$/.test(f.mobile)) return setError("Enter a 10-digit mobile number.");
      return setStep(2);
    }
    if (mode === "register" && f.pin !== f.pin2) return setError("The two PINs do not match.");
    setBusy(true);
    const res = mode === "staff" ? await staffSignIn(f) : mode === "register" ? await signUp(f) : await signIn(f);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    const target = mode === "staff" ? (from?.startsWith("/admin") ? from : "/admin") : mode === "register" ? "/profile" : from || "/";
    nav(target, { replace: true });
  }

  const goStep1 = () => { setStep(1); setError(""); };

  return (
    <div className="mx-auto max-w-md px-6 pb-12 pt-5">
      <div className="flex items-center justify-between">
        {mode === "register" && step === 2 ? (
          <button onClick={goStep1} className="-ml-1 inline-flex items-center gap-1.5 py-2 text-sm font-bold text-soft">
            <ArrowLeft size={18} aria-hidden="true" /> Change details
          </button>
        ) : (
          <Link to="/" className="-ml-1 inline-flex items-center gap-1.5 py-2 text-sm font-bold text-soft">
            <ArrowLeft size={18} aria-hidden="true" /> Back
          </Link>
        )}
        <Logo size="sm" />
      </div>

      {mode === "register" && <div className="mt-6"><TrailSteps step={step} total={2} /></div>}

      <h1 className="mt-7 font-display text-[56px] font-extrabold italic uppercase leading-[0.92]">{title}</h1>
      <p className="mt-3 max-w-[36ch] text-[15px] leading-relaxed text-soft">{lead}</p>

      <form onSubmit={submit} className="mt-7 space-y-5">
        {mode === "staff" && (
          <>
            <Field label="Username">
              <input className={field} value={f.username} onChange={text("username")} autoComplete="username" autoCapitalize="none" required />
            </Field>
            <Field label="Password">
              <input className={field} type="password" value={f.password} onChange={text("password")} autoComplete="current-password" required />
            </Field>
          </>
        )}

        {mode === "login" && (
          <>
            <Field label="Mobile number">
              <input className={field} value={f.mobile} onChange={digits("mobile")} inputMode="numeric" maxLength={10} autoComplete="tel-national" placeholder="10-digit number" required />
            </Field>
            <Field label="PIN">
              <input className={pinField} type="password" value={f.pin} onChange={digits("pin")} inputMode="numeric" maxLength={6} autoComplete="current-password" placeholder="Your PIN" required />
            </Field>
          </>
        )}

        {mode === "register" && step === 1 && (
          <>
            <Field label="Full name">
              <input className={field} value={f.name} onChange={text("name")} autoComplete="name" />
            </Field>
            <Field label="Mobile number" hint="This is your username. Each mobile number can have one account.">
              <input className={field} value={f.mobile} onChange={digits("mobile")} inputMode="numeric" maxLength={10} autoComplete="tel-national" placeholder="10-digit number" />
            </Field>
          </>
        )}

        {mode === "register" && step === 2 && (
          <>
            <Field label="PIN">
              <input className={pinField} type="password" value={f.pin} onChange={digits("pin")} inputMode="numeric" maxLength={6} autoComplete="new-password" placeholder="4 to 6 digits" required />
            </Field>
            <Field label="Confirm PIN">
              <input className={pinField} type="password" value={f.pin2} onChange={digits("pin2")} inputMode="numeric" maxLength={6} autoComplete="new-password" placeholder="Same PIN again" required />
            </Field>
          </>
        )}

        <ErrorText>{error}</ErrorText>
        <Btn type="submit" className="h-14 w-full text-base" disabled={busy}>
          {busy ? "Please wait" : mode === "register" ? (step === 1 ? "Continue" : "Create account") : "Sign in"}
        </Btn>
      </form>

      {mode === "login" && <p className="mt-4 text-center text-xs text-muted">Forgot your PIN? Ask the admin to reset it.</p>}

      {mode === "staff" && MODE === "demo" && (
        <Card className="mt-6">
          <p className="text-sm font-bold">Demo mode</p>
          <p className="mt-1 text-sm text-soft">
            Username <b className="text-white">admin</b>, password <b className="text-white">admin123</b>. Data stays on this device only.
          </p>
        </Card>
      )}

      <div className="mt-8 flex flex-col items-center gap-3 border-t border-hair pt-6 text-sm text-soft">
        {mode === "login" && (
          <p>No account yet? <Link to="/signup" state={{ from }} className="font-bold text-white underline">New registration</Link></p>
        )}
        {mode === "register" && (
          <p>Already registered? <Link to="/login" state={{ from }} className="font-bold text-white underline">Sign in</Link></p>
        )}
        {mode === "staff" && (
          <p>Not staff? <Link to="/login" className="font-bold text-white underline">Player sign in</Link></p>
        )}
        {mode !== "staff" && (
          <Link to="/staff" className="text-xs font-bold text-muted underline">Admin or organiser sign in</Link>
        )}
        {mode === "login" && (
          <button onClick={() => { continueAsGuest(); nav("/", { replace: true }); }} className="text-xs font-bold text-muted underline">
            Continue without signing in
          </button>
        )}
        <p className="text-xs text-muted">
          <Link to="/privacy" className="underline">Privacy policy</Link>
          {mode === "login" && <> · <Link to="/delete-account" className="underline">Delete account</Link></>}
        </p>
      </div>
    </div>
  );
}
