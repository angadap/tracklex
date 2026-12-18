# CLAUDE.md — Tracklex (score tracker and tournament organiser)

> Living project file. **Update this file every time the app changes** (new feature, new table, new decision). Add a line to the Changelog at the bottom.

## 1. What this is

**Tracklex** is a mobile-first web app to track scores and organise community tournaments. Its first event is the annual **Warje Olympics** (Pune, held Oct–Mar, organised via the local Nagarsevak). It replaces scattered Excel sheets with one system covering players, sports, results, fees and certificates, season after season (2022 ... 2026 and on).

Owner: Angad (also the organiser and sole coordinator for now).

## 2. Locked decisions

| Area | Decision |
|---|---|
| App name | **Tracklex** (chosen by Angad, 2026-10-19). "Warje Olympics" is the first *event* (season) inside the app, not the app name. Availability on Play Store, domain and trademark has NOT been checked yet. Internal storage key stays `warje.db.v1` so existing browser data is kept. |
| Sports | **Table Tennis is set up first** (fully working). Badminton is listed as "Setup coming soon". More sports are added gradually (Chess, Athletics, Kabaddi, Kho-Kho, Volleyball, Basketball). Cricket is excluded (separate app). |
| Roles | Three roles plus permission levels, see section 6a. **Admin** is the super role (everything, plus player profiles, PINs, season settings and organiser access). **Organiser** access = one sport + a set of permissions (categories and fees, entries and payments, draws, scores). Presets: Full organiser, Registration desk, Scorer, or a custom mix. It can be given to a new organiser account (username + password) or to an existing **player** account, which keeps its mobile + PIN login and players and also gets the tournament console. Organisers never edit player profiles, PINs or settings. **Player** account (parent or adult) manages self + child profiles and registers. Public visitors can read categories and matches. |
| Login | **Two separate logins, each on its own simple screen (one job per screen, no stacked tabs; Angad found the old one jumbled, 2026-12-16).** Players: `/login` with mobile number + self-set 4–6 digit PIN; "New registration" is `/signup`, two short steps (1 name and mobile, 2 PIN and confirm PIN) with a progress trail like the logo's. Admin and organisers: `/staff` with **username + password** (min 8 characters, each changes their own under Change password). Signed-out visits to `/admin` pages go to `/staff`; other protected pages go to `/login`. No SMS OTP (it costs money). Only the admin can reset a player's forgotten PIN. PINs and passwords are stored hashed (SHA-256). |
| App entry | **Page sequence (Angad found the earlier flow messy, 2026-12-17):** signed out, every fresh open starts on the landing page; from there Sign in, New registration, Continue without signing in (guest, lasts one visit only, never remembered) or Admin or organiser sign in. Signed in, the app opens on Home (sports) → Sport (tournaments) → Tournament (categories, matches, Register). Sign out always ends on the landing page. Guests see Home with a Sign in button and a Register link, and a bottom bar of just Home and Sign in. The app opens on the **Tracklex landing page** (logo, headline "From first serve to final score.", an animated table-tennis rally, "Sign in" and "New registration" buttons, small links for "Continue without signing in" and "Admin or organiser sign in", and a scoreboard of the current tournament built from real data only), Angad 2026-12-16. Angad found the first version too common, so keep it distinctive. "Continue without signing in" gives read-only browsing (categories, matches). Registering, profile and organiser pages need an account; opening one of those while signed out goes to the sign-in screen. |
| Kids | No separate account. A parent account holds self and child players. |
| Categories | Age and gender categories are **fully configurable** by the organiser: name, gender (men/women/mixed), format (singles/doubles), min and max age (inclusive), fee. **Age is always counted on today's date** (Angad, 2026-10-23), not a fixed cutoff. Never hard-code categories. |
| Fees | Set per category by the organiser. **Payment is manual**: players pay the organiser directly, the organiser marks entries paid. No payment gateway yet. |
| Society standings | **Not required on the home page** (Angad, 2026-10-18). Society is still stored on each player. Medal points and a leaderboard are parked. |
| Certificates | Basic regular format later. Not built yet. |
| Monetization | Cut of participation fees, sponsor banners, possibly society subscriptions. Not built yet. |

## 3. Tech stack

- **Frontend:** React 18 + Vite 6 + Tailwind CSS v4 (`@tailwindcss/vite`), React Router v6, lucide-react, @fontsource (Barlow Condensed, Manrope). No form library; plain controlled forms.
- **Two data modes, picked at start-up by env vars** (`src/lib/db.js`):
  - **live**: `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` set -> Supabase, shared by every phone (`src/lib/remote.js`).
  - **demo**: not set -> browser-only localStorage (`src/lib/local.js`, key `warje.db.v1`, demo admin `admin` / `admin123`). Used for offline tests.
  - Both expose identical async functions; rules and selectors shared by both are in `src/lib/core.js`. Screens only import `db.js`.
- **Database:** Supabase project "Tracklex" (ref `xboufkrnmjyidpquipoj`, `https://xboufkrnmjyidpquipoj.supabase.co`, ap-south-1 Mumbai, org MathsApp). The other project, "Mathelex" (his maths app), must NEVER be touched. See section 3a.
- **Repo:** GitHub `angadap/tracklex` (private, branch main). **Deploy:** Cloudflare Workers static assets (`wrangler.jsonc`: serves `dist`, single-page-app fallback; build `npm run build`, deploy `npx wrangler deploy`). The two Supabase env vars are committed in `.env.production` (publishable key only), so no dashboard variables are needed.

## 3a. Backend (Supabase)

Migrations in `supabase/migrations/`, applied in order (`supabase/schema.sql` is just a pointer):

| File | What | Status |
|---|---|---|
| `0001_tables.sql` | sports, settings, profiles, players, categories, registrations, matches, app_secrets, login_attempts | applied |
| `0002_access.sql` | helper functions (`my_role`, `is_admin`, `can_manage`, ...), `list_entries()`, RLS: clients can only READ; write grants revoked | applied |
| `0004_auth_attempts.sql` | atomic `auth_attempt()` counter, service role only | applied |
| `0005_permissions.sql` | `profiles.perms`, new shape check (players may carry sport + perms), `can_manage`, `has_perm`, `require_perm`, entries-read policy | applied (2026-10-22, via SQL editor) |
| `0006_tournaments.sql` | `tournaments`, `stages`; categories belong to a tournament; matches belong to a stage (`group_no`, `scheduled_at`, nullable player 1 for byes); public read RLS; `stage_standings()` | applied (2026-10-22) |
| `0008_player_extras_and_age.sql` | `players.tshirt`, `players.photo`, `set_player_extras()`, `register_entry` counts age today (Asia/Kolkata) | applied (2026-10-23, via the tool) |
| `0009_best_of_scores.sql` | `stages.best_of` (null, 1, 3, 5, 7) and `stages.game_points` (11, 15, 21); `matches.games` (json `[[p1,p2],...]`) and `matches.result_type` (played, walkover, retired); `save_stage` and `save_score` replaced (new optional arguments), `clear_score` wipes games, `game_ok()` | applied (2026-12-18, via SQL editor)|
| `0010_publish_seeds.sql` | `stages.published`, `registrations.seed`; matches are visible to players only for published stages (RLS `stage_visible`); `publish_stage`, `set_seed`, seeded and society-aware first draw (`draw_order`, `separate_societies`, `seed_slots`); published draws are locked (clear, delete, swap players refused) | applied (2026-12-18, via SQL editor)|
| `0011_teams.sql` | team categories (`categories.format = 'team'`): `teams`, `team_members`, `rubbers`; `registrations.team_id` (a team is an entry, so draws, seeds, standings and publish work unchanged); `stages.tie_format` (bo3, bo5, bo3s, bo5s); `save_team`, `delete_team`, `save_rubber`, `tie_rubbers`; `list_entries` shows team names; players cannot enter a team category | applied (2026-12-18, via SQL editor)|
| `0012_swiss_double_third.sql` | new stage kinds `swiss` (fixed number of rounds, pairing by wins then game difference, no rematches, bye counts as a win, round 1 seeds first with societies apart) and `double_elim` (out after 2 defeats, Winners / Losers / Grand final / Decider labels); knockout `third_place` option (match between the semi-final losers); `save_stage` gains `p_rounds`, `p_third_place`; `matches.third_place`, `stages.rounds`; results lock also applies to swiss and double elimination once the next round exists | applied (2026-12-18, via SQL editor)|
| `0013_account_deletion.sql` | `erase_account()` (service role only): deletes a player account's entries and players; players already in matches are kept anonymised ("Deleted player", no name, society, photo, T-shirt, real dob, no account); `players.account_id` nullable, `on delete set null`; `deletion_requests` table (admin read) and `dismiss_deletion_request`. Contains `delete`, so Angad pastes it in the SQL editor | applied (2026-12-18, via SQL editor) |
| `0007_actions.sql` | all write functions (SECURITY DEFINER) that check role, permission and rules: players, entries, `save_tournament`, `save_category`, `save_stage`, `generate_stage`, `save_match`, `set_schedule`, `save_score`, `clear_stage` and more. Friendly errors are shown verbatim in the app | applied (2026-10-22, via SQL editor; the Supabase tool refuses `drop`/`delete`, so future migrations containing them must be pasted by the user) |

`supabase/APPLY_IN_SQL_EDITOR.sql` = 0005 + 0006 + 0007 in one paste (safe to re-run).

- **Writes** go only through those functions; **reads** are plain selects limited by RLS. Public: sports, settings, categories, matches, and `list_entries()` (bracket names only, no dob, mobile or payment). Private: profiles (own or admin), players (own, admin, or organiser of a sport the player is in), registrations (owner or the sport's manager).
- **Sign-in** is the edge function `tlx-auth` (`supabase/functions/tlx-auth/index.ts`, verify_jwt off). Actions: signup, signin, staff-signin, reset-pin, save-organiser, grant-organiser, delete-organiser (also removes only the organiser access of a promoted player), change-password, reset-all-data, bootstrap-admin, delete-account (player, PIN confirmed), request-deletion (public, IP-throttled, same answer for any mobile), process-deletion (admin). The real Auth password is HMAC-SHA256(pepper, ...); the pepper is in table `app_secrets`, so the PIN is never the Auth password and nobody can guess into Supabase Auth directly. Fake emails: `<mobile>@players.tracklex.invalid`, `<username>@staff.tracklex.invalid`.
- **Throttling:** 5 wrong attempts per account then a 15-minute lock; per IP 60 sign-ins per 15 min and 10 sign-ups per hour. Counted before the PIN is checked (atomic), so parallel guesses cannot sneak through.
- **Known limits (prototype grade):** anyone can lock a known account for 15 minutes by guessing; no email recovery (admin resets player PINs; a lost admin password needs the database); no payment gateway.
- **Env vars** (Cloudflare Pages, Settings, Variables): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (the publishable key). Never use the secret/service_role key in the app. See `.env.example`.
- **First admin:** created once by `bootstrap-admin` (username `angad`). Temporary password was given to Angad in chat; change it under Change password at first sign-in.
- **Testing notes:** this sandbox cannot reach supabase.co, so server tests ran through `execute_sql` using `pg_net` (`net.http_post`). Responses expire after ~6 h, tokens last 1 h, requests only fire after the transaction commits. Test data (player Rahul 9876543210, organisers `tt_org`, `tt_org2`, `tt_scorer`) must be wiped with Settings, "Wipe test data" before real use.

## 3b. Automatic deployment

- **Website:** Cloudflare Workers Builds is connected to `angadap/tracklex`, production branch `main`, builds on. Every push to `main` builds (`npm run build`) and deploys (`npx wrangler deploy`).
- **Tests:** `.github/workflows/ci.yml` runs the data and database tests and a build on every push and pull request.
- **Backend:** no Supabase account token is stored anywhere (it would reach every project in the org, including Mathelex; Angad's decision 2026-10-23). Database changes and the `tlx-auth` function are applied by Claude directly through the Supabase tool after local tests; migrations containing `drop`/`delete` are pasted by Angad in the SQL editor. Optional: `.github/workflows/supabase.yml` is a manual (Run workflow) job that applies new migration files with `scripts/apply_migrations.sh` using a `SUPABASE_DB_URL` secret held in a protected GitHub environment named `production` with a required reviewer. It does nothing without that secret.
- Write migrations to be safe to run once, and test them in `tests/sql` first.

## 4. Design system ("Match day")

Dark, immersive pro-sports-app look, chosen by Angad from three mockups. History: dark navy/gold felt childish, light/white felt like a book. Do not go back to either.

- **Palette (tokens in `src/index.css`):** void `#0A0B12` page, surface `#171927` cards and nav, surface-2 `#1F2234` inputs and chips, hair `#232638` borders, soft `#9AA0B8` and muted `#7E86A6` secondary text, live `#4ADE80`. White is primary text and primary buttons (dark text on white pill).
- **Logo (`src/components/Logo.jsx`):** the mark is the ball's own trail, a dotted path with two bounces ending in an orange ball (`#FF8A1F`, the ball colour; used only for the ball and its trail), next to the wordmark TRACKLEX in Barlow Condensed italic. No tile, no gradient. Favicon is `public/favicon.svg`. The wordmark carries screen-reader text "- Tournaments Tracker".
- **Logo link:** the logo on every screen that shows it links to `/`. Signed out, `/` is the landing page; signed in (or guest), it is the main home screen. The sign-in pages are not shown to signed-in people, who are sent home.
- **Sport tiles (`src/components/SportTile.jsx`):** square, sport gradient, faded sport icon in the bottom corner, the sport's flight path drawn as the logo's dotted trail with the ball travelling along it (table tennis: bouncing over a table line, orange ball; badminton: one high arc, white shuttle; still frame for sports not set up or with reduce motion). To add a sport, add it to `src/data/sports.js` and give it a path in `ART`.
- **Landing rally (`src/components/Rally.jsx`):** side view of a table with the ball bouncing across the net and a comet trail (SVG animation). It is the one moving thing on the page; with "reduce motion" on it shows one still moment.
- **Sport colours (`src/data/sports.js`):** Table Tennis blue `#2B2BFF -> #00A6FF`, Badminton pink-orange `#FF2D6F -> #FF9440`. Each new sport gets its own gradient.
- **Type:** Barlow Condensed 800 italic uppercase for big headings and numbers (`font-display`), Manrope for everything else.
- **Components (`src/components/ui.jsx`):** Page, TopBar, Btn (primary / soft / ghost / danger), Field, Chip (neutral / good / warn), Card, SectionTitle, Empty, ErrorText, Segmented, Sheet (bottom sheet dialog). Reuse these; do not restyle per screen.
- **Navigation:** floating pill bottom bar (Home, Register, Profile, plus Admin for the organiser). Only the active tab shows its label.
- **Copy rules:** sentence case, action-named buttons, errors say what to fix, empty states say what happens next. Never show made-up numbers in the app.
- **Quality floor:** works at 390px, visible focus ring, motion respects `prefers-reduced-motion`.

## 5. Folder structure

```
tracklex/
├── CLAUDE.md
├── .env.example                 <- the two env vars for live mode
├── supabase/migrations/         <- 0001..0013 SQL (see 3a)
├── supabase/functions/tlx-auth/ <- sign-in edge function
├── tests/                       <- data-layer, SQL (PGlite) and browser tests, see tests/README.md
├── index.html, vite.config.js, package.json
└── src/
    ├── main.jsx                 <- bootstraps router, seeds demo organiser
    ├── App.jsx                  <- routes + AdminOnly guard
    ├── index.css                <- theme tokens, motion
    ├── lib/db.js                <- picks backend; re-exports core.js
    ├── lib/core.js              <- rules and selectors shared by both backends
    ├── lib/remote.js            <- live Supabase backend
    ├── lib/local.js             <- offline demo backend
    ├── data/sports.js           <- sport list, gradients, ready flag
    ├── components/              <- BottomNav, Logo, Rally, SportTile, SportIcons, MatchRow, CategoryResults, PlayerPhoto, ui
    └── pages/
        ├── Landing.jsx, Home.jsx, SportPage.jsx, Register.jsx, Auth.jsx, Profile.jsx, Placeholder.jsx
        └── admin/ AdminHome, Tournaments, TournamentPage, CategoryPage, Players, Settings (admin), Organisers (admin), Password
```

## 6. Routes and screens

| Path | Who | What |
|---|---|---|
| `/` | signed out | Landing page: logo, headline, animated rally, Sign in, New registration, Continue without signing in, Admin or organiser sign in, and (once a tournament exists) its status, entries and categories. No bottom bar |
| `/` | signed in or guest | Home: logo and profile button, "Pick your game", a greeting for signed-in players, and one **square tile per sport** (gradient, the sport's dotted flight path with the ball, name, real status line: Entries open / N tournaments / No tournaments yet / Setup coming soon), then a dashed "More sports coming" tile. No season or year shown (Angad, 2026-12-16) |
| `/sport/table-tennis` | all | List of the sport's tournaments (dates, categories, entries, open/closed). Admin/organiser also see "Set up tournaments" |
| `/sport/table-tennis/t/:tid` | all | One tournament: categories with fees and entry counts, matches by round, champion. Register button; organiser also sees "Set up" |
| `/sport/badminton` | all | "Setup coming soon" |
| `/sport/table-tennis/register?t=<tournament>` | player | Three numbered steps: 1 choose the tournament (cards, default = first open one or `?t=`), 2 who is playing (first player added is selected by default), 3 choose categories that fit that player's age and gender today (can pick several; partner name for doubles; total fee) |
| `/login`, `/signup`, `/staff` | signed out | `/login` player sign-in; `/signup` player registration in two steps; `/staff` admin and organiser sign-in. Each links to the others. Signed-in users are sent away from these pages (organiser to `/admin`, player to `/`) |
| `/privacy`, `/delete-account` | anyone | Public privacy policy; delete account (signed in: PIN only; signed out: mobile + PIN, or "I can't sign in" request form for the admin). Linked from Landing, Sign in and Profile. Contact email is set in `src/data/contact.js` |
| `/profile` | player | Account, players (add/edit/remove; optional T-shirt size and photo), each player's entries with Paid/Due, withdraw, fees due, sign out |
| `/profile` | organiser | Name and username, open console, change password, sign out |
| `/admin` | admin, organiser (incl. promoted players) | Dashboard; tiles shown only for permissions held;: totals and links. Admin also gets Organisers and Season settings. Everyone gets Change password |
| `/admin/tournaments` | admin, organiser (setup perm) | Tournaments of the organiser's sport(s): name, season, start/end dates, entries open/closed |
| `/admin/tournaments/:tid` | same | The tournament's categories (add/edit/delete, "Add starter set"), edit or delete the tournament |
| `/admin/categories/:cid` | admin, organiser | One category: its stages (add from template or custom, edit, reorder, delete), make matches / next round, add match slots (players, round name, number, date and time), enter or clear results (final games won, or each game's points when the stage is "best of N"; Played / Walkover / Retired), standings, clear stage |
| `/admin/players` | admin, organiser | Entries (search, filter, mark paid/unpaid, withdraw). Admin only: Accounts tab with reset PIN, edit and remove player profiles. Organiser sees a read-only note |
| `/admin/settings` | admin | Data tools: wipe test data (season and cutoff now live on each tournament) (organisers are redirected to `/admin`) |
| `/admin/organisers` | admin | Two ways to add: "From a player" (picks a player account) or "New account" (username + password). Choose a sport and a level (presets or ticks). Edit, or remove (a promoted player stays a player). Username fixed after creation; blank password on edit keeps the old one |
| `/admin/password` | admin, organiser | Change own password |

## 6a. Who can do what

Organiser permissions (`perms`), per sport. Admin has all of them in every sport.

| Permission | Lets them |
|---|---|
| `categories` | create and edit tournaments, categories, fees and stages; add the starter set |
| `entries` | see entries and payment status (and the players in them), mark paid, withdraw entries |
| `draws` | make matches and rounds, add match slots, set dates and times, clear a stage |
| `scores` | enter match results |

| Action | Admin | Organiser with the permission (own sport) | Player |
|---|---|---|---|
| Categories / entries and payments / draws / scores | yes | only what their permissions allow | no |
| Same actions on another sport | yes | **no** | no |
| Edit or remove player profiles, reset PINs | yes | **no** | own profiles only |
| Season settings, wipe test data | yes | no | no |
| Create, edit, remove organisers; make a player an organiser | yes | no | no |
| Change own password | yes | organiser accounts only | n/a (PIN) |
| Register players for events | no | only if a player account | yes |

A scorer sees the dashboard, matches and brackets only; entries and fees are hidden because they would show wrong numbers. Enforced in the database functions (`require_perm`) and in the demo backend, not just hidden in the UI.

## 7. Rules implemented (in `db.js`)

- Eligibility: player's age **today** (India time on the server) within min–max, and category gender matches (mixed accepts all).
- One entry per player per category; doubles needs a partner name; entries close once a category's draw exists.
- Withdraw blocked once the player is in a match. A category with entries cannot be deleted. A player with entries cannot be removed.
- Structure: Sport -> Tournament (per sport per event: name, season, age cutoff, dates, entries open/closed) -> Categories (age/gender groups; players are divided by category) -> Stages (ordered per category) -> Match slots (players, score, date and time; no table or referee).
- Stage kinds: **knockout** (random round 1 with byes, next round from winners; Final / Semi-finals / Quarter-finals / Round N), **round robin** (groups, play once or twice, top N advance), **custom** (slots added by hand). Stages are made from templates and are freely editable. A later stage takes the top `advance` per group of the previous stage (wins, then game difference, games won, then entry id).
- Also **swiss** (fixed rounds, default 3; each round pairs players with similar records, no rematches, a bye counts as a win; best for up to 24 players, larger fields use a greedy pairing) and **double elimination** (a player is out after 2 defeats; Winners, Losers, Grand final and Decider rounds; byes are not defeats). Knockout can add a **third-place match** between the semi-final losers. A stage after a Swiss stage needs all its rounds made first.
- A match cannot end level. Results lock once a later stage has matches (knockout: once the next round exists); clearing a stage also clears later ones. The champion comes only from the last stage (knockout final, or the table leader of a single group).
- Entries close when the tournament's entries are closed or a stage has matches.
- Players have an optional T-shirt size (Kids S/M/L, XS to 3XL) and an optional photo. The app shrinks the photo to about 320px JPEG and stores it on the player row (`players.photo`, visible only to the owner, admin and the sport's entries organiser). Saved by `set_player_extras` right after `save_player`.
- Permissions follow section 6a (UI hides what is not allowed; the server refuses it anyway). Organiser username: 3 to 20 characters of a-z, 0-9, dot, dash, underscore, unique; password at least 8 characters.
- Player accounts and staff accounts are separate: player credentials do not work on the staff tab and the reverse. Staff cannot register players; the Register tab is replaced by Admin / Organiser in their nav.
- After signing in, players return to the page they were trying to open (new registrations go to Profile to add players); organisers go to `/admin`.

## 8. Demo access (demo mode only; live mode has no demo accounts)

Seeded admin: username `admin`, password `admin123` (shown on the staff tab). Change it under Change password straight away. Create organisers from Admin, Organisers. Replace with real organiser accounts when moving to Supabase. Because data is in the browser only, the seeded organiser exists separately in every browser. Real auth also needs server-side rate limiting on failed attempts (not possible in this prototype).

## 9. Run locally

```
npm install
npm run dev      # http://localhost:5173
npm run build    # outputs dist/
```

## 10. Testing done (2026-10-18)

Browser walkthroughs at 390px, no console errors:
- Table Tennis: organiser sets categories and fees, 4 players sign up (one with a child), eligibility by age and gender, doubles partner required, mark paid, random draw, semis, final, champion, tie rejected.
- Login: fresh visit redirects to sign-in; guest browsing works and `/admin` sends guests to the organiser tab; registration checks (PIN mismatch, bad mobile, short PIN, duplicate mobile); wrong PIN and wrong password messages; player and organiser credentials do not cross over; players blocked from `/admin`; organiser password change (short, wrong current, success, old password rejected); admin PIN reset then sign-in with the new PIN; session survives reload.

Roles (2026-10-19): 46 data-layer permission checks (`perm_test`: organiser can run own tournament, cannot edit players, PINs, settings, organisers or another sport's tournament; admin can) and 24 browser checks at 390px (admin creates organiser, organiser nav and dashboard, blocked routes, own password change, admin edits player profile, player blocked from `/admin`), no console errors.

Live sign-in function (2026-10-21, via pg_net): signup and duplicate mobile, player and staff sign-in, bootstrap refused after first admin, anonymous and player callers refused for admin actions, organiser refused for reset-pin, save-organiser, delete-organiser and reset-all-data, organiser creation rules, PIN reset, wrong current password refused, and lockout: 8 simultaneous wrong PINs gave exactly 5 checks and 3 locked. NOT yet tested live: the 0006 write functions (not applied), delete-organiser and reset-all-data as admin, the app against the live database.

## 11. Next steps

1. Set the two env vars on Cloudflare Pages, deploy, then test the live app in a browser (`remote.js` has not run against the live database yet; the sandbox cannot reach supabase.co). The old `settings` table is now unused.
2. Wipe test data (organisers tt_org, tt_org2, tt_scorer) from Admin, Data tools; change the admin password
3. Badminton setup (reuse the Table Tennis screens with a sport parameter)
4. Basic certificates (participation and winner)
5. Records / hall of fame across seasons; medal points and society standings if wanted again

## Changelog

- **2026-10-17 — v0.1.0:** Project scaffolded. Home with sport picker, placeholders.
- **2026-10-17 — v0.2.0:** Redesigned to a light look (rejected as "like a book").
- **2026-10-17 — v0.3.0:** Redesigned to the dark "Match day" look. Fonts bundled with @fontsource.
- **2026-10-18 — v0.4.0:** Removed society standings from Home. Table Tennis fully set up: mobile + PIN accounts, profile with self and child players, registration with age/gender eligibility, doubles partners, manual fee tracking. Organiser console: dashboard totals, configurable categories and fees, players and payments, PIN reset, random knockout draws with byes, score entry, champion, season settings. Added `src/lib/db.js` (localStorage data layer), `supabase/schema.sql` (not applied), shared UI kit. Badminton shows "Setup coming soon".
- **2026-10-18 — v0.5.0:** Login for the whole app. New front-door screen with Player / Organiser tabs. Players: mobile + PIN sign in and a new registration form (name, mobile, PIN, confirm PIN). Organiser: separate username + password login with password change in Settings (replaces the old mobile-based demo organiser, now `admin` / `admin123`). App opens on sign-in; optional read-only guest browsing. Organiser nav and profile are separate from the player's. Data layer: `adminSignIn`, `changeAdminPassword`, `continueAsGuest`; `resetAllData` no longer signs the organiser out.
- **2026-10-19 — v0.6.0:** Admin and organiser are now separate roles. Admin is the super role. Organisers are created by the admin (new Organisers screen), assigned to one sport, and can fully run that sport's tournament (categories, fees, payments, draws, scores) but cannot edit player profiles, reset PINs, change season settings or manage organisers. Admin can now edit and remove player profiles. Staff login tab renamed "Admin / Organiser"; new Change password screen for both (moved out of Settings). Data layer: `isStaff`, `canManage`, `staffSignIn`, `changeStaffPassword`, `saveOrganiser`, `deleteOrganiser`, `adminSavePlayer`, `adminRemovePlayer`. Schema updated for the organiser role.
- **2026-10-19 — v0.6.1:** App renamed **Tracklex**. Warje Olympics stays as the first event name, shown next to the brand on Home and the sign-in screen. Page title, package name and schema header updated.
- **2026-10-19:** Supabase project Tracklex created (empty). No app change.
- **2026-10-21 — v0.7.0:** Live backend. Supabase tables, row-level security (read-only for clients), write functions with role and rule checks (0003, pending apply), throttled sign-in edge function `tlx-auth`, first admin created. App now has two modes (live via env vars, demo otherwise); data layer split into `core.js`, `local.js`, `remote.js`, all actions async. Added `.env.example`. Demo-mode tests: 46 permission checks and 24 browser checks green. Live end-to-end not yet verified (waiting for 0003).
- **2026-10-21 — v0.8.0:** Organiser permission levels (categories, entries, draws, scores; presets Full organiser / Registration desk / Scorer) and "make a player an organiser" (player keeps mobile + PIN login and players, gains the console for one sport). New `0005_permissions.sql`, `0006_actions.sql` (was 0003) with `require_perm`; edge function v3 (`grant-organiser`, perms on organiser accounts). Organisers screen rebuilt; dashboard, routes and Matches page respect permissions. Removed 8 unused old files. Demo-mode tests: 46 + 36 permission checks green.
- **2026-10-22 — v0.9.0:** Tournament structure. Sport -> Tournament -> Categories -> Stages -> Match slots. Admin and organisers with the setup permission create tournaments (season, age cutoff and entries open/closed moved here from season settings), age/gender categories, and stages from templates (knockout, round robin with groups and 1 or 2 legs and N advancing, custom) that can be edited, reordered and chained; match slots hold players, score, round name and date/time. New migrations `0006_tournaments.sql` and `0007_actions.sql` (old 0006_actions replaced; `save_settings`, `generate_round`, `clear_draw` removed). New screens Tournaments, TournamentPage, CategoryPage; removed Categories and Matches screens; public sport page has a tournament picker, stages and tables. Edge function v4 (wipe also clears tournaments). Tests: 166 data-layer rule checks, 95 PGlite database-rule checks, 16 browser checks (390px) green in demo mode; migrations 0005 (part), 0006 and 0007 NOT yet applied live.
- **2026-10-22 — live database updated:** 0005 (rest), 0006 and 0007 applied via the SQL editor. Live rule test (impersonating admin, organiser, scorer, player and anonymous in a rolled-back transaction) all green: anon and scorer refused, other-sport refused, starter categories and stages, entries, closed entries, duplicate entry, knockout through to champion, results lock, round robin (6 matches for 4), schedule, format change refused, clear stage, delete tournament with entries refused, anon cannot read registrations. Supabase advisors: only expected warnings (write functions are SECURITY DEFINER by design and check the caller inside; leaked-password protection is irrelevant because Auth passwords are derived by the sign-in function). Code pushed to GitHub.
- **2026-10-23 — deploy:** Cloudflare build succeeded but had no env vars (would have run in demo mode) and no asset config. Added `wrangler.jsonc` and `.env.production`.
- **2026-10-23 — v0.10.0:** (1) Ages are always counted on today's date (no cutoff date; the field is gone from the tournament form, the column stays unused). (2) Player view of a sport: list of tournaments first, tap one to see its categories and matches (`/sport/:slug/t/:tid`); Register has a tournament picker. (3) Optional T-shirt size and photo (phone camera or gallery) on a player profile; shown on the profile and in the organiser's entries list. New migration `0008_player_extras_and_age.sql`, applied live. (4) App title is "Tracklex - Tournaments Tracker" (sign-in, home, browser tab). Tests: 10 new data checks, 11 new database checks, 13 new browser checks; all suites green. Note: browser tests must run against a demo-mode build (`npx vite build --mode demo --outDir /tmp/demo-dist`) because `.env.production` makes a normal build use the live database.
- **2026-10-23 — v0.10.1:** Register page redesigned as three clear numbered steps (tournament cards, player, categories) with help text; the first player is selected by default and the default tournament is highlighted. 8 new browser checks.
- **2026-10-23 — v0.10.2:** Player profile entries show the tournament name under each category; free categories show a "Free" label instead of "Due Free".
- **2026-12-16 — v0.11.0:** Landing page. The app no longer opens straight on the sign-in form: a signed-out visitor at `/` sees the Tracklex logo with "Sign in" and "New registration" buttons (plus "Continue without signing in" and "Admin or organiser sign in" links). New `src/pages/Landing.jsx` and `src/components/Logo.jsx`; `App.jsx` shows the landing page at `/` when signed out and not a guest, and hides the bottom bar there; the sign-in screen has a Back link to it. Other pages still send signed-out visitors to the sign-in screen. Checked in demo mode at 390px, no console errors.
- **2026-12-16 — v0.12.0:** New look for the landing page and logo (the first version felt too common). New ball-trail logo mark and wordmark (`Logo.jsx`, `public/favicon.svg`, also used in the Home and sign-in headers), animated table-tennis rally hero (`Rally.jsx`), headline "Every rally, on the record.", and a scoreboard of the current tournament (name, entries open or closed, entries so far, categories) from real data, hidden until a tournament exists. Buttons sit above the scoreboard so they stay on screen. All existing tests green; checked at 390px with and without data and with reduced motion, no console errors.
- **2026-12-16 — v0.13.0:** New landing headline "From first serve to final score." Sign-in and registration redesigned to be simple: three screens instead of two stacked tabs (`/login` for players, `/signup` as a two-step registration with a trail-dot progress indicator, `/staff` for admin and organisers), larger fields, a centred PIN field, friendly in-app messages on step 1. Signed-out visits to `/admin` pages now go to `/staff`. The staff browser test now opens `/staff`. All suites green (data, database, browser) plus a 16-check walkthrough of the new screens at 390px, no console errors.
- **2026-12-16 — v0.14.0:** The Tracklex logo is now a link to the home page everywhere (landing page when signed out, main home screen when signed in). Home screen no longer shows the season or year; it shows "Pick your game" and one square tile per sport with its flight-path art and a real status line, plus a "More sports coming" tile (`SportTile.jsx`, `Home.jsx`). All suites green plus a 12-check walkthrough of the home screen and logo links at 390px and 360px, with and without data, with reduced motion; no console errors.
- **2026-12-17 — v0.15.0:** Fixed the front-door sequence. "Continue without signing in" used to be remembered forever on the phone, which skipped the landing page for good and left the guest home with no way to Sign in or Register. Now guest browsing lasts one visit (sessionStorage; the old stored flag is cleared), so opening the app always starts on the landing page. Guest home shows a Sign in button and a Register link; the guest bottom bar is Home and Sign in. Signing out (player or staff) now ends on the landing page instead of a sign-in form. The offline demo backend follows the same rule. New 15-check journey walkthrough (signed out, guest, player, staff) plus all earlier suites green; no console errors.
- **2026-12-17 — v0.16.0:** Matches, step 1: game-by-game scores. A stage can now be set to "best of 1, 3, 5 or 7" with games to 11, 15 or 21. The score sheet then shows one row per game; the database (and the demo backend) check every game (first to the target, won by 2 clear points, 13-9 or 11-10 refused), stop at the games needed, work out games won and the winner, and keep the points (`matches.games`). Standings still use games won, so nothing else changed. Results can also be a **walkover** (win with 0 games played) or **retired** (games so far kept, an unfinished game counts for nobody, the organiser picks the winner). Stages without best-of behave exactly as before (final games won only, plus walkover/retired). The best-of setting cannot change once the stage has matches. Match rows and the public page show the per-game points and "Walkover" / "Retired". Shared rules live in `core.js` (`gameOk`, `scoreFromGames`) and in the SQL function `save_score`, which mirror each other. New migration `0009_best_of_scores.sql` (written and tested locally; NOT yet applied live). Tests: 32 new data checks (`tests/data/bestof_test.mjs`), 40 new database checks, 15 new browser checks (`tests/browser/e2e_best_of.py`); every earlier suite still green. Planned next: step 2 publish/lock + seeding, step 3 team events, step 4 Swiss / double elimination / third place.
- **2026-12-17 — v0.17.0:** Matches, step 2: publish and lock, seeds, society-aware draw. A newly made draw is a **draft**, hidden from players (guests and signed-in players) until the organiser presses **Publish to players**; staff of the sport always see it. A published draw is **locked**: it cannot be cleared, a match cannot be deleted and players cannot be swapped until it is unpublished; results can still be entered and later rounds appear by themselves. Existing draws were published automatically. **Seeds**: before the draw, the category page lists entries with a seed box (1 = strongest, unique, frozen once the draw exists). A seeded knockout uses a standard bracket (1 and 2 on opposite halves, byes to top seeds); round-robin groups take seeds first, so they are spread across groups. In a knockout's first round players from the same society (when filled in) are kept apart where possible (swap pass; round robin groups are not society-balanced). New migration `0010_publish_seeds.sql` (NOT yet applied live). Tests: 28 data checks (`publish_test.mjs`), 25 database checks, 10 browser checks (`e2e_publish.py`); earlier suites green.
- **2026-12-17 — v0.18.0:** Matches, step 3: team events. A category can be **Team** (societies as teams). The organiser (entries permission) adds each team with a name, society and members; a team is one entry, so draws, seeds, society separation, round robin, knockout, standings and publish work as for players. Players cannot enter a team category themselves. A stage of a team category has a **team match format**: best of 3 rubbers (2 singles + doubles), best of 5 (4 singles + doubles), best of 3 singles, best of 5 singles; each rubber can also be scored game by game (best-of setting = games per rubber, winner must have exactly the games needed). The score sheet shows one box set per rubber (players, games won); the tie ends the moment a team has won most rubbers and its score is rubbers won. A rubber can be corrected until a later round/stage exists; clearing a result clears its rubbers; walkover works (2-0 or 3-0 in rubbers). Rubber players are free text (member names suggested). Not built: shuffling individual players into teams, per-rubber player eligibility rules. New migration `0011_teams.sql` (NOT yet applied live). Tests: 39 data checks (`teams_test.mjs`), 44 database checks, 15 browser checks (`e2e_teams.py`); earlier suites green.
- **2026-12-17 — v0.19.0:** Matches, step 4: Swiss, double elimination and third-place match. See migration table and section 7. Simplified: double elimination pairs players by number of defeats each round (not a fixed bracket shape); Swiss with more than 24 players pairs greedily and may repeat an opponent. Migration `0012_swiss_double_third.sql` (NOT yet applied live). Tests: 39 data checks (`formats_test.mjs`), 38 new database checks (253 total), 11 browser checks (`e2e_formats.py`); earlier suites green.
- **2026-12-17 — v0.20.0:** Easier match setup. A category with no stages now shows **How should this category be played?** with one-tap choices (knockout random draw, knockout where you pick who plays whom, round robin, groups then knockout); matches are made at once. New **Pick players by hand** screen (`src/components/ManualDraw.jsx`, also a button on any knockout/Swiss/custom stage without matches): unplaced players as chips, drag onto a match slot (touch or mouse) or tap a player then tap a slot, Shuffle the rest, Add match, Reset; a half-filled match is a bye. Fixed the Seeds list, where the seed box stretched over the row and hid the player's name. No database change. Tests: `tests/browser/e2e_manual.py` (8 checks); all suites green.
- **2026-12-18 — v0.21.0:** Match screen redesign (no new migration, UI only). (1) The category page no longer shows the **Seeds** list; the players list and write-up block are gone (`set_seed` stays in the database, unused by the screen). **Rankings** now sit below the matches: group tables, Swiss and round-robin tables, and the final places of a finished knockout (champion, runner-up, third or joint third). (2) **Groups**: the setup tile *Groups, then knockout* opens a sheet with players per group (stepper), an optional knockout afterwards, and **Top 1 to Top 4 go through** (limited to the smallest group minus one), plus a live preview of Group A, B, C with the qualifying dots. Group sizes are as even as possible (`groupPlan`, `maxAdvance`, `qualifierCount` in `src/lib/core.js`). (3) **Simpler page**: a dotted stage trail (Group stage, Knockout, Champion; orange ball on the stage in play), one stage at a time, a progress bar, a single **Next step** card (Make matches, Publish to players, Make next round, Start Knockout), matches shown one group or round at a time as chips, compact match cards with a **Score** tag and an *Up next* marker, and all secondary actions (edit stage, add match slot, unpublish, move stage, clear) in an **Options** sheet. Setup tiles also hold the scoring choice (final score, best of 3, best of 5) and a *More formats* link for Swiss, double elimination and third-place match. New files: `src/components/match/` (StageTrail, SetupPicker, MatchList, Rankings); helpers `stageState`, `isFreshCategory`, `knockoutPlacings` in core.js; new test `tests/data/groups_test.mjs`; browser tests updated to the new flow.
- **2026-12-18 — v0.22.0:** Google Play readiness, part 1: account deletion and privacy policy. Player can delete their own account (Profile or public `/delete-account`, PIN confirmed); people who cannot sign in leave a request that the admin sees under Players, Accounts, Deletion requests (confirm by phone, then Delete or Dismiss). Data erased, except players already in matches who stay as anonymised "Deleted player". Public `/privacy` page. Admin/organiser accounts are removed by the admin only. New migration `0013_account_deletion.sql` and edge function actions `delete-account`, `request-deletion`, `process-deletion` (migration applied and function deployed as version 5, 2026-12-18). Tests: 21 data checks (`deletion_test.mjs`), 15 new database checks (267 total), 15 browser checks (`e2e_deletion.py`); earlier suites green. Contact email (mathelex@zohomail.in) is set in `src/data/contact.js`.
