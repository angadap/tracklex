import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { TopBar, Page, Btn, Card, Field, ErrorText, inputCls } from "../components/ui.jsx";
import { useDb, me, signIn, deleteAccount, requestDeletion } from "../lib/db.js";
import { CONTACT_EMAIL as DEFAULT_EMAIL, OPERATOR } from "../data/contact.js";

const H = ({ children }) => <h2 className="mb-2 mt-7 font-display text-2xl font-extrabold italic uppercase">{children}</h2>;
const P = ({ children }) => <p className="mb-2 text-[15px] leading-relaxed text-soft">{children}</p>;
const Li = ({ children }) => <li className="text-[15px] leading-relaxed text-soft">{children}</li>;

export function Privacy() {
  const db = useDb();
  const CONTACT_EMAIL = db.config?.contactEmail || DEFAULT_EMAIL;
  return (
    <>
      <TopBar title="Privacy policy" back={me(db) || db.guest ? "/profile" : "/"} backLabel={me(db) ? "Profile" : "Back"} sub="Last updated 21 December 2026" />
      <Page>
        <P>{OPERATOR} is an app that tracks scores and organises community sports tournaments, such as the Warje Olympics in Pune, India. This page explains what we keep about you and what we do with it.</P>

        <H>What we collect</H>
        <ul className="list-disc space-y-1.5 pl-5">
          <Li>Your name and mobile number, when you create an account. The mobile number is your login.</Li>
          <Li>A PIN you choose. We store it only in scrambled form and cannot read it.</Li>
          <Li>Player profiles you add for yourself or your children: name, date of birth, gender, society or group name, and optionally a T-shirt size and a photo.</Li>
          <Li>Your tournament entries, whether the entry fee is marked paid, match results and, for doubles, your partner's name and whether they accepted.</Li>
          <Li>Payment records kept by the organiser: how a fee was paid, any reference number, receipt number and refunds.</Li>
          <Li>If an organiser enters you at the desk or from a list: your name, date of birth, gender, society and optionally a phone number.</Li>
          <Li>A log of changes made in the app (who changed what, and when), which only the admin can see.</Li>
        </ul>
        <P>We do not collect your location, contacts, or device identifiers, and we use no advertising or tracking services. Event sponsors' names or logos may be shown; they receive no data about you. The app takes no payments: fees are paid to the organiser directly and the organiser marks them paid.</P>

        <H>Why we use it</H>
        <P>Only to run tournaments: to check which categories a player can enter by age and gender, to make draws, to record results, and to let organisers contact you about your entry. We do not sell your data or share it for advertising.</P>

        <H>Who can see it</H>
        <ul className="list-disc space-y-1.5 pl-5">
          <Li>You see your own account and the players you added.</Li>
          <Li>The admin and the organisers of the sport you enter can see entries, payment status and the players in them.</Li>
          <Li>Everyone, including visitors who are not signed in, can see tournament brackets and results, which show a player's name. Dates of birth, mobile numbers, photos and payment status are not public.</Li>
          <Li>Children: parents or guardians create and manage their child's profile. A child never has their own account.</Li>
        </ul>

        <H>Where it is kept</H>
        <P>On Supabase (a database provider) servers in Mumbai, India, and the app itself is served through Cloudflare. Data travels over encrypted connections.</P>

        <H>How long, and deleting it</H>
        <P>We keep your data while your account exists. You can delete your account at any time from Profile, Delete my account, or on the page below even if you cannot sign in. Deleting removes your login, your profile and the players you added, along with their entries. If an organiser added you and you have no login, write to us and we will remove your details.</P>
        <P>One exception: if a player already took part in a match, removing them would break the published results. That player is kept as "Deleted player", with the name, date of birth, society, photo and T-shirt size erased, and no link to you.</P>
        <Btn to="/delete-account" variant="soft" className="mt-2 w-full">Delete my account</Btn>

        <H>Contact</H>
        <P>
          Questions or requests about your data: {CONTACT_EMAIL ? <>write to <a className="font-bold text-ink underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> or </> : null}
          use the request form on the <Link to="/delete-account" className="font-bold text-ink underline">Delete account</Link> page.
        </P>
        <P>If this policy changes, the date at the top changes with it.</P>
      </Page>
    </>
  );
}

export function DeleteAccount() {
  const db = useDb();
  const CONTACT_EMAIL = db.config?.contactEmail || DEFAULT_EMAIL;
  const nav = useNavigate();
  const account = me(db);
  const player = account?.role === "player";
  const [mobile, setMobile] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [help, setHelp] = useState(false);
  const [req, setReq] = useState({ mobile: "", name: "", note: "" });

  const remove = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (!player) {
        const s = await signIn({ mobile, pin });
        if (!s.ok) return setError(s.error);
      }
      const r = await deleteAccount(pin);
      if (!r.ok) return setError(r.error);
      setDone("deleted");
    } finally {
      setBusy(false);
    }
  };

  const send = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    const r = await requestDeletion(req);
    setBusy(false);
    r.ok ? setDone("requested") : setError(r.error);
  };

  if (done) {
    return (
      <>
        <TopBar title="Delete account" />
        <Page>
          <Card>
            <p className="font-bold">{done === "deleted" ? "Your account has been deleted." : "Request received."}</p>
            <p className="mt-1 text-sm text-soft">
              {done === "deleted"
                ? "Your login, profile and players are removed. Players who already took part in a match stay in the results as “Deleted player”, with no personal details."
                : "The admin will check it and delete the account, and may contact you on this number first to confirm it is you."}
            </p>
          </Card>
          <Btn className="mt-4 w-full" onClick={() => nav("/", { replace: true })}>Back to start</Btn>
        </Page>
      </>
    );
  }

  return (
    <>
      <TopBar title="Delete account" back={account ? "/profile" : "/"} backLabel={account ? "Profile" : "Back"} sub="Remove your account and data" />
      <Page>
        {account && !player ? (
          <Card><p className="text-sm text-soft">Admin and organiser accounts are removed by the admin, under Organisers.</p></Card>
        ) : (
          <>
            <Card>
              <p className="text-sm font-bold">What gets deleted</p>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-soft">
                <li>Your login, name and mobile number.</li>
                <li>Every player you added (including children), with their date of birth, photo and T-shirt size.</li>
                <li>Entries that have not been used in a match.</li>
              </ul>
              <p className="mt-2 text-sm text-soft">A player who already played a match stays in the results as “Deleted player”, with no name or personal details. This cannot be undone.</p>
            </Card>

            {!help && (
              <form onSubmit={remove} className="mt-4 space-y-4">
                {!player && (
                  <Field label="Mobile number">
                    <input className={inputCls} inputMode="numeric" maxLength={10} autoComplete="tel" value={mobile} onChange={(e) => setMobile(e.target.value.replace(/\D/g, ""))} required />
                  </Field>
                )}
                <Field label="Your PIN" hint="To confirm it is you">
                  <input className={inputCls} type="password" inputMode="numeric" maxLength={6} autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} required />
                </Field>
                <ErrorText>{error}</ErrorText>
                <Btn type="submit" variant="danger" className="w-full" disabled={busy}>{busy ? "Deleting…" : "Delete my account"}</Btn>
              </form>
            )}

            {!player && (
              <div className="mt-6 border-t border-hair pt-5">
                <button type="button" className="text-sm font-bold text-soft underline" onClick={() => { setHelp(!help); setError(""); }}>
                  {help ? "I remember my PIN" : "I can't sign in"}
                </button>
                {help && (
                  <form onSubmit={send} className="mt-4 space-y-4">
                    <P>Leave your details and the admin will delete the account, after confirming with you.</P>
                    <Field label="Mobile number on the account">
                      <input className={inputCls} inputMode="numeric" maxLength={10} value={req.mobile} onChange={(e) => setReq({ ...req, mobile: e.target.value.replace(/\D/g, "") })} required />
                    </Field>
                    <Field label="Your name" hint="Optional">
                      <input className={inputCls} value={req.name} onChange={(e) => setReq({ ...req, name: e.target.value })} maxLength={100} />
                    </Field>
                    <Field label="Note" hint="Optional">
                      <textarea className={inputCls} rows={3} maxLength={500} value={req.note} onChange={(e) => setReq({ ...req, note: e.target.value })} />
                    </Field>
                    <ErrorText>{error}</ErrorText>
                    <Btn type="submit" className="w-full" disabled={busy}>Send request</Btn>
                  </form>
                )}
              </div>
            )}
          </>
        )}
        <p className="mt-6 text-center text-xs text-muted">
          <Link to="/privacy" className="underline">Privacy policy</Link>
          {CONTACT_EMAIL ? <> · <a href={`mailto:${CONTACT_EMAIL}`} className="underline">{CONTACT_EMAIL}</a></> : null}
        </p>
      </Page>
    </>
  );
}
