import { useState } from "react";
import { Download, Award, Database } from "lucide-react";
import { useDb, isAdmin, can, tournamentsOf, categoriesIn, categoryFullLabel, paymentSummary, entryRows, formatMoney, toCsv, entryName, standings, stagesOf, stageHasMatches, dateText, ageFor } from "../../lib/db.js";
import { downloadText } from "../../lib/download.js";
import { TopBar, Page, Card, Field, SectionTitle, Empty, Chip, inputCls } from "../../components/ui.jsx";
import { DownloadChip } from "../../components/extras.jsx";

const MODE = { cash: "Cash", upi: "UPI", bank: "Bank transfer", other: "Other" };

export default function Reports() {
  const db = useDb();
  const admin = isAdmin(db);
  const tours = tournamentsOf(db, "table-tennis");
  const [tid, setTid] = useState(tours[0]?.id || "");
  const tour = tours.find((t) => t.id === tid);
  const seeEntries = can(db, "table-tennis", "entries");
  const sum = tour && seeEntries ? paymentSummary(db, tid) : null;
  const rows = tour && seeEntries ? entryRows(db, tid) : [];
  const owing = rows.filter((x) => !x.reg.paid && x.fee > 0).sort((a, b) => a.name.localeCompare(b.name));
  const cats = tour ? categoriesIn(db, tid) : [];
  const file = (kind) => `${tour.name} ${kind}.csv`;

  const exportEntries = () => downloadText(file("entries"), toCsv([
    ["Category", "Player or team", "Age", "Gender", "Society", "Mobile", "Fee", "Paid", "Paid by", "Reference", "Receipt no", "Refunded", "Entered on"],
    ...rows.map(({ reg, category, player, name, mobile, fee }) => [category.name, name, player?.dob ? ageFor(db, player.dob) : "", player?.gender || "", player?.society || "", mobile, fee, reg.paid ? "Yes" : "No", MODE[reg.paidMode] || "", reg.paidRef || "", reg.receiptNo || "", reg.refundedAmount || "", dateText(reg.createdAt)]),
  ]));
  const exportPayments = () => downloadText(file("payments"), toCsv([
    ["Category", "Entries", "Paid", "Unpaid", "Fee", "Expected", "Collected (after refunds)", "Still due", "Refunded"],
    ...sum.rows.map((r) => [r.category.name, r.entries, r.paidCount, r.dueCount, r.category.fee, r.expected, r.collected, r.due, r.refunded]),
    ["Total", sum.entries, "", "", "", sum.expected, sum.collected, sum.due, sum.refunded],
  ]));
  const exportOwing = () => downloadText(file("unpaid"), toCsv([["Category", "Player or team", "Mobile", "Fee due"], ...owing.map((x) => [x.category.name, x.name, x.mobile, x.fee])]));
  const exportResults = () => {
    const out = [["Category", "Stage", "Group", "Round", "Player 1", "Player 2", "Score", "Winner", "Games", "Result"]];
    for (const c of cats) for (const st of stagesOf(db, c.id)) for (const m of db.matches.filter((x) => x.stageId === st.id)) {
      out.push([c.name, st.name, m.groupNo ? String.fromCharCode(64 + m.groupNo) : "", m.roundLabel, m.p1RegId ? entryName(db, m.p1RegId) : "Bye", m.p2RegId ? entryName(db, m.p2RegId) : "Bye",
        m.status === "done" ? `${m.score1}-${m.score2}` : "", m.winnerRegId ? entryName(db, m.winnerRegId) : "", Array.isArray(m.games) ? m.games.map((g) => g.join("-")).join(" ") : "", m.resultType === "played" ? "" : m.resultType]);
    }
    downloadText(file("results"), toCsv(out));
  };
  const exportStandings = () => {
    const out = [["Category", "Stage", "Group", "Rank", "Player", "Played", "Won", "Lost", "Games won", "Games lost"]];
    for (const c of cats) for (const st of stagesOf(db, c.id).filter((x) => stageHasMatches(db, x.id) && ["round_robin", "swiss"].includes(x.kind))) for (const g of standings(db, st.id))
      for (const r of g.rows) out.push([c.name, st.name, g.group ? String.fromCharCode(64 + g.group) : "", r.rank, entryName(db, r.regId), r.played, r.won, r.lost, r.gf, r.ga]);
    downloadText(file("standings"), toCsv(out));
  };
  const backup = () => {
    const strip = (a) => { const { pinHash, passwordHash, ...rest } = a; return rest; };
    const data = { app: "Tracklex", made: new Date().toISOString(), note: "Backup copy. Keep it somewhere safe: it holds names, dates of birth and mobile numbers.",
      tournaments: db.tournaments, categories: db.categories, stages: db.stages, matches: db.matches, rubbers: db.rubbers, teams: db.teams, teamMembers: db.teamMembers,
      players: db.players.map(({ photo, ...p }) => p), registrations: db.registrations, accounts: db.accounts.map(strip), partnerRequests: db.partnerRequests,
      announcements: db.announcements, sponsors: db.sponsors.map(({ image, ...x }) => x), config: db.config, activity: db.activity };
    downloadText(`Tracklex backup ${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 1), "application/json");
  };

  return (
    <>
      <TopBar title="Reports" back="/admin" backLabel="Dashboard" sub="Payments, exports, certificates" />
      <Page>
        {tours.length === 0 ? <Empty title="No tournaments yet">Reports appear once there is a tournament.</Empty> : (
          <>
            <Field label="Tournament"><select className={inputCls} value={tid} onChange={(e) => setTid(e.target.value)}>{tours.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>

            {sum ? (
              <>
                <SectionTitle>Payments</SectionTitle>
                <div className="grid grid-cols-2 gap-3">
                  {[["Expected", sum.expected], ["Collected", sum.collected], ["Still due", sum.due], ["Refunded", sum.refunded]].map(([l, v]) => (
                    <Card key={l}><p className="font-display text-[34px] font-extrabold italic leading-none tabular-nums">{v ? formatMoney(v) : "₹0"}</p><p className="mt-1.5 text-xs font-bold uppercase tracking-[0.12em] text-muted">{l}</p></Card>
                  ))}
                </div>
                <ul className="mt-3 space-y-2" aria-label="Payments by category">
                  {sum.rows.map((r) => (
                    <li key={r.category.id}><Card className="flex items-center gap-3">
                      <div className="min-w-0 flex-1"><p className="truncate font-bold">{r.category.name}</p><p className="text-[13px] text-soft">{r.entries} entries · {r.paidCount} paid · {r.dueCount} unpaid</p></div>
                      <div className="text-right"><p className="font-bold tabular-nums">{formatMoney(r.collected) === "Free" ? "₹0" : formatMoney(r.collected)}</p>{r.due > 0 && <p className="text-[12px] text-warn">{formatMoney(r.due)} due</p>}</div>
                    </Card></li>
                  ))}
                </ul>

                <SectionTitle right={<Chip tone={owing.length ? "warn" : "good"}>{owing.length}</Chip>}>Who still owes</SectionTitle>
                {owing.length === 0 ? <Empty title="Nobody owes anything">Every entry with a fee is marked paid.</Empty> : (
                  <ul className="space-y-1.5">{owing.slice(0, 60).map((x) => (
                    <li key={x.reg.id} className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2.5 text-sm"><span className="min-w-0 flex-1 truncate font-bold">{x.name}</span><span className="truncate text-soft">{x.category.name}</span><b className="tabular-nums">{formatMoney(x.fee)}</b></li>
                  ))}</ul>
                )}

                <SectionTitle>Download for Excel</SectionTitle>
                <div className="flex flex-wrap gap-2">
                  <DownloadChip onClick={exportEntries}>Entries</DownloadChip>
                  <DownloadChip onClick={exportPayments}>Payments</DownloadChip>
                  <DownloadChip onClick={exportOwing}>Unpaid list</DownloadChip>
                  <DownloadChip onClick={exportResults}>Results</DownloadChip>
                  <DownloadChip onClick={exportStandings}>Standings</DownloadChip>
                </div>
              </>
            ) : <p className="mt-4 rounded-2xl bg-surface px-4 py-3 text-sm text-soft">Payment reports need the entries permission. Ask the admin.</p>}

            <SectionTitle>Certificates (PDF)</SectionTitle>
            {cats.length === 0 ? <Empty title="No categories">Add categories first.</Empty> : (
              <ul className="space-y-2">{cats.map((c) => (
                <li key={c.id}><Card className="flex items-center gap-3">
                  <Award size={18} className="shrink-0 text-muted" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-bold">{categoryFullLabel(db, c)}</span>
                  <DownloadChip onClick={async () => { const m = await import("../../lib/pdf.js"); if (!(await m.downloadCategoryCertificates(db, c.id))) alert("This category has no entries you can see."); }}>All entries</DownloadChip>
                </Card></li>
              ))}</ul>
            )}
            <p className="mt-2 text-xs text-muted">Winners get a Certificate of Achievement; everyone else gets Participation. Names in other scripts may not print.</p>

            {admin && (
              <>
                <SectionTitle>Backup</SectionTitle>
                <Card>
                  <p className="text-sm text-soft">Download a copy of everything in the app as one file. It contains personal details, so store it safely. It is a copy for safekeeping and cannot be loaded back by the app.</p>
                  <button onClick={backup} className="mt-3 inline-flex h-11 items-center gap-2 rounded-full bg-surface-2 px-5 text-sm font-bold ring-1 ring-hair"><Database size={16} aria-hidden="true" /> Download backup</button>
                </Card>
              </>
            )}
          </>
        )}
      </Page>
    </>
  );
}
