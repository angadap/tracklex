import { useState } from "react";
import { useDb, isAdmin, adminSavePlayer, adminRemovePlayer, sportCategories, categoryFullLabel, ageFor, formatMoney, recordPayment, refundEntry, withdraw, resetPin, processDeletion } from "../../lib/db.js";
import { DownloadChip } from "../../components/extras.jsx";
import { Avatar } from "../../components/PlayerPhoto.jsx";
import { TopBar, Page, Segmented, Card, Chip, Empty, Btn, Sheet, Field, ErrorText, inputCls } from "../../components/ui.jsx";

export default function Players() {
  const db = useDb();
  const admin = isAdmin(db);
  const [edit, setEdit] = useState(null);
  const [tab, setTab] = useState("entries");
  const [catId, setCatId] = useState("all");
  const [q, setQ] = useState("");
  const [pinFor, setPinFor] = useState(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [pay, setPay] = useState(null); // { r, c, mode, ref }
  const [refund, setRefund] = useState(null); // { r, c, amount, note }

  const cats = sportCategories(db, "table-tennis");
  const rows = db.registrations
    .filter((r) => cats.some((c) => c.id === r.categoryId))
    .filter((r) => catId === "all" || r.categoryId === catId)
    .map((r) => {
      const team = r.teamId ? db.teams.find((t) => t.id === r.teamId) : null;
      return { r, p: team ? { id: team.id, name: team.name, society: team.society || "Team", mobile: "" } : db.players.find((p) => p.id === r.playerId), c: cats.find((c) => c.id === r.categoryId) };
    })
    .filter(({ p }) => p && (p.name + " " + p.society).toLowerCase().includes(q.toLowerCase()));

  const people = db.accounts
    .filter((a) => a.role === "player")
    .filter((a) => (a.name + " " + a.mobile).toLowerCase().includes(q.toLowerCase()));

  async function savePin(e) {
    e.preventDefault();
    const res = await resetPin(pinFor.id, pin);
    if (!res.ok) return setError(res.error);
    setPinFor(null);
    setPin("");
  }

  return (
    <>
      <TopBar title="Players" back="/admin" backLabel="Dashboard" sub="Entries and payments" />
      <Page>
        <div className="mb-3 flex gap-3">
          <Btn to="/admin/desk" variant="soft" className="h-11 flex-1 text-sm">Add at desk</Btn>
          <Btn to="/admin/import" variant="soft" className="h-11 flex-1 text-sm">Import</Btn>
        </div>
        {admin ? (
          <Segmented value={tab} onChange={setTab} options={[{ value: "entries", label: "Entries" }, { value: "people", label: "Accounts" }]} />
        ) : (
          <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-soft">You can mark payments and withdraw entries. Player profiles and PINs can only be changed by the admin.</p>
        )}
        <div className="mt-3 space-y-3">
          <input className={inputCls} placeholder={tab === "entries" ? "Search player or society" : "Search name or mobile"} value={q} onChange={(e) => setQ(e.target.value)} />
          {tab === "entries" && (
            <select className={inputCls} value={catId} onChange={(e) => setCatId(e.target.value)} aria-label="Category">
              <option value="all">All categories</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{categoryFullLabel(db, c)}</option>)}
            </select>
          )}
        </div>

        <div className="mt-4">
          {tab === "entries" ? (
            rows.length === 0 ? (
              <Empty title="No entries to show">Entries appear here as players register.</Empty>
            ) : (
              <ul className="space-y-2.5">
                {rows.map(({ r, p, c }) => (
                  <li key={r.id}>
                    <Card>
                      <div className="flex items-start gap-3">
                        <Avatar name={p.name} photo={p.photo} size={44} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold">{p.name}{r.partnerName ? ` & ${r.partnerName}` : ""}</p>
                          <p className="mt-0.5 text-[13px] text-soft">{categoryFullLabel(db, c)}{p.dob ? ` · age ${ageFor(db, p.dob)}` : ""}{p.society ? ` · ${p.society}` : ""}{p.tshirt ? ` · T-shirt ${p.tshirt}` : ""}</p>
                        </div>
                        <Chip tone={r.paid ? "good" : "warn"}>{r.paid ? "Paid" : "Unpaid"}</Chip>
                      </div>
                      {r.paid && (
                        <p className="mt-2 text-[12px] text-muted">
                          {r.receiptNo ? `Receipt ${r.receiptNo}` : "Paid"}{r.paidMode ? ` · ${r.paidMode.toUpperCase()}` : ""}{r.paidRef ? ` · ${r.paidRef}` : ""}{r.refundedAmount ? ` · refunded ${formatMoney(r.refundedAmount)}${r.refundNote ? ` (${r.refundNote})` : ""}` : ""}
                        </p>
                      )}
                      <div className="mt-3 flex items-center gap-2">
                        <span className="flex-1 text-sm font-bold">{formatMoney(c.fee)}</span>
                        <button onClick={async () => { const res = await withdraw(r.id); if (!res.ok) alert(res.error); }} className="px-2 text-xs font-bold text-muted underline">Withdraw</button>
                        <Btn variant={r.paid ? "soft" : "primary"} className="h-10 px-4 text-sm" onClick={async () => {
                          if (r.paid) { const res = await recordPayment(r.id, false); if (!res.ok) alert(res.error); }
                          else { setPay({ r, c, mode: "cash", ref: "" }); setError(""); }
                        }}>
                          {r.paid ? "Mark unpaid" : "Mark paid"}
                        </Btn>
                      </div>
                      {r.paid && c.fee > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <DownloadChip onClick={async () => { const m = await import("../../lib/pdf.js"); await m.downloadReceipt(db, r.id); }}>Receipt PDF</DownloadChip>
                          <button className="rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-bold ring-1 ring-hair" onClick={() => { setRefund({ r, c, amount: String(r.refundedAmount || ""), note: r.refundNote || "" }); setError(""); }}>{r.refundedAmount ? "Change refund" : "Refund"}</button>
                        </div>
                      )}
                    </Card>
                  </li>
                ))}
              </ul>
            )
          ) : people.length === 0 ? (
            <Empty title="No player accounts yet">Accounts appear here when people sign up.</Empty>
          ) : (
            <>
            {(db.deletionRequests || []).length > 0 && (
              <section aria-label="Deletion requests" className="mb-4 rounded-2xl border border-hair p-3">
                <p className="text-sm font-bold">Deletion requests ({db.deletionRequests.length})</p>
                <p className="mt-1 text-xs text-soft">Confirm with the person first, by phone, then delete.</p>
                <ul className="mt-3 space-y-2">
                  {db.deletionRequests.map((r) => (
                    <li key={r.id} className="rounded-xl bg-surface p-3">
                      <p className="text-sm font-bold">+91 {r.mobile}{r.name ? ` · ${r.name}` : ""}</p>
                      {r.note && <p className="mt-0.5 text-[13px] text-soft">{r.note}</p>}
                      <div className="mt-2 flex gap-2">
                        <Btn variant="danger" className="h-10 px-4 text-sm" onClick={async () => {
                          if (!window.confirm("Delete this account and its personal data? This cannot be undone.")) return;
                          const x = await processDeletion({ requestId: r.id }); setError(x.ok ? "" : x.error);
                        }}>Delete account</Btn>
                        <Btn variant="soft" className="h-10 px-4 text-sm" onClick={async () => { const x = await processDeletion({ requestId: r.id, dismiss: true }); setError(x.ok ? "" : x.error); }}>Dismiss</Btn>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <ul className="space-y-2.5">
              {people.map((a) => {
                const ps = db.players.filter((p) => p.accountId === a.id);
                return (
                  <li key={a.id}>
                    <Card className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold">{a.name}</p>
                        <p className="mt-0.5 text-[13px] text-soft">+91 {a.mobile} · {ps.length} {ps.length === 1 ? "player" : "players"}</p>
                        {ps.map((p) => (
                          <button key={p.id} onClick={() => { setEdit({ ...p }); setError(""); }} className="mr-2 mt-2 rounded-full bg-surface-2 px-3 py-1 text-xs font-bold">
                            Edit {p.name}
                          </button>
                        ))}
                      </div>
                      <Btn variant="soft" className="h-10 px-4 text-sm" onClick={() => { setPinFor(a); setPin(""); setError(""); }}>Reset PIN</Btn>
                    </Card>
                  </li>
                );
              })}
            </ul>
            </>
          )}
        </div>
      </Page>

      <Sheet open={!!pay} onClose={() => setPay(null)} title="Mark paid">
        {pay && (
          <form onSubmit={async (e) => { e.preventDefault(); const res = await recordPayment(pay.r.id, true, pay.mode, pay.ref); if (!res.ok) return setError(res.error); setPay(null); setError(""); }} className="space-y-4">
            <p className="text-sm text-soft">{formatMoney(pay.c.fee)} for {pay.c.name}. A receipt number is created.</p>
            <Field label="Paid by">
              <select className={inputCls} value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })}>
                <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="other">Other</option>
              </select>
            </Field>
            <Field label="Reference" hint="Optional: UPI transaction id or note"><input className={inputCls} value={pay.ref} maxLength={60} onChange={(e) => setPay({ ...pay, ref: e.target.value })} /></Field>
            <ErrorText>{error}</ErrorText>
            <Btn type="submit" className="w-full">Mark paid</Btn>
          </form>
        )}
      </Sheet>

      <Sheet open={!!refund} onClose={() => setRefund(null)} title="Refund">
        {refund && (
          <form onSubmit={async (e) => { e.preventDefault(); const res = await refundEntry(refund.r.id, Number(refund.amount || 0), refund.note); if (!res.ok) return setError(res.error); setRefund(null); setError(""); }} className="space-y-4">
            <p className="text-sm text-soft">Record money you gave back. The fee was {formatMoney(refund.c.fee)}. Enter 0 to clear a refund. To remove the player from the draw, withdraw the entry too.</p>
            <Field label="Amount refunded (₹)"><input className={inputCls} inputMode="numeric" value={refund.amount} onChange={(e) => setRefund({ ...refund, amount: e.target.value.replace(/\D/g, "") })} required /></Field>
            <Field label="Reason" hint="Optional"><input className={inputCls} value={refund.note} maxLength={200} onChange={(e) => setRefund({ ...refund, note: e.target.value })} /></Field>
            <ErrorText>{error}</ErrorText>
            <Btn type="submit" className="w-full">Save refund</Btn>
          </form>
        )}
      </Sheet>

      <Sheet open={!!edit} onClose={() => setEdit(null)} title="Edit player">
        {edit && (
          <form
            onSubmit={async (e) => { e.preventDefault(); const res = await adminSavePlayer(edit.id, edit); if (!res.ok) return setError(res.error); setEdit(null); setError(""); }}
            className="space-y-4"
          >
            <Field label="Full name"><input className={inputCls} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required /></Field>
            <Field label="Date of birth"><input className={inputCls} type="date" value={edit.dob} onChange={(e) => setEdit({ ...edit, dob: e.target.value })} required /></Field>
            <Field label="Gender">
              <select className={inputCls} value={edit.gender} onChange={(e) => setEdit({ ...edit, gender: e.target.value })} required>
                <option value="M">Male</option>
                <option value="F">Female</option>
              </select>
            </Field>
            <Field label="Society"><input className={inputCls} value={edit.society || ""} onChange={(e) => setEdit({ ...edit, society: e.target.value })} /></Field>
            <ErrorText>{error}</ErrorText>
            <Btn type="submit" className="w-full">Save player</Btn>
            <Btn variant="danger" className="w-full" onClick={async () => { const res = await adminRemovePlayer(edit.id); if (!res.ok) return setError(res.error); setEdit(null); setError(""); }}>Remove player</Btn>
          </form>
        )}
      </Sheet>

      <Sheet open={!!pinFor} onClose={() => setPinFor(null)} title="Reset PIN">
        {pinFor && (
          <form onSubmit={savePin} className="space-y-4">
            <p className="text-sm text-soft">Set a new PIN for <b className="text-ink">{pinFor.name}</b>. Tell them the new PIN in person or by phone.</p>
            <Field label="New PIN" hint="4 to 6 digits">
              <input className={inputCls} inputMode="numeric" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} required />
            </Field>
            <ErrorText>{error}</ErrorText>
            <Btn type="submit" className="w-full">Save new PIN</Btn>
          </form>
        )}
      </Sheet>
    </>
  );
}
