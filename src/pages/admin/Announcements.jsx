import { useState } from "react";
import { Megaphone } from "lucide-react";
import { useDb, isAdmin, canManage, tournamentsOf, postAnnouncement, archiveAnnouncement, dateText } from "../../lib/db.js";
import { TopBar, Page, Field, Btn, Card, Chip, Empty, ErrorText, SectionTitle, inputCls } from "../../components/ui.jsx";

// Notices shown on Home (to everyone) or on one tournament's page.
export default function Announcements() {
  const db = useDb();
  const admin = isAdmin(db);
  const tours = tournamentsOf(db, "table-tennis").filter((t) => canManage(db, t.sport));
  const [f, setF] = useState({ tournamentId: admin ? "" : tours[0]?.id || "", title: "", body: "" });
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const list = (db.announcements || []).filter((a) => (a.tournamentId ? tours.some((t) => t.id === a.tournamentId) : admin));

  async function post(e) {
    e.preventDefault();
    setError(""); setSent(false);
    const res = await postAnnouncement({ tournamentId: f.tournamentId || null, title: f.title, body: f.body });
    if (!res.ok) return setError(res.error);
    setSent(true);
    setF({ ...f, title: "", body: "" });
  }
  return (
    <>
      <TopBar title="Announcements" back="/admin" backLabel="Dashboard" sub="Tell all players" />
      <Page>
        <form onSubmit={post} className="space-y-4">
          <Field label="Show to">
            <select className={inputCls} value={f.tournamentId} onChange={(e) => setF({ ...f, tournamentId: e.target.value })}>
              {admin && <option value="">Everyone (Home page)</option>}
              {tours.map((t) => <option key={t.id} value={t.id}>Players of {t.name}</option>)}
            </select>
          </Field>
          <Field label="Title"><input className={inputCls} value={f.title} maxLength={120} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Matches start at 9 am on Saturday" required /></Field>
          <Field label="Details" hint="Optional"><textarea className={`${inputCls} h-24 py-3`} value={f.body} maxLength={1500} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
          <ErrorText>{error}</ErrorText>
          {sent && <p role="status" className="rounded-xl bg-good-bg px-4 py-3 text-sm font-semibold text-live">Posted. Players see it on Home and the tournament page.</p>}
          <Btn type="submit" className="w-full"><Megaphone size={17} aria-hidden="true" /> Post announcement</Btn>
        </form>
        <SectionTitle>Posted</SectionTitle>
        {list.length === 0 ? <Empty title="Nothing posted yet">Announcements you post appear here.</Empty> : (
          <ul className="space-y-2.5">{list.map((a) => (
            <li key={a.id}><Card>
              <div className="flex items-start gap-2"><p className="min-w-0 flex-1 font-bold">{a.title}</p><Chip tone={a.archived ? "neutral" : "good"}>{a.archived ? "Hidden" : "Visible"}</Chip></div>
              {a.body && <p className="mt-1 whitespace-pre-line text-sm text-soft">{a.body}</p>}
              <p className="mt-1.5 text-[12px] text-muted">{a.tournamentId ? db.tournaments.find((t) => t.id === a.tournamentId)?.name : "Everyone"} · {dateText(a.createdAt)}</p>
              <button className="mt-2 text-xs font-bold underline" onClick={async () => { const r = await archiveAnnouncement(a.id, !a.archived); if (!r.ok) setError(r.error); }}>{a.archived ? "Show again" : "Hide from players"}</button>
            </Card></li>
          ))}</ul>
        )}
      </Page>
    </>
  );
}
