// LIVE backend: Supabase. Same functions as local.js, so screens do not know which one is running.
//   * Reading: plain selects. Row-level security decides what each person can see (supabase/migrations/0002).
//   * Tournament and player changes: database functions (supabase/migrations/0003) that check the caller's role and the rules.
//   * Sign-in, PIN reset, organisers, passwords: the `tlx-auth` edge function (supabase/functions/tlx-auth).
import { useSyncExternalStore } from "react";
import { createClient } from "@supabase/supabase-js";
import { ok, fail } from "./core.js";

const URL = import.meta.env?.VITE_SUPABASE_URL;
const KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY;

const sb =
  URL && KEY
    ? createClient(URL, KEY, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "tracklex.auth" },
      })
    : null;

// Guest browsing lasts one visit only (sessionStorage), so opening the app again always starts on the welcome screen.
// Older versions remembered the choice forever in localStorage; that stale flag is cleared here.
const GUEST_KEY = "tracklex.guest";
const readGuest = () => {
  try {
    localStorage.removeItem(GUEST_KEY);
    return sessionStorage.getItem(GUEST_KEY) === "1";
  } catch {
    return false;
  }
};
const writeGuest = (v) => {
  try {
    v ? sessionStorage.setItem(GUEST_KEY, "1") : sessionStorage.removeItem(GUEST_KEY);
  } catch {
    /* storage blocked */
  }
};

const empty = () => ({
  accounts: [], players: [], tournaments: [], categories: [], stages: [], registrations: [], matches: [], entries: [], teams: [], teamMembers: [], rubbers: [], deletionRequests: [],
  config: {}, announcements: [], sponsors: [], partnerRequests: [], activity: [],
  session: null, guest: false, error: "",
});

let state = empty();
const listeners = new Set();
function commit(patch) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export const getState = () => state;
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useDb = () => useSyncExternalStore(subscribe, getState);

// ---------- errors ----------
const NET = "Could not reach the server. Check your connection and try again.";
function why(e) {
  const m = e?.message || "";
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(m)) return NET;
  return m || "Something went wrong. Try again.";
}
const isAuthExpired = (e) => e?.code === "PGRST301" || e?.code === "PGRST303" || /jwt|token/i.test(e?.message || "");

// ---------- reading ----------
// PostgREST returns at most 1000 rows per request, so read in pages.
async function fetchAll(build) {
  const rows = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const { data, error } = await build().range(from, from + size - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) break;
  }
  return rows;
}

const mapTournament = (r) => ({
  id: r.id, sport: r.sport, name: r.name, season: r.season, ageCutoff: r.age_cutoff, startsOn: r.starts_on, endsOn: r.ends_on,
  regOpen: r.reg_open, createdAt: r.created_at,
  venue: r.venue || "", about: r.about || "", rules: r.rules || "", contactName: r.contact_name || "", contactPhone: r.contact_phone || "",
});
const mapCategory = (r) => ({ id: r.id, tournamentId: r.tournament_id, sport: r.sport, name: r.name, gender: r.gender, format: r.format, minAge: r.min_age, maxAge: r.max_age, fee: r.fee });
const mapStage = (r) => ({ id: r.id, categoryId: r.category_id, seq: r.seq, name: r.name, kind: r.kind, groups: r.groups, legs: r.legs, advance: r.advance, bestOf: r.best_of ?? null, gamePoints: r.game_points ?? 11, tieFormat: r.tie_format ?? null, rounds: r.rounds ?? null, thirdPlace: !!r.third_place, published: !!r.published });
const mapMatch = (r) => ({
  id: r.id, categoryId: r.category_id, stageId: r.stage_id, groupNo: r.group_no, scheduledAt: r.scheduled_at,
  round: r.round, roundLabel: r.round_label, seq: r.seq,
  p1RegId: r.p1_reg_id, p2RegId: r.p2_reg_id, score1: r.score1, score2: r.score2,
  winnerRegId: r.winner_reg_id, status: r.status, bye: r.bye, thirdPlace: !!r.third_place, note: r.note, games: r.games ?? null, resultType: r.result_type || "played",
});
const mapPlayer = (r) => ({ id: r.id, accountId: r.account_id, name: r.name, dob: r.dob, gender: r.gender, society: r.society, relation: r.relation, tshirt: r.tshirt || "", photo: r.photo || "", phone: r.phone || "" });
const mapReg = (r) => ({ id: r.id, playerId: r.player_id, categoryId: r.category_id, teamId: r.team_id ?? null, partnerName: r.partner_name, seed: r.seed ?? null, paid: r.paid, paidAt: r.paid_at, createdAt: r.created_at,
  partnerPlayerId: r.partner_player_id ?? null, paidMode: r.paid_mode || "", paidRef: r.paid_ref || "", receiptNo: r.receipt_no || "", refundedAmount: r.refunded_amount || 0, refundedAt: r.refunded_at || null, refundNote: r.refund_note || "" });
const mapAccount = (r) => ({ id: r.id, name: r.name, mobile: r.mobile, username: r.username, sport: r.sport, role: r.role, perms: r.perms || [] });

// Newer tables: if the database has not been updated yet, the app still works without them.
async function softAll(build) {
  try { return await fetchAll(build); } catch (e) {
    if (e?.code === "42P01" || e?.code === "PGRST205" || e?.code === "PGRST200" || /does not exist|schema cache/i.test(e?.message || "")) return [];
    throw e;
  }
}
const CONFIG_OUT = { org_name: "orgName", contact_email: "contactEmail", contact_phone: "contactPhone", societies: "societies", payment_note: "paymentNote" };
const CONFIG_IN = Object.fromEntries(Object.entries(CONFIG_OUT).map(([a, b]) => [b, a]));

// Everything the current visitor is allowed to see, as one state patch.
async function loadAll(uid) {
  const jobs = [
    fetchAll(() => sb.from("tournaments").select("*").order("created_at").order("id")),
    fetchAll(() => sb.from("categories").select("*").order("created_at").order("id")),
    fetchAll(() => sb.from("stages").select("*").order("seq").order("id")),
    fetchAll(() => sb.from("matches").select("*").order("round").order("seq").order("id")),
    fetchAll(() => sb.rpc("list_entries").order("id")),
    fetchAll(() => sb.from("teams").select("*").order("created_at").order("id")),
    fetchAll(() => sb.from("team_members").select("*").order("id")),
    fetchAll(() => sb.from("rubbers").select("*").order("match_id").order("seq")),
    softAll(() => sb.from("app_config").select("*").order("key")),
    softAll(() => sb.from("announcements").select("*").order("created_at", { ascending: false }).order("id")),
    softAll(() => sb.from("sponsors").select("*").order("created_at").order("id")),
  ];
  if (uid) {
    jobs.push(
      fetchAll(() => sb.from("profiles").select("*").order("created_at").order("id")),
      fetchAll(() => sb.from("players").select("*").order("created_at").order("id")),
      fetchAll(() => sb.from("registrations").select("*").order("created_at").order("id")),
      fetchAll(() => sb.from("deletion_requests").select("*").is("handled_at", null).order("created_at").order("id")),
      softAll(() => sb.from("partner_requests").select("*").order("created_at", { ascending: false }).order("id")),
      softAll(() => sb.from("activity_log").select("*").order("id", { ascending: false }).limit(300))
    );
  }
  const [tournaments, categories, stages, matches, entries, teams, teamMembers, rubbers, cfg, anns, spons, profiles = [], players = [], regs = [], delReqs = [], preqs = [], acts = []] = await Promise.all(jobs);
  return {
    tournaments: tournaments.map(mapTournament),
    categories: categories.map(mapCategory),
    stages: stages.map(mapStage),
    matches: matches.map(mapMatch),
    teams: teams.map((t) => ({ id: t.id, categoryId: t.category_id, name: t.name, society: t.society, createdAt: t.created_at })),
    teamMembers: teamMembers.map((x) => ({ id: x.id, teamId: x.team_id, name: x.name })),
    rubbers: rubbers.map((r) => ({ id: r.id, matchId: r.match_id, seq: r.seq, kind: r.kind, p1Name: r.p1_name, p2Name: r.p2_name, score1: r.score1, score2: r.score2, winner: r.winner })),
    entries: entries.map((e) => ({ id: e.id, categoryId: e.category_id, name: e.name })),
    accounts: profiles.map(mapAccount),
    players: players.map(mapPlayer),
    registrations: regs.map(mapReg),
    config: Object.fromEntries(cfg.filter((r) => CONFIG_OUT[r.key]).map((r) => [CONFIG_OUT[r.key], r.value])),
    announcements: anns.map((a) => ({ id: a.id, tournamentId: a.tournament_id, title: a.title, body: a.body, author: a.author, archived: a.archived, createdAt: a.created_at })),
    sponsors: spons.map((x) => ({ id: x.id, tournamentId: x.tournament_id, name: x.name, link: x.link, image: x.image, active: x.active })),
    partnerRequests: preqs.map((q) => ({ id: q.id, categoryId: q.category_id, requesterPlayerId: q.requester_player_id, partnerPlayerId: q.partner_player_id, requesterName: q.requester_name, partnerName: q.partner_name, status: q.status, regId: q.reg_id, createdAt: q.created_at, respondedAt: q.responded_at })),
    activity: acts.map((a) => ({ id: a.id, at: a.at, actorName: a.actor_name, actorRole: a.actor_role, action: a.action, subject: a.subject, summary: a.summary })),
    deletionRequests: delReqs.map((r) => ({ id: r.id, mobile: r.mobile, name: r.name, note: r.note, createdAt: r.created_at })),
  };
}

const signedOutPatch = () => ({ session: null, accounts: [], players: [], registrations: [], deletionRequests: [], partnerRequests: [], activity: [] });

let refreshing = null;
let again = false;
export async function refresh() {
  if (!sb) return;
  if (refreshing) {
    again = true;
    return refreshing;
  }
  refreshing = (async () => {
    try {
      const uid = state.session;
      const patch = await loadAll(uid);
      if (uid && !patch.accounts.some((a) => a.id === uid)) Object.assign(patch, signedOutPatch());
      commit({ ...patch, error: "" });
    } catch (e) {
      if (isAuthExpired(e)) {
        await sb.auth.signOut().catch(() => {});
        commit({ ...signedOutPatch(), error: "Your session has expired. Sign in again." });
      } else commit({ error: why(e) });
    } finally {
      refreshing = null;
      if (again) {
        again = false;
        refresh();
      }
    }
  })();
  return refreshing;
}

export async function init() {
  if (!sb) return;
  const { data } = await sb.auth.getSession();
  const uid = data.session?.user?.id || null;
  commit({ session: uid, guest: uid ? false : readGuest() });
  await refresh();
  sb.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT" && state.session) setTimeout(() => commit(signedOutPatch()), 0);
  });
  // Keep every phone fresh: when the app comes back to the front, and every 30 seconds while it is open.
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && refresh());
  setInterval(() => document.visibilityState === "visible" && refresh(), 30000);
}

// ---------- calling the server ----------
async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) {
    if (isAuthExpired(error)) {
      await signOut();
      return fail("Your session has expired. Sign in again.");
    }
    return fail(why(error));
  }
  await refresh();
  return ok({ data });
}

async function authCall(action, body = {}) {
  const { data, error } = await sb.functions.invoke("tlx-auth", { body: { action, ...body } });
  if (error || !data) return fail(NET);
  return data; // { ok, error?, session? }
}

async function startSession(res) {
  if (!res.ok) return res;
  const { data, error } = await sb.auth.setSession({
    access_token: res.session.access_token,
    refresh_token: res.session.refresh_token,
  });
  if (error || !data.session) return fail("Could not start your session. Try again.");
  const uid = data.session.user.id;
  try {
    const patch = await loadAll(uid);
    if (!patch.accounts.some((a) => a.id === uid)) return fail("Your account could not be loaded. Try again.");
    writeGuest(false);
    commit({ ...patch, session: uid, guest: false, error: "" });
  } catch (e) {
    return fail(why(e));
  }
  return ok();
}

// ---------- auth ----------
export async function signUp({ name, mobile, pin }) {
  name = (name || "").trim();
  if (!name) return fail("Enter your name.");
  if (!/^[6-9]\d{9}$/.test(mobile)) return fail("Enter a 10-digit mobile number.");
  if (!/^\d{4,6}$/.test(pin)) return fail("Your PIN must be 4 to 6 digits.");
  return startSession(await authCall("signup", { name, mobile, pin }));
}

export async function signIn({ mobile, pin }) {
  return startSession(await authCall("signin", { mobile, pin }));
}

export async function staffSignIn({ username, password }) {
  return startSession(await authCall("staff-signin", { username: (username || "").trim().toLowerCase(), password: password || "" }));
}

export async function signOut() {
  writeGuest(false);
  commit(signedOutPatch());
  commit({ guest: false });
  await sb.auth.signOut().catch(() => {});
  await refresh();
  return ok();
}

export function continueAsGuest() {
  writeGuest(true);
  commit({ guest: true });
}

export async function changeStaffPassword({ current, next }) {
  return authCall("change-password", { current: current || "", next: next || "" });
}

export async function resetPin(accountId, pin) {
  if (!/^\d{4,6}$/.test(pin)) return fail("The PIN must be 4 to 6 digits.");
  return authCall("reset-pin", { accountId, pin });
}

export async function saveOrganiser({ id, name, username, password, sport, perms }) {
  const res = await authCall("save-organiser", { id: id || null, name, username: (username || "").trim().toLowerCase(), password: password || "", sport, perms });
  if (res.ok) await refresh();
  return res;
}

export async function grantOrganiser({ accountId, sport, perms }) {
  const res = await authCall("grant-organiser", { accountId, sport, perms });
  if (res.ok) await refresh();
  return res;
}

export async function deleteOrganiser(id) {
  const res = await authCall("delete-organiser", { id });
  if (res.ok) await refresh();
  return res;
}

// A player deletes their own account after confirming the PIN. The server erases the data, then this phone signs out.
export async function deleteAccount(pin) {
  if (!/^\d{4,6}$/.test(pin || "")) return fail("Enter your 4 to 6 digit PIN.");
  const res = await authCall("delete-account", { pin });
  if (res.ok) await signOut();
  return res;
}

// For people who cannot sign in: leaves a request for the admin. Always looks the same, so it does not reveal who is registered.
export async function requestDeletion({ mobile, name, note }) {
  if (!/^[6-9]\d{9}$/.test(mobile || "")) return fail("Enter a 10-digit mobile number.");
  return authCall("request-deletion", { mobile, name: name || "", note: note || "" });
}

export async function processDeletion({ requestId, accountId, dismiss }) {
  const res = await authCall("process-deletion", { requestId, accountId, dismiss: !!dismiss });
  if (res.ok) await refresh();
  return res;
}

export async function resetAllData() {
  const res = await authCall("reset-all-data");
  if (res.ok) await refresh();
  return res;
}

// Not used in live mode (the first admin is created once on the server); kept so both backends match.
export const ensureDemoAdmin = async () => {};

// ---------- players ----------
export async function savePlayer(p) {
  const res = await rpc("save_player", { p_id: p.id || null, p_name: p.name, p_dob: p.dob || null, p_gender: p.gender, p_society: p.society || "", p_relation: p.relation });
  if (!res.ok) return res;
  // T-shirt size and photo are optional extras saved right after the player.
  return rpc("set_player_extras", { p_id: p.id || res.data, p_tshirt: p.tshirt || "", p_photo: p.photo || "" });
}
export const removePlayer = (id) => rpc("remove_player", { p_id: id });
export const adminSavePlayer = (id, p) =>
  rpc("admin_save_player", { p_id: id, p_name: p.name, p_dob: p.dob || null, p_gender: p.gender, p_society: p.society || "" });
export const adminRemovePlayer = (id) => rpc("admin_remove_player", { p_id: id });

// ---------- entries ----------
export const register = ({ playerId, categoryId, partnerName = "" }) =>
  rpc("register_entry", { p_player_id: playerId, p_category_id: categoryId, p_partner: partnerName });
export const withdraw = (regId) => rpc("withdraw_entry", { p_reg_id: regId });

// ---------- tournaments ----------
const withId = (res) => (res.ok ? ok({ id: res.data }) : res);

export async function saveTournament({ id, sport, name, season, ageCutoff, startsOn, endsOn, regOpen }) {
  const y = Number(season);
  if (!Number.isInteger(y)) return fail("Enter a valid season year.");
  return withId(await rpc("save_tournament", {
    p_id: id || null, p_sport: sport, p_name: name || "", p_season: y, p_age_cutoff: ageCutoff || new Date().toISOString().slice(0, 10),
    p_starts_on: startsOn || null, p_ends_on: endsOn || null, p_reg_open: regOpen !== false,
  }));
}
export const deleteTournament = (id) => rpc("delete_tournament", { p_id: id });

// ---------- categories (age / gender groups inside a tournament) ----------
export async function saveCategory(input) {
  const minAge = Number(input.minAge);
  const maxAge = Number(input.maxAge);
  const fee = Number(input.fee || 0);
  if (!Number.isInteger(minAge) || !Number.isInteger(maxAge) || minAge < 0 || maxAge < minAge)
    return fail("Enter a valid age range (minimum cannot be above maximum).");
  if (!Number.isInteger(fee) || fee < 0) return fail("Fee must be a whole number of rupees, 0 or more.");
  return withId(await rpc("save_category", {
    p_id: input.id || null, p_tournament: input.tournamentId, p_name: input.name || "", p_gender: input.gender, p_format: input.format,
    p_min_age: minAge, p_max_age: maxAge, p_fee: fee,
  }));
}
export const deleteCategory = (id) => rpc("delete_category", { p_id: id });
export const addStarterCategories = (tournamentId) => rpc("add_starter_categories", { p_tournament: tournamentId });

// ---------- stages: the structure of rounds ----------
export async function saveStage({ id, categoryId, name, kind, groups, legs, advance, bestOf, gamePoints, tieFormat, rounds, thirdPlace }) {
  return withId(await rpc("save_stage", {
    p_id: id || null, p_category: categoryId, p_name: name || "", p_kind: kind,
    p_groups: Number(groups ?? 1), p_legs: Number(legs ?? 1), p_advance: Number(advance ?? 0),
    p_best_of: bestOf ? Number(bestOf) : null, p_game_points: Number(gamePoints || 11), p_tie_format: tieFormat || null, p_rounds: rounds ? Number(rounds) : null, p_third_place: !!thirdPlace,
  }));
}
export const publishStage = (stageId, published) => rpc("publish_stage", { p_stage: stageId, p_published: !!published });
export const setSeed = (regId, seed) => rpc("set_seed", { p_reg: regId, p_seed: seed === "" || seed == null ? null : Number(seed) });
export async function saveTeam({ id, categoryId, name, society, members }) {
  const list = Array.isArray(members) ? members : String(members || "").split("\n");
  return withId(await rpc("save_team", { p_id: id || null, p_category: categoryId, p_name: name || "", p_society: society || "", p_members: list.map((x) => x.trim()).filter(Boolean) }));
}
export const deleteTeam = (id) => rpc("delete_team", { p_id: id });
export async function saveRubber(matchId, { seq, p1, p2, score1, score2 }) {
  const a = Number(score1);
  const b = Number(score2);
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0) return fail("Enter games won as whole numbers.");
  return rpc("save_rubber", { p_match_id: matchId, p_seq: Number(seq), p_p1: p1 || "", p_p2: p2 || "", p_score1: a, p_score2: b });
}
export const deleteStage = (id) => rpc("delete_stage", { p_id: id });
export const moveStage = (id, dir) => rpc("move_stage", { p_id: id, p_dir: dir });

// ---------- matches ----------
export const generateStage = (stageId) => rpc("generate_stage", { p_stage: stageId });
export const clearStage = (stageId) => rpc("clear_stage", { p_stage: stageId });
export async function saveMatch({ id, stageId, p1RegId, p2RegId, label, round, scheduledAt }) {
  return withId(await rpc("save_match", {
    p_id: id || null, p_stage: stageId || null, p_p1: p1RegId || null, p_p2: p2RegId || null,
    p_label: label || "", p_round: Number(round ?? 1), p_when: scheduledAt || null,
  }));
}
export const deleteMatch = (id) => rpc("delete_match", { p_id: id });
export const setSchedule = (matchId, when) => rpc("set_schedule", { p_match_id: matchId, p_when: when || null });
export const clearScore = (matchId) => rpc("clear_score", { p_match_id: matchId });
export async function saveScore(matchId, { score1, score2, note, games, result, winner }) {
  const type = result || "played";
  const a = Number(score1 ?? 0);
  const b = Number(score2 ?? 0);
  if (!games && type !== "walkover" && (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0)) return fail("Enter games won as whole numbers.");
  return rpc("save_score", {
    p_match_id: matchId, p_score1: Number.isInteger(a) ? a : 0, p_score2: Number.isInteger(b) ? b : 0, p_note: note || "",
    p_games: games && games.length ? games : null, p_result: type, p_winner: winner || null,
  });
}


// ======================= v0.24: info, settings, announcements, sponsors, payments, partners, walk-ins, import =======================
export async function changePin({ current, next }) {
  if (!/^\d{4,6}$/.test(current || "")) return fail("Enter your current 4 to 6 digit PIN.");
  if (!/^\d{4,6}$/.test(next || "")) return fail("The new PIN must be 4 to 6 digits.");
  if (next === current) return fail("Choose a PIN different from the current one.");
  return authCall("change-pin", { current, next });
}

export const setTournamentInfo = (id, i) =>
  rpc("set_tournament_info", { p_id: id, p_venue: i.venue || "", p_about: i.about || "", p_rules: i.rules || "", p_contact_name: i.contactName || "", p_contact_phone: i.contactPhone || "" });

export const saveConfig = (key, value) => (CONFIG_IN[key] ? rpc("save_config", { p_key: CONFIG_IN[key], p_value: key === "societies" ? [...new Set(value.map((x) => String(x).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)) : String(value ?? "").trim() }) : fail("Unknown setting."));

export const postAnnouncement = ({ tournamentId = null, title, body = "" }) => rpc("post_announcement", { p_tournament: tournamentId, p_title: title || "", p_body: body });
export const archiveAnnouncement = (id, archived = true) => rpc("archive_announcement", { p_id: id, p_archived: archived });
export const saveSponsor = ({ id = null, tournamentId = null, name, link = "", image = "", active = true }) =>
  rpc("save_sponsor", { p_id: id, p_tournament: tournamentId, p_name: name || "", p_link: link || "", p_image: image || "", p_active: active });

export const recordPayment = (regId, paid, mode = "", ref = "") => rpc("record_payment", { p_reg_id: regId, p_paid: !!paid, p_mode: mode || "", p_ref: ref || "" });
export const setPaid = (regId, paid) => recordPayment(regId, paid, "", "");
export const refundEntry = (regId, amount, note = "") => rpc("refund_entry", { p_reg_id: regId, p_amount: Number(amount), p_note: note || "" });

export async function partnerCandidates(categoryId, playerId) {
  const { data, error } = await sb.rpc("partner_candidates", { p_category: categoryId, p_player: playerId });
  if (error) return fail(why(error));
  return ok({ rows: data.map((r) => ({ id: r.id, name: r.name, society: r.society || "" })) });
}
export async function requestPartner({ playerId, categoryId, partnerId }) {
  const res = await rpc("request_partner", { p_player: playerId, p_category: categoryId, p_partner: partnerId });
  return res.ok ? ok({ status: res.data }) : res;
}
export async function respondPartner(id, approve) {
  const res = await rpc("respond_partner", { p_request: id, p_approve: !!approve });
  return res.ok ? ok({ status: res.data }) : res;
}
export const cancelPartnerRequest = (id) => rpc("cancel_partner_request", { p_request: id });

export async function staffAddEntry({ categoryId, playerId = null, name = "", dob = null, gender = null, society = "", phone = "", partner = "", paid = false, mode = "" }) {
  const res = await rpc("staff_add_entry", {
    p_category: categoryId, p_player: playerId, p_name: name, p_dob: dob || null, p_gender: gender, p_society: society, p_phone: phone, p_partner: partner, p_paid: !!paid, p_mode: mode || "",
  });
  return res.ok ? ok({ regId: res.data }) : res;
}
export async function staffImport(tournamentId, rows) {
  if (!Array.isArray(rows) || !rows.length) return fail("Nothing to import.");
  const res = await rpc("staff_import", { p_tournament: tournamentId, p_rows: rows });
  return res.ok ? ok({ result: res.data }) : res;
}
