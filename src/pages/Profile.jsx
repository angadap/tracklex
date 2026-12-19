import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Pencil, Plus, ShieldCheck, LogOut, KeyRound, CalendarClock } from "lucide-react";
import { useDb, me, isAdmin, isStaff, isStaffAccount, grantOf, presetName, sportName, myPlayers, ageOn, ageFor, savePlayer, removePlayer, withdraw, signOut, categoryLabel, formatMoney, activeTournament, entryStatus, placingsOf, certificateReady, changePin, myPartnerRequests, respondPartner, cancelPartnerRequest, societyList } from "../lib/db.js";
import { CertButton, DownloadChip } from "../components/extras.jsx";
import { Avatar, PhotoPicker, TSHIRT_SIZES } from "../components/PlayerPhoto.jsx";
import { TopBar, Page, Btn, Card, Chip, Empty, SectionTitle, Sheet, Field, ErrorText, inputCls } from "../components/ui.jsx";

const blank = { name: "", dob: "", gender: "", society: "", relation: "self", tshirt: "", photo: "" };

export default function Profile() {
  const db = useDb();
  const nav = useNavigate();
  const account = me(db);
  const leave = async () => { await signOut(); nav("/", { replace: true }); }; // sign out ends on the welcome screen
  const [form, setForm] = useState(null); // null = closed
  const [error, setError] = useState("");
  const [pinOpen, setPinOpen] = useState(false);
  const [pinForm, setPinForm] = useState({ current: "", next: "", again: "" });
  const [pinMsg, setPinMsg] = useState({ error: "", done: false });
  const [reqError, setReqError] = useState("");

  if (!account) {
    return (
      <>
        <TopBar title="Profile" />
        <Page>
          <Empty
            title="Sign in to see your profile"
            action={
              <div className="flex gap-3">
                <Btn to="/login" state={{ from: "/profile" }}>Sign in</Btn>
                <Btn to="/signup" variant="soft">Create account</Btn>
              </div>
            }
          >
            Add yourself or your children, then enter Table Tennis.
          </Empty>
        </Page>
      </>
    );
  }

  if (isStaffAccount(db)) {
    const admin = isAdmin(db);
    return (
      <>
        <TopBar title="Profile" sub={admin ? "Admin" : `Organiser · ${sportName(account.sport)} · ${presetName(account.perms)}`} />
        <Page>
          <Card className="flex items-center gap-4">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-surface-2 font-display text-2xl font-extrabold italic">
              {account.name.slice(0, 1).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-bold">{account.name}</p>
              <p className="text-sm text-soft">@{account.username}</p>
            </div>
          </Card>
          <Btn to="/admin" className="mt-3 w-full">
            <ShieldCheck size={18} aria-hidden="true" /> {admin ? "Open admin console" : "Open tournament console"}
          </Btn>
          <Btn to="/admin/password" variant="soft" className="mt-3 w-full">Change password</Btn>
          <Btn variant="ghost" className="mt-8 w-full" onClick={leave}>
            <LogOut size={18} aria-hidden="true" /> Sign out
          </Btn>
        </Page>
      </>
    );
  }

  const players = myPlayers(db);
  const societies = [...new Set([...societyList(db), ...db.players.map((p) => p.society).filter(Boolean)])];
  const myRegs = db.registrations.filter((r) => players.some((p) => p.id === r.playerId));
  const reqs = myPartnerRequests(db);
  async function savePin(e) {
    e.preventDefault();
    if (pinForm.next !== pinForm.again) return setPinMsg({ error: "The new PINs do not match.", done: false });
    const res = await changePin({ current: pinForm.current, next: pinForm.next });
    if (!res.ok) return setPinMsg({ error: res.error, done: false });
    setPinMsg({ error: "", done: true });
    setPinForm({ current: "", next: "", again: "" });
  }
  async function answer(id, yes) {
    const res = await respondPartner(id, yes);
    setReqError(res.ok ? "" : res.error);
  }
  const due = myRegs.filter((r) => !r.paid).reduce((s, r) => s + (db.categories.find((c) => c.id === r.categoryId)?.fee || 0), 0);

  const change = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  async function save(e) {
    e.preventDefault();
    const res = await savePlayer(form);
    if (!res.ok) return setError(res.error);
    setForm(null);
    setError("");
  }
  async function remove() {
    const res = await removePlayer(form.id);
    if (!res.ok) return setError(res.error);
    setForm(null);
    setError("");
  }

  return (
    <>
      <TopBar title="Profile" sub={isStaff(db) ? `Player · Organiser (${sportName(account.sport)})` : "Player account"} />
      <Page>
        <Card className="flex items-center gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-surface-2 font-display text-2xl font-extrabold italic">
            {account.name.slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg font-bold">{account.name}</p>
            <p className="text-sm text-soft">+91 {account.mobile}</p>
          </div>
        </Card>
        {isStaff(db) && (
          <Btn to="/admin" className="mt-3 w-full">
            <ShieldCheck size={18} aria-hidden="true" /> Open tournament console · {presetName(account.perms)}
          </Btn>
        )}


        {due > 0 && (
          <div className="mt-3 rounded-2xl bg-warn-bg px-4 py-3 text-sm text-warn">
            <b>{formatMoney(due)}</b> in entry fees is unpaid. Pay the organiser directly and they will mark it paid.
            {db.config?.paymentNote && <span className="mt-1 block whitespace-pre-line font-semibold">{db.config.paymentNote}</span>}
          </div>
        )}

        {(reqs.incoming.length > 0 || reqs.outgoing.length > 0) && (
          <section id="requests" aria-label="Doubles partner requests">
            <SectionTitle>Doubles partner requests</SectionTitle>
            <ul className="space-y-2.5">
              {reqs.incoming.map((q) => {
                const c = db.categories.find((x) => x.id === q.categoryId);
                return (
                  <li key={q.id}>
                    <Card>
                      <p className="font-bold">{q.requesterName} wants you as a doubles partner</p>
                      <p className="mt-0.5 text-[13px] text-soft">{c?.name} · you play as {q.partnerName}</p>
                      <div className="mt-3 flex gap-2">
                        <Btn className="h-10 flex-1 text-sm" onClick={() => answer(q.id, true)}>Approve</Btn>
                        <Btn variant="soft" className="h-10 flex-1 text-sm" onClick={() => answer(q.id, false)}>Decline</Btn>
                      </div>
                    </Card>
                  </li>
                );
              })}
              {reqs.outgoing.map((q) => (
                <li key={q.id}>
                  <Card className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">Waiting for {q.partnerName}</p>
                      <p className="text-[13px] text-soft">{db.categories.find((x) => x.id === q.categoryId)?.name} · {q.requesterName}</p>
                    </div>
                    <button className="text-xs font-bold text-muted underline" onClick={async () => { const r = await cancelPartnerRequest(q.id); setReqError(r.ok ? "" : r.error); }}>Cancel</button>
                  </Card>
                </li>
              ))}
            </ul>
            <div className="mt-2"><ErrorText>{reqError}</ErrorText></div>
          </section>
        )}

        <div className="mt-3 flex gap-3">
          <Btn to="/my-matches" variant="soft" className="h-11 flex-1 text-sm"><CalendarClock size={16} aria-hidden="true" /> My matches</Btn>
          <Btn variant="soft" className="h-11 flex-1 text-sm" onClick={() => { setPinOpen(true); setPinMsg({ error: "", done: false }); }}><KeyRound size={16} aria-hidden="true" /> Change PIN</Btn>
        </div>

        <SectionTitle
          right={
            <button
              onClick={() => { setForm({ ...blank, relation: players.length ? "child" : "self" }); setError(""); }}
              className="inline-flex items-center gap-1 text-sm font-bold text-ink"
            >
              <Plus size={16} aria-hidden="true" /> Add player
            </button>
          }
        >
          Players
        </SectionTitle>

        {players.length === 0 ? (
          <Empty title="No players yet">Add yourself or your child to enter events.</Empty>
        ) : (
          <ul className="space-y-3">
            {players.map((p) => {
              const regs = db.registrations.filter((r) => r.playerId === p.id || r.partnerPlayerId === p.id);
              return (
                <li key={p.id}>
                  <Card>
                    <div className="flex items-start gap-3">
                      <Avatar name={p.name} photo={p.photo} size={44} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold">{p.name}</p>
                        <p className="mt-0.5 text-[13px] text-soft">
                          {p.relation === "child" ? "Child" : "Me"} · {p.gender === "M" ? "Male" : "Female"} · Age {ageFor(db, p.dob)}
                          {p.society ? ` · ${p.society}` : ""}
                          {p.tshirt ? ` · T-shirt ${p.tshirt}` : ""}
                        </p>
                      </div>
                      <button
                        aria-label={`Edit ${p.name}`}
                        onClick={() => { setForm({ ...p }); setError(""); }}
                        className="grid h-9 w-9 place-items-center rounded-full bg-surface-2"
                      >
                        <Pencil size={15} aria-hidden="true" />
                      </button>
                    </div>
                    {regs.length > 0 && (
                      <ul className="mt-3 space-y-2 border-t border-hair pt-3">
                        {regs.map((r) => {
                          const c = db.categories.find((x) => x.id === r.categoryId);
                          const placed = placingsOf(db, r.categoryId).some((x) => x.regId === r.id);
                          return (
                            <li key={r.id} className="text-sm">
                              <div className="flex items-center gap-2">
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-bold">{c ? categoryLabel(c) : "Category"}{r.partnerName ? ` with ${r.playerId === p.id ? r.partnerName : db.players.find((x) => x.id === r.playerId)?.name || ""}` : ""}</span>
                                <span className="block truncate text-[12px] text-muted">{db.tournaments.find((t) => t.id === c?.tournamentId)?.name || "Tournament"}</span>
                              </span>
                              <Chip tone={r.paid || !c?.fee ? "good" : "warn"}>{!c?.fee ? "Free" : r.paid ? (r.refundedAmount ? "Paid, refunded" : "Paid") : `Due ${formatMoney(c.fee)}`}</Chip>
                              {r.playerId === p.id && (
                              <button
                                onClick={async () => { const res = await withdraw(r.id); if (!res.ok) alert(res.error); }}
                                className="text-xs font-bold text-muted underline"
                              >
                                Withdraw
                              </button>
                              )}
                              </div>
                              {(r.paid && r.receiptNo || certificateReady(db, r.id)) && (
                                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                  {r.paid && r.receiptNo && r.playerId === p.id && (
                                    <>
                                      <span className="text-[12px] text-muted">Receipt {r.receiptNo}{r.paidMode ? ` · ${r.paidMode.toUpperCase()}` : ""}{r.refundedAmount ? ` · refunded ${formatMoney(r.refundedAmount)}` : ""}</span>
                                      <DownloadChip onClick={async () => { const m = await import("../lib/pdf.js"); await m.downloadReceipt(db, r.id); }}>Receipt PDF</DownloadChip>
                                    </>
                                  )}
                                  <CertButton db={db} regId={r.id} label={placed ? "Winner certificate" : "Participation certificate"} />
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    {!entryStatus(db, p, activeTournament(db, "table-tennis")).done && (
                      <Btn to="/sport/table-tennis/register" variant="soft" className="mt-3 h-10 w-full text-sm" state={{ playerId: p.id }}>
                        Enter Table Tennis
                      </Btn>
                    )}
                  </Card>
                </li>
              );
            })}
          </ul>
        )}

        <Btn variant="ghost" className="mt-8 w-full" onClick={leave}>
          <LogOut size={18} aria-hidden="true" /> Sign out
        </Btn>
        <p className="mt-5 text-center text-xs text-muted">
          <Link to="/privacy" className="underline">Privacy policy</Link> · <Link to="/delete-account" className="underline">Delete my account</Link>
        </p>
      </Page>

      <Sheet open={pinOpen} onClose={() => setPinOpen(false)} title="Change PIN">
        <form onSubmit={savePin} className="space-y-4">
          {pinMsg.done ? (
            <p role="status" className="rounded-xl bg-good-bg px-4 py-3 text-sm font-semibold text-live">Your PIN is changed. Use the new PIN next time you sign in.</p>
          ) : (
            <>
              <Field label="Current PIN"><input className={inputCls} type="password" inputMode="numeric" maxLength={6} autoComplete="current-password" value={pinForm.current} onChange={(e) => setPinForm({ ...pinForm, current: e.target.value.replace(/\D/g, "") })} required /></Field>
              <Field label="New PIN" hint="4 to 6 digits"><input className={inputCls} type="password" inputMode="numeric" maxLength={6} autoComplete="new-password" value={pinForm.next} onChange={(e) => setPinForm({ ...pinForm, next: e.target.value.replace(/\D/g, "") })} required /></Field>
              <Field label="New PIN again"><input className={inputCls} type="password" inputMode="numeric" maxLength={6} autoComplete="new-password" value={pinForm.again} onChange={(e) => setPinForm({ ...pinForm, again: e.target.value.replace(/\D/g, "") })} required /></Field>
              <ErrorText>{pinMsg.error}</ErrorText>
              <Btn type="submit" className="w-full">Save new PIN</Btn>
              <p className="text-center text-xs text-muted">Forgot your PIN? Ask the organiser to reset it, then change it here.</p>
            </>
          )}
        </form>
      </Sheet>

      <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? "Edit player" : "Add player"}>
        {form && (
          <form onSubmit={save} className="space-y-4">
            <Field label="Who is this?">
              <select className={inputCls} value={form.relation} onChange={change("relation")}>
                <option value="self">Me</option>
                <option value="child">My child</option>
              </select>
            </Field>
            <Field label="Full name">
              <input className={inputCls} value={form.name} onChange={change("name")} required />
            </Field>
            <Field label="Date of birth">
              <input className={inputCls} type="date" value={form.dob} max={new Date().toISOString().slice(0, 10)} onChange={change("dob")} required />
            </Field>
            <Field label="Gender">
              <select className={inputCls} value={form.gender} onChange={change("gender")} required>
                <option value="">Choose</option>
                <option value="M">Male</option>
                <option value="F">Female</option>
              </select>
            </Field>
            <Field label="Society">
              <input className={inputCls} list="societies" value={form.society} onChange={change("society")} placeholder="Name of your society" />
              <datalist id="societies">{societies.map((s) => <option key={s} value={s} />)}</datalist>
            </Field>
            <Field label="T-shirt size" hint="Optional">
              <select className={inputCls} value={form.tshirt || ""} onChange={change("tshirt")}>
                <option value="">Not sure yet</option>
                {TSHIRT_SIZES.map((z) => <option key={z} value={z}>{z}</option>)}
              </select>
            </Field>
            <div>
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-[0.12em] text-muted">Photo</span>
              <PhotoPicker value={form.photo || ""} name={form.name} onChange={(photo) => setForm({ ...form, photo })} />
              <span className="mt-1.5 block text-xs text-muted">Optional. Take one now or pick one from your phone.</span>
            </div>
            <ErrorText>{error}</ErrorText>
            <Btn type="submit" className="w-full">Save player</Btn>
            {form.id && (
              <Btn variant="danger" className="w-full" onClick={remove}>Remove player</Btn>
            )}
          </form>
        )}
      </Sheet>
    </>
  );
}
