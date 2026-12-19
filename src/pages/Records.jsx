import { Link } from "react-router-dom";
import { Trophy } from "lucide-react";
import { useDb, categoriesIn, placingsOf, entryName, dateText } from "../lib/db.js";
import { TopBar, Page, Card, Empty, SectionTitle } from "../components/ui.jsx";

// Past champions by season, from finished categories only.
export default function Records() {
  const db = useDb();
  const seasons = [...new Set(db.tournaments.map((t) => t.season))].sort((a, b) => b - a);
  const blocks = seasons.map((season) => ({
    season,
    tours: db.tournaments.filter((t) => t.season === season).map((t) => ({
      t,
      rows: categoriesIn(db, t.id).map((c) => ({ c, places: placingsOf(db, c.id) })).filter((x) => x.places.length),
    })).filter((x) => x.rows.length),
  })).filter((b) => b.tours.length);
  return (
    <>
      <TopBar title="Hall of fame" back="/" backLabel="Home" sub="Past champions" />
      <Page>
        {blocks.length === 0 ? (
          <Empty title="No champions yet">Winners appear here when a category is finished.</Empty>
        ) : (
          blocks.map((b) => (
            <section key={b.season}>
              <SectionTitle>Season {b.season}</SectionTitle>
              {b.tours.map(({ t, rows }) => (
                <div key={t.id} className="mb-4">
                  <Link to={`/sport/${t.sport}/t/${t.id}`} className="mb-2 block text-sm font-bold underline">{t.name}{t.endsOn ? ` · ${dateText(t.endsOn)}` : ""}</Link>
                  <ul className="space-y-2">
                    {rows.map(({ c, places }) => (
                      <li key={c.id}>
                        <Card>
                          <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-muted">{c.name}</p>
                          <p className="mt-1 flex items-center gap-2 font-bold"><Trophy size={16} className="text-warn" aria-hidden="true" /> {entryName(db, places[0].regId)}</p>
                          {places[1] && <p className="mt-0.5 text-[13px] text-soft">Runner-up: {entryName(db, places[1].regId)}</p>}
                        </Card>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          ))
        )}
      </Page>
    </>
  );
}
