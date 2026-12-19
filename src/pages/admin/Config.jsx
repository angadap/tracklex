import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useDb, saveConfig, saveSponsor, tournamentsOf } from "../../lib/db.js";
import { CONTACT_EMAIL } from "../../data/contact.js";
import { TopBar, Page, Field, Btn, Card, Chip, ErrorText, SectionTitle, Empty, inputCls } from "../../components/ui.jsx";

async function shrink(file, max = 360) {
  const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/png").length < 150000 ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.8);
}

// Event name, contact details, payment note, society list and sponsors (admin only).
export default function Config() {
  const db = useDb();
  const cfg = db.config || {};
  const [f, setF] = useState({ orgName: cfg.orgName || "", contactEmail: cfg.contactEmail || "", contactPhone: cfg.contactPhone || "", paymentNote: cfg.paymentNote || "" });
  const [soc, setSoc] = useState(cfg.societies || []);
  const [newSoc, setNewSoc] = useState("");
  const [msg, setMsg] = useState({ error: "", ok: "" });
  const [sp, setSp] = useState(null);
  const [spErr, setSpErr] = useState("");

  async function save(e) {
    e.preventDefault();
    for (const k of ["orgName", "contactEmail", "contactPhone", "paymentNote"]) {
      const r = await saveConfig(k, f[k]);
      if (!r.ok) return setMsg({ error: r.error, ok: "" });
    }
    setMsg({ error: "", ok: "Saved." });
  }
  async function saveSoc(list) {
    const r = await saveConfig("societies", list);
    if (!r.ok) return setMsg({ error: r.error, ok: "" });
    setSoc([...new Set(list.map((x) => x.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)));
    setMsg({ error: "", ok: "" });
  }
  async function pickLogo(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try { setSp({ ...sp, image: await shrink(file) }); } catch { setSpErr("That image could not be read."); }
  }
  async function saveSp(e) {
    e.preventDefault();
    const r = await saveSponsor(sp);
    if (!r.ok) return setSpErr(r.error);
    setSp(null); setSpErr("");
  }
  const tours = tournamentsOf(db, "table-tennis");

  return (
    <>
      <TopBar title="App settings" back="/admin" backLabel="Dashboard" sub="Names, contacts, societies, sponsors" />
      <Page>
        <form onSubmit={save} className="space-y-4">
          <Field label="Organisation or event name" hint="Printed on certificates and receipts"><input className={inputCls} value={f.orgName} placeholder="Warje Olympics" onChange={(e) => setF({ ...f, orgName: e.target.value })} /></Field>
          <Field label="Contact email" hint={`Shown on the privacy page. Leave empty to use ${CONTACT_EMAIL}.`}><input className={inputCls} type="email" value={f.contactEmail} onChange={(e) => setF({ ...f, contactEmail: e.target.value })} /></Field>
          <Field label="Contact phone"><input className={inputCls} inputMode="tel" value={f.contactPhone} onChange={(e) => setF({ ...f, contactPhone: e.target.value })} /></Field>
          <Field label="How to pay" hint="Shown to players who owe a fee, for example your UPI id or desk timings"><textarea className={`${inputCls} h-20 py-3`} value={f.paymentNote} onChange={(e) => setF({ ...f, paymentNote: e.target.value })} /></Field>
          <ErrorText>{msg.error}</ErrorText>
          {msg.ok && <p role="status" className="rounded-xl bg-good-bg px-4 py-3 text-sm font-semibold text-live">{msg.ok}</p>}
          <Btn type="submit" className="w-full">Save settings</Btn>
        </form>

        <SectionTitle>Societies</SectionTitle>
        <p className="mb-3 text-sm text-soft">Players pick their society from this list (they can still type another).</p>
        <div className="flex gap-2">
          <input className={inputCls} aria-label="New society" value={newSoc} placeholder="Add a society" onChange={(e) => setNewSoc(e.target.value)} />
          <Btn variant="soft" className="shrink-0" disabled={!newSoc.trim()} onClick={() => { saveSoc([...soc, newSoc.trim()]); setNewSoc(""); }}>Add</Btn>
        </div>
        <ul className="mt-3 flex flex-wrap gap-2">
          {soc.map((s) => (
            <li key={s} className="inline-flex items-center gap-1.5 rounded-full bg-surface py-1.5 pl-3.5 pr-2 text-sm font-bold">
              {s}<button aria-label={`Remove ${s}`} onClick={() => saveSoc(soc.filter((x) => x !== s))} className="grid h-6 w-6 place-items-center rounded-full bg-surface-2"><Trash2 size={12} aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
        {soc.length === 0 && <p className="mt-2 text-sm text-muted">No societies added yet.</p>}

        <SectionTitle right={<button className="text-sm font-bold underline" onClick={() => { setSp({ id: null, tournamentId: "", name: "", link: "", image: "", active: true }); setSpErr(""); }}>Add sponsor</button>}>Sponsors</SectionTitle>
        {(db.sponsors || []).length === 0 ? <Empty title="No sponsors yet">Sponsor logos appear on Home and on tournament pages.</Empty> : (
          <ul className="space-y-2.5">
            {db.sponsors.map((x) => (
              <li key={x.id}><Card className="flex items-center gap-3">
                {x.image ? <img src={x.image} alt="" className="h-10 w-14 object-contain" /> : <span className="grid h-10 w-14 place-items-center rounded-lg bg-surface-2 text-xs font-bold">Text</span>}
                <div className="min-w-0 flex-1"><p className="truncate font-bold">{x.name}</p><p className="truncate text-[12px] text-muted">{x.tournamentId ? tours.find((t) => t.id === x.tournamentId)?.name : "All pages"}</p></div>
                <Chip tone={x.active ? "good" : "neutral"}>{x.active ? "Showing" : "Hidden"}</Chip>
                <button className="text-xs font-bold underline" onClick={() => { setSp({ ...x }); setSpErr(""); }}>Edit</button>
              </Card></li>
            ))}
          </ul>
        )}

        {sp && (
          <form onSubmit={saveSp} className="mt-4 space-y-4 rounded-2xl bg-surface p-4" aria-label="Sponsor">
            <Field label="Sponsor name"><input className={inputCls} value={sp.name} onChange={(e) => setSp({ ...sp, name: e.target.value })} required /></Field>
            <Field label="Website link" hint="Optional, starts with https://"><input className={inputCls} value={sp.link} onChange={(e) => setSp({ ...sp, link: e.target.value })} /></Field>
            <Field label="Show on"><select className={inputCls} value={sp.tournamentId || ""} onChange={(e) => setSp({ ...sp, tournamentId: e.target.value || null })}><option value="">All pages</option>{tours.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
            <div>
              <span className="mb-1.5 block text-xs font-bold uppercase tracking-[0.12em] text-muted">Logo</span>
              {sp.image && <img src={sp.image} alt="Logo preview" className="mb-2 max-h-16" />}
              <input type="file" accept="image/*" aria-label="Logo file" onChange={pickLogo} className="text-sm" />
            </div>
            <label className="flex items-center gap-3 font-bold"><input type="checkbox" className="h-5 w-5 accent-[#0F5C47]" checked={sp.active} onChange={(e) => setSp({ ...sp, active: e.target.checked })} /> Show to players</label>
            <ErrorText>{spErr}</ErrorText>
            <div className="flex gap-2"><Btn type="submit" className="flex-1">Save sponsor</Btn><Btn variant="soft" onClick={() => setSp(null)}>Cancel</Btn></div>
          </form>
        )}
      </Page>
    </>
  );
}
