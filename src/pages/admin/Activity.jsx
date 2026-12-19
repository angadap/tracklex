import { useDb, dateTimeText } from "../../lib/db.js";
import { TopBar, Page, Empty, Chip } from "../../components/ui.jsx";

const VERB = { insert: "added", update: "changed", delete: "removed", reset_pin: "reset a PIN", wipe: "wiped data" };
const AREA = { registrations: "an entry", players: "a player", categories: "a category", tournaments: "a tournament", stages: "a stage", matches: "a match", app_config: "a setting", announcements: "an announcement", sponsors: "a sponsor", profiles: "an account", teams: "a team", import: "an import", player: "a player", all: "everything" };

// Who changed what (admin only). The newest 300 actions.
export default function Activity() {
  const db = useDb();
  const list = db.activity || [];
  return (
    <>
      <TopBar title="Activity" back="/admin" backLabel="Dashboard" sub="Who changed what" />
      <Page>
        {list.length === 0 ? <Empty title="No activity yet">Changes made by the admin and organisers are recorded here. If this stays empty after changes, the activity log has not been switched on in the database yet.</Empty> : (
          <ul className="space-y-2">
            {list.map((a) => (
              <li key={a.id} className="rounded-2xl bg-surface px-4 py-3">
                <div className="flex items-start gap-2">
                  <p className="min-w-0 flex-1 text-sm"><b>{a.actorName || "Someone"}</b> {VERB[a.action] || a.action} {AREA[a.subject] || a.subject}</p>
                  <Chip>{a.actorRole || "system"}</Chip>
                </div>
                {a.summary && <p className="mt-0.5 break-words text-[13px] text-soft">{a.summary}</p>}
                <p className="mt-1 text-[11px] text-muted">{dateTimeText(a.at)}</p>
              </li>
            ))}
          </ul>
        )}
      </Page>
    </>
  );
}
