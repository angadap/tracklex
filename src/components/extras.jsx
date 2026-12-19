import { useState } from "react";
import { Award, Download, Megaphone, MapPin, Phone, ScrollText, Medal } from "lucide-react";
import { Card, SectionTitle, Chip } from "./ui.jsx";
import { entryName, placingsOf, placeWord, dateText, myEntries, certificateFor, certificateReady } from "../lib/db.js";

// Notices from the organiser: everyone-notices and notices for this tournament, newest first.
export function Announcements({ db, tournamentId }) {
  const list = (db.announcements || []).filter((a) => !a.archived && (!a.tournamentId || a.tournamentId === tournamentId)).slice(0, 5);
  if (!list.length) return null;
  return (
    <section aria-label="Announcements">
      <SectionTitle>Announcements</SectionTitle>
      <ul className="space-y-2.5">
        {list.map((a) => (
          <li key={a.id}>
            <Card>
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-warn-bg text-warn"><Megaphone size={15} aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <p className="font-bold leading-snug">{a.title}</p>
                  {a.body && <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-soft">{a.body}</p>}
                  <p className="mt-1.5 text-[11px] text-muted">{dateText(a.createdAt)}{a.author ? ` · ${a.author}` : ""}</p>
                </div>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Venue, about, rules and who to call. Nothing is shown if the organiser has not filled it in.
export function TournamentInfo({ tour }) {
  const [rules, setRules] = useState(false);
  if (!tour || !(tour.venue || tour.about || tour.rules || tour.contactName || tour.contactPhone)) return null;
  return (
    <section aria-label="Tournament information">
      <SectionTitle>About this tournament</SectionTitle>
      <Card className="space-y-3 text-sm">
        {tour.about && <p className="whitespace-pre-line leading-relaxed text-soft">{tour.about}</p>}
        {tour.venue && (
          <p className="flex items-start gap-2.5"><MapPin size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" /><span><span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Venue</span><b>{tour.venue}</b></span></p>
        )}
        {(tour.contactName || tour.contactPhone) && (
          <p className="flex items-start gap-2.5">
            <Phone size={16} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
            <span><span className="block text-[11px] font-bold uppercase tracking-[0.12em] text-muted">Contact the organiser</span>
              <b>{tour.contactName}</b>{tour.contactPhone && <> · <a className="underline" href={`tel:${tour.contactPhone}`}>{tour.contactPhone}</a></>}</span>
          </p>
        )}
        {tour.rules && (
          <div>
            <button onClick={() => setRules(!rules)} aria-expanded={rules} className="flex items-center gap-2.5 font-bold"><ScrollText size={16} className="text-muted" aria-hidden="true" /> {rules ? "Hide rules" : "Read the rules"}</button>
            {rules && <p className="mt-2 whitespace-pre-line rounded-xl bg-surface-2 p-3 leading-relaxed text-soft">{tour.rules}</p>}
          </div>
        )}
      </Card>
    </section>
  );
}

export function Sponsors({ db, tournamentId }) {
  const list = (db.sponsors || []).filter((x) => x.active && (!x.tournamentId || x.tournamentId === tournamentId));
  if (!list.length) return null;
  return (
    <section aria-label="Sponsors">
      <SectionTitle>Our sponsors</SectionTitle>
      <ul className="grid grid-cols-2 gap-3">
        {list.map((x) => {
          const body = x.image ? <img src={x.image} alt={x.name} className="max-h-16 max-w-full object-contain" /> : <span className="text-center text-sm font-bold">{x.name}</span>;
          return (
            <li key={x.id} className="grid min-h-20 place-items-center rounded-2xl bg-surface p-3">
              {x.link ? <a href={x.link} target="_blank" rel="noopener noreferrer" aria-label={x.name}>{body}</a> : body}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Final places of a finished category (needs the category to be finished), with a certificate for the player's own entry.
export function FinalPlaces({ db, category }) {
  const places = placingsOf(db, category.id);
  const mine = new Set(myEntries(db).map((r) => r.id));
  if (!places.length) return null;
  return (
    <div className="mb-4 rounded-2xl bg-good-bg px-4 py-3">
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-live"><Medal size={14} aria-hidden="true" /> Final places</p>
      <ol className="mt-2 space-y-1">
        {places.map((p, i) => (
          <li key={`${p.regId}-${i}`} className="flex items-center gap-2 text-sm">
            <span className="w-24 shrink-0 text-[12px] font-bold text-live">{placeWord(p.place)}{p.joint ? " (joint)" : ""}</span>
            <span className="min-w-0 flex-1 truncate font-bold text-ink">{entryName(db, p.regId)}</span>
            {mine.has(p.regId) && <CertButton db={db} regId={p.regId} />}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function CertButton({ db, regId, label = "Certificate" }) {
  const [busy, setBusy] = useState(false);
  if (!certificateReady(db, regId)) return null;
  const go = async () => {
    setBusy(true);
    try { const { downloadCertificate } = await import("../lib/pdf.js"); await downloadCertificate(db, regId); } finally { setBusy(false); }
  };
  return (
    <button onClick={go} disabled={busy} className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-[11px] font-bold text-ink ring-1 ring-hair">
      <Award size={12} aria-hidden="true" /> {busy ? "Preparing" : label}
    </button>
  );
}

export function DownloadChip({ onClick, children }) {
  const [busy, setBusy] = useState(false);
  return (
    <button onClick={async () => { setBusy(true); try { await onClick(); } finally { setBusy(false); } }} disabled={busy} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-bold text-ink ring-1 ring-hair">
      <Download size={12} aria-hidden="true" /> {busy ? "Preparing" : children}
    </button>
  );
}
