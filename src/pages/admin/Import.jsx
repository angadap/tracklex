import { useState } from "react";
import { Upload, FileDown } from "lucide-react";
import { useDb, can, tournamentsOf, categoriesIn, parseCsv, importRows, toCsv, staffImport } from "../../lib/db.js";
import { downloadText } from "../../lib/download.js";
import { TopBar, Page, Field, Btn, ErrorText, Card, Empty, inputCls } from "../../components/ui.jsx";

// Bring in an old player list: .csv, .xlsx, or text pasted from Excel. First row = column titles.
export default function Import() {
  const db = useDb();
  const tours = tournamentsOf(db, "table-tennis");
  const [tid, setTid] = useState(tours[0]?.id || "");
  const [text, setText] = useState("");
  const [table, setTable] = useState(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  const parsed = table ? importRows(table) : null;
  const catNames = new Set(categoriesIn(db, tid).map((c) => c.name.trim().toLowerCase()));
  const problem = (r) => (!r.name ? "Name is empty" : r.dob === "bad" ? "Date of birth not readable" : !["M", "F"].includes(r.gender) ? "Gender must be M or F" : r.category && !catNames.has(r.category.toLowerCase()) ? `No category "${r.category}"` : "");

  async function pickFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(""); setResult(null);
    try {
      if (/\.xlsx$/i.test(file.name)) {
        const { default: readXlsx } = await import("read-excel-file");
        const rows = await readXlsx(file);
        setTable(rows.map((r) => r.map((c) => (c instanceof Date ? `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, "0")}-${String(c.getDate()).padStart(2, "0")}` : c ?? ""))));
      } else if (/\.xls$/i.test(file.name)) {
        setError("Old .xls files are not supported. In Excel choose Save as, and pick .xlsx or CSV.");
      } else setTable(parseCsv(await file.text()));
    } catch {
      setError("That file could not be read. Save it as .xlsx or CSV and try again.");
    }
  }

  async function run() {
    setBusy(true); setError("");
    const rows = parsed.rows.map((r) => ({ ...r, dob: r.dob === "bad" ? "" : r.dob }));
    const res = await staffImport(tid, rows);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setResult(res.result);
    setTable(null); setText("");
  }
  const template = () => downloadText("Tracklex player import template.csv", toCsv([["Name", "DOB", "Gender", "Society", "Phone", "Category", "Partner", "Paid"], ["Asha Patil", "14/03/1992", "F", "Sunrise Society", "9876543210", "Women singles", "", "yes"]]));

  if (!can(db, "table-tennis", "entries")) return <><TopBar title="Import players" back="/admin" backLabel="Dashboard" /><Page><Empty title="Not allowed">You need the entries permission.</Empty></Page></>;

  const good = parsed ? parsed.rows.filter((r) => !problem(r)).length : 0;
  return (
    <>
      <TopBar title="Import players" back="/admin" backLabel="Dashboard" sub="From Excel or CSV" />
      <Page>
        {tours.length === 0 ? <Empty title="No tournaments yet">Create a tournament first.</Empty> : (
          <div className="space-y-4">
            <Field label="Tournament"><select className={inputCls} value={tid} onChange={(e) => setTid(e.target.value)}>{tours.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
            <Card className="text-sm text-soft">
              <p>Columns: <b className="text-ink">Name, DOB, Gender</b> are needed. Optional: Society, Phone, Category (to enter them), Partner (doubles), Paid (yes). Dates like 14/03/1992 work.</p>
              <button onClick={template} className="mt-2 inline-flex items-center gap-1.5 font-bold text-ink underline"><FileDown size={15} aria-hidden="true" /> Download a template</button>
            </Card>
            <label className="flex h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-hair bg-surface font-bold">
              <Upload size={18} aria-hidden="true" /> Choose a file (.xlsx or .csv)
              <input type="file" accept=".csv,.txt,.tsv,.xlsx" className="sr-only" aria-label="Choose a file" onChange={pickFile} />
            </label>
            <Field label="Or paste rows copied from Excel">
              <textarea className={`${inputCls} h-28 py-3 font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)} placeholder={"Name\tDOB\tGender\nAsha Patil\t14/03/1992\tF"} />
            </Field>
            {text.trim() && !table && <Btn variant="soft" className="w-full" onClick={() => { setTable(parseCsv(text)); setResult(null); }}>Preview pasted rows</Btn>}
            <ErrorText>{error}</ErrorText>

            {parsed && (
              parsed.missing.length ? (
                <p role="alert" className="rounded-xl bg-danger-bg px-4 py-3 text-sm font-semibold text-danger">Missing column{parsed.missing.length > 1 ? "s" : ""}: {parsed.missing.join(", ")}. Check the first row has the column titles.</p>
              ) : (
                <section aria-label="Preview">
                  <p className="font-bold">{parsed.rows.length} rows · {good} ready · {parsed.rows.length - good} with problems</p>
                  <ul className="mt-2 max-h-72 space-y-1.5 overflow-y-auto">
                    {parsed.rows.slice(0, 200).map((r, i) => (
                      <li key={i} className={`rounded-xl px-3 py-2 text-[13px] ${problem(r) ? "bg-danger-bg text-danger" : "bg-surface"}`}>
                        <b>{r.name || "(no name)"}</b> · {r.dob === "bad" ? "?" : r.dob} · {r.gender || "?"}{r.category ? ` · ${r.category}` : ""}
                        {problem(r) && <span className="block text-[12px]">{problem(r)}. This row will be skipped.</span>}
                      </li>
                    ))}
                  </ul>
                  <Btn className="mt-3 w-full" disabled={busy || !good} onClick={run}>Import {good} {good === 1 ? "row" : "rows"}</Btn>
                  <Btn variant="ghost" className="mt-1 w-full" onClick={() => setTable(null)}>Start again</Btn>
                </section>
              )
            )}
            {result && (
              <section role="status" aria-label="Import result" className="rounded-2xl bg-good-bg p-4 text-live">
                <p className="font-bold">Imported: {result.players_created} new players, {result.entries_created} entries.</p>
                {result.skipped.length > 0 && (
                  <>
                    <p className="mt-2 text-sm font-bold">Skipped {result.skipped.length}:</p>
                    <ul className="mt-1 space-y-0.5 text-[13px]">{result.skipped.slice(0, 30).map((s, i) => <li key={i}>Row {s.row}{s.name ? ` (${s.name})` : ""}: {s.reason}</li>)}</ul>
                  </>
                )}
              </section>
            )}
          </div>
        )}
      </Page>
    </>
  );
}
