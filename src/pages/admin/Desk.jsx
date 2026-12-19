import { useState } from "react";
import { Check } from "lucide-react";
import { useDb, can, tournamentsOf, categoriesIn, categoryLabel, formatMoney, staffAddEntry, societyList } from "../../lib/db.js";
import { TopBar, Page, Field, Btn, ErrorText, Card, inputCls, Empty } from "../../components/ui.jsx";

// Register someone at the desk (walk-ins, people without a smartphone). No account is needed for them.
export default function Desk() {
  const db = useDb();
  const tours = tournamentsOf(db, "table-tennis");
  const [tid, setTid] = useState(tours.find((t) => t.regOpen)?.id || tours[0]?.id || "");
  const blank = { categoryId: "", playerId: "", name: "", dob: "", gender: "", society: "", phone: "", partner: "", paid: false, mode: "cash" };
  const [f, setF] = useState(blank);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const cats = categoriesIn(db, tid).filter((c) => c.format !== "team");
  const cat = cats.find((c) => c.id === f.categoryId);
  const known = db.players.filter((p) => p.accountId || true).sort((a, b) => a.name.localeCompare(b.name));
  const societies = [...new Set([...societyList(db), ...db.players.map((p) => p.society).filter(Boolean)])];
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError(""); setSaved(null); setBusy(true);
    const res = await staffAddEntry({ ...f, playerId: f.playerId || null });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setSaved(`${f.playerId ? db.players.find((p) => p.id === f.playerId)?.name : f.name} is entered in ${cat.name}${f.paid ? " and marked paid" : ""}.`);
    setF({ ...blank, categoryId: f.categoryId, mode: f.mode });
  }

  if (!can(db, "table-tennis", "entries")) return <><TopBar title="Add at desk" back="/admin" backLabel="Dashboard" /><Page><Empty title="Not allowed">You need the entries permission.</Empty></Page></>;

  return (
    <>
      <TopBar title="Add at desk" back="/admin" backLabel="Dashboard" sub="Register on someone's behalf" />
      <Page>
        {tours.length === 0 ? <Empty title="No tournaments yet">Create a tournament first.</Empty> : (
          <form onSubmit={submit} className="space-y-4">
            <Field label="Tournament">
              <select className={inputCls} value={tid} onChange={(e) => { setTid(e.target.value); setF({ ...f, categoryId: "" }); }}>
                {tours.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Category">
              <select className={inputCls} value={f.categoryId} onChange={set("categoryId")} required>
                <option value="">Choose a category</option>
                {cats.map((c) => <option key={c.id} value={c.id}>{categoryLabel(c)} · {formatMoney(c.fee)}</option>)}
              </select>
            </Field>
            <Field label="Player already in the app?" hint="Pick from the list, or leave it and fill in the details below.">
              <select className={inputCls} value={f.playerId} onChange={set("playerId")}>
                <option value="">New player (fill in below)</option>
                {known.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.dob}</option>)}
              </select>
            </Field>
            {!f.playerId && (
              <Card className="space-y-4">
                <Field label="Full name"><input className={inputCls} value={f.name} onChange={set("name")} required /></Field>
                <Field label="Date of birth"><input className={inputCls} type="date" max={new Date().toISOString().slice(0, 10)} value={f.dob} onChange={set("dob")} required /></Field>
                <Field label="Gender">
                  <select className={inputCls} value={f.gender} onChange={set("gender")} required><option value="">Choose</option><option value="M">Male</option><option value="F">Female</option></select>
                </Field>
                <Field label="Society"><input className={inputCls} list="desk-soc" value={f.society} onChange={set("society")} /><datalist id="desk-soc">{societies.map((s) => <option key={s} value={s} />)}</datalist></Field>
                <Field label="Mobile number" hint="Optional, so you can reach them"><input className={inputCls} inputMode="numeric" maxLength={10} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, "") })} /></Field>
              </Card>
            )}
            {cat?.format === "doubles" && <Field label="Doubles partner's name"><input className={inputCls} value={f.partner} onChange={set("partner")} required /></Field>}
            <Card className="space-y-3">
              <label className="flex items-center gap-3 font-bold"><input type="checkbox" className="h-5 w-5 accent-[#0F5C47]" checked={f.paid} onChange={set("paid")} /> Fee collected{cat ? ` (${formatMoney(cat.fee)})` : ""}</label>
              {f.paid && (
                <select className={inputCls} aria-label="Paid by" value={f.mode} onChange={set("mode")}>
                  <option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank transfer</option><option value="other">Other</option>
                </select>
              )}
            </Card>
            <ErrorText>{error}</ErrorText>
            {saved && <p role="status" className="flex items-center gap-2 rounded-xl bg-good-bg px-4 py-3 text-sm font-semibold text-live"><Check size={16} aria-hidden="true" /> {saved}</p>}
            <Btn type="submit" className="w-full" disabled={busy}>Enter player</Btn>
          </form>
        )}
      </Page>
    </>
  );
}
