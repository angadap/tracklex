// Shared by both data backends (local demo and Supabase): pure rules and selectors.
// Nothing here touches storage or the network. Selectors take the app state as their first argument.
import { SPORTS } from "../data/sports.js";

export const SPORT = "table-tennis";

export const ok = (extra = {}) => ({ ok: true, ...extra });
export const fail = (error) => ({ ok: false, error });

// Age in whole years. Always counted on today's date unless a date is given (tests). dob is "YYYY-MM-DD".
export function ageOn(dob, on = new Date()) {
  const [dy, dm, dd] = String(dob).slice(0, 10).split("-").map(Number);
  const c = typeof on === "string" ? new Date(on + "T00:00:00") : on;
  let age = c.getFullYear() - dy;
  const m = c.getMonth() + 1 - dm;
  if (m < 0 || (m === 0 && c.getDate() < dd)) age--;
  return age;
}

export function isEligible(player, cat) {
  const age = ageOn(player.dob);
  return age >= cat.minAge && age <= cat.maxAge && (cat.gender === "X" || cat.gender === player.gender);
}

// ---------- selectors ----------
export const me = (s) => s.accounts.find((a) => a.id === s.session) || null;
export const isAdmin = (s) => me(s)?.role === "admin";

// What an organiser can be allowed to do. Admin can do all of it, in every sport.
export const PERMS = [
  { key: "categories", label: "Tournament setup", note: "Create tournaments, categories and fees, and the structure of rounds" },
  { key: "entries", label: "Entries and payments", note: "See entries, mark paid, withdraw" },
  { key: "draws", label: "Draws and match slots", note: "Make matches, add or edit slots, set times, clear a stage" },
  { key: "scores", label: "Scores", note: "Enter match results" },
];
export const PRESETS = [
  { name: "Full organiser", perms: ["categories", "entries", "draws", "scores"] },
  { name: "Registration desk", perms: ["entries"] },
  { name: "Scorer", perms: ["scores"] },
];
export const presetName = (perms = []) => {
  const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  return PRESETS.find((p) => same(p.perms, perms))?.name || `${perms.length} of ${PERMS.length} permissions`;
};

// An organiser grant is a sport plus permissions. Organiser accounts always have one; the admin can also give one to a player account.
export const grantOf = (s) => {
  const m = me(s);
  return m && m.role !== "admin" && m.sport && m.perms?.length ? { sport: m.sport, perms: m.perms } : null;
};
export const isOrganiser = (s) => !!grantOf(s);
export const isStaff = (s) => isAdmin(s) || isOrganiser(s);
// Signed in with an admin or organiser ACCOUNT (not a player who was made an organiser): these do not register for events.
export const isStaffAccount = (s) => ["admin", "organiser"].includes(me(s)?.role);
// May this person do `perm` in `sport`?
export const can = (s, sport, perm) => !!sport && (isAdmin(s) || (grantOf(s)?.sport === sport && grantOf(s).perms.includes(perm)));
// Does this person run anything in `sport`?
export const canManage = (s, sport) => !!sport && (isAdmin(s) || grantOf(s)?.sport === sport);
export const sportName = (slug) => SPORTS.find((x) => x.slug === slug)?.name || slug;
export const myPlayers = (s) => s.players.filter((p) => p.accountId === s.session);

// ---------- tournaments, categories, stages ----------
export const tournamentsOf = (s, sport) =>
  s.tournaments.filter((t) => t.sport === sport).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
// The tournament people see by default for a sport: the newest one that is open for entries, else the newest.
export const activeTournament = (s, sport) => {
  const list = tournamentsOf(s, sport);
  return list.find((t) => t.regOpen) || list[0] || null;
};
export const currentSeason = (s) => s.tournaments.map((t) => t.season).sort((a, b) => b - a)[0] || new Date().getFullYear();
export const dateText = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
export const dateTimeText = (d) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
export const tournamentById = (s, id) => s.tournaments.find((t) => t.id === id) || null;

// Where one player stands in one tournament, from the entries this account can see.
// open: categories the player could still be entered in right now (entries open, age and gender fit, not entered, no draw yet, not a team category).
// entered: how many categories the player is in. done: has entries and nothing left to enter, so Register is not offered again.
export function entryStatus(s, player, tour) {
  if (!player || !tour) return { open: [], entered: 0, done: false };
  const cats = categoriesIn(s, tour.id);
  const ids = new Set(cats.map((c) => c.id));
  const mine = s.registrations.filter((r) => (r.playerId === player.id || r.partnerPlayerId === player.id) && ids.has(r.categoryId));
  const taken = new Set(mine.map((r) => r.categoryId));
  const open = tour.regOpen
    ? cats.filter((c) => c.format !== "team" && isEligible(player, c) && !taken.has(c.id) && !s.matches.some((m) => m.categoryId === c.id))
    : [];
  return { open, entered: mine.length, done: mine.length > 0 && open.length === 0 };
}

export const categoriesIn = (s, tournamentId) =>
  s.categories
    .filter((c) => c.tournamentId === tournamentId)
    .sort(
      (a, b) =>
        (a.format === "doubles") - (b.format === "doubles") ||
        a.minAge - b.minAge ||
        "MFX".indexOf(a.gender) - "MFX".indexOf(b.gender)
    );

// Every category of a sport, across its tournaments (newest tournament first).
export const sportCategories = (s, sport) =>
  tournamentsOf(s, sport).flatMap((t) => categoriesIn(s, t.id));
// "Under 18 · Men singles" plus the tournament name when the sport has more than one tournament.
export const categoryFullLabel = (s, c) => {
  const label = c.format === "team" ? `${c.name} · Teams` : `${c.name} · ${c.gender === "M" ? "Men" : c.gender === "F" ? "Women" : "Mixed"} ${c.format}`;
  return tournamentsOf(s, c.sport).length > 1 ? `${label} · ${tournamentById(s, c.tournamentId)?.name || ""}` : label;
};
export const ageFor = (s, dob) => ageOn(dob);   // age today
export const stagesOf = (s, categoryId) => s.stages.filter((x) => x.categoryId === categoryId).sort((a, b) => a.seq - b.seq);

export const STAGE_KINDS = [
  { key: "knockout", label: "Knockout", note: "Lose and you are out. Random draw, byes if the number is odd, a new round each time." },
  { key: "round_robin", label: "Round robin", note: "Everyone plays everyone in their group. Use several groups to split a big field." },
  { key: "swiss", label: "Swiss", note: "A fixed number of rounds. Each round pairs players with similar results who have not met yet. Nobody is knocked out." },
  { key: "double_elim", label: "Double elimination", note: "You are out after two defeats. Winners play winners, one-defeat players play each other, then a grand final." },
  { key: "custom", label: "Custom", note: "You create every match slot yourself: any pairing, any round name, any time." },
];
export const kindLabel = (k) => STAGE_KINDS.find((x) => x.key === k)?.label || k;
export const groupName = (n) => (n ? `Group ${String.fromCharCode(64 + n)}` : "");
export function stageSummary(st) {
  const tie = TIE_FORMATS.find((f) => f.key === st.tieFormat);
  const play = (tie ? ` · ${tie.label.toLowerCase()}` : "") + (st.bestOf ? ` · best of ${st.bestOf}, games to ${st.gamePoints || 11}` : "");
  if (st.kind === "knockout") return `Knockout${st.thirdPlace ? " · third-place match" : ""}${play}`;
  if (st.kind === "double_elim") return `Double elimination${play}`;
  if (st.kind === "swiss") return `Swiss · ${st.rounds || 3} rounds${st.advance ? ` · top ${st.advance} advance` : ""}${play}`;
  if (st.kind === "custom") return `Custom${st.advance ? ` · top ${st.advance} advance` : ""}${play}`;
  const g = st.groups > 1 ? `${st.groups} groups · ` : "";
  return `Round robin · ${g}${st.legs === 2 ? "play twice · " : ""}${st.advance ? `top ${st.advance} advance` : "no one advances"}${play}`;
}

// ---------- game-by-game scoring (table tennis rules) ----------
export const BEST_OF_CHOICES = [1, 3, 5, 7];
export const GAME_POINT_CHOICES = [11, 15, 21];
export const gamesToWin = (bestOf) => (bestOf ? Math.ceil(bestOf / 2) : 1);

// One game: first to `target`, won by 2 clear points; past the target the lead is exactly 2 (11-9, 12-10, 13-11 ...).
export function gameOk(a, b, target = 11) {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a === b) return false;
  const hi = Math.max(a, b);
  const lead = hi - Math.min(a, b);
  return hi >= target && lead >= 2 && (hi === target || lead === 2);
}

// Checks the points of every game of a played match and works out games won. Mirrors the database function save_score.
// Returns { ok, s1, s2, winner (1|2), error }.
export function scoreFromGames(games, { bestOf, gamePoints = 11 }) {
  if (!Array.isArray(games) || games.length === 0) return { ok: false, error: "Enter the points of each game." };
  if (games.length > bestOf) return { ok: false, error: `This is a best of ${bestOf} match. Enter at most ${bestOf} games.` };
  const need = gamesToWin(bestOf);
  let a = 0, b = 0;
  for (let i = 0; i < games.length; i++) {
    const [x, y] = games[i];
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) return { ok: false, error: `Game ${i + 1}: enter whole-number points for both players.` };
    if (!gameOk(x, y, gamePoints)) return { ok: false, error: `Game ${i + 1}: a game goes to ${gamePoints} points and must be won by 2 clear points.` };
    if (a >= need || b >= need) return { ok: false, error: `The match was already decided before game ${i + 1}.` };
    if (x > y) a++; else b++;
  }
  if (a < need && b < need) return { ok: false, error: `Nobody has won ${need} games yet. Enter the remaining games.` };
  return { ok: true, s1: a, s2: b, winner: a > b ? 1 : 2 };
}

// Short text for a finished match's result type.
export const resultNote = (m) => (m.resultType === "walkover" ? "Walkover" : m.resultType === "retired" ? "Retired" : "");
export const gamesText = (m) => (Array.isArray(m.games) && m.games.length ? m.games.map(([a, b]) => `${a}–${b}`).join(", ") : "");

export const stageMatches = (s, stageId) => s.matches.filter((m) => m.stageId === stageId);
export const stageHasMatches = (s, stageId) => s.matches.some((m) => m.stageId === stageId);
export const stageIsDone = (s, stageId) => {
  const ms = stageMatches(s, stageId);
  if (!(ms.length > 0 && ms.every((m) => m.bye || m.status === "done"))) return false;
  const st = s.stages.find((x) => x.id === stageId);
  if (st?.kind === "swiss") return Math.max(...ms.map((m) => m.round)) >= (st.rounds || 3);   // every round must be made
  if (st?.kind === "double_elim") { const { w, l } = doubleElimPools(s, stageId); return w.length + l.length <= 1; }
  return true;
};

// Double elimination: players with no defeat (w) and with exactly one defeat (l); two defeats = out. Byes are not defeats.
export function doubleElimPools(s, stageId) {
  const ms = stageMatches(s, stageId);
  const seen = new Set(ms.flatMap((m) => [m.p1RegId, m.p2RegId]).filter(Boolean));
  const w = [];
  const l = [];
  for (const id of seen) {
    const losses = ms.filter((m) => !m.bye && m.winnerRegId && (m.p1RegId === id || m.p2RegId === id) && m.winnerRegId !== id).length;
    if (losses === 0) w.push(id); else if (losses === 1) l.push(id);
  }
  return { w, l };
}

// Next Swiss round as pairs [a, b] (b = null: bye). Mirrors the SQL function swiss_round. `first` is the round-1 order (seeds first).
export function swissRound(s, st, round, first, shuffle) {
  const pairs = [];
  let ids;
  let bye = null;
  if (round === 1) {
    ids = [...first];
    if (ids.length % 2) bye = ids.pop();
    const h = ids.length / 2;
    const arr = [];
    for (let i = 0; i < h; i++) arr.push(ids[i], ids[h + i]);
    const sep = ids.length ? separateSocieties(s, arr, []) : [];
    for (let i = 0; i < sep.length; i += 2) pairs.push([sep[i], sep[i + 1]]);
  } else {
    const rows = standings(s, st.id).flatMap((t) => t.rows);
    const rank = shuffle(rows).sort((a, b) => b.won - a.won || b.gf - b.ga - (a.gf - a.ga) || b.gf - a.gf).map((r) => r.regId);
    const ms = stageMatches(s, st.id);
    if (rank.length % 2) {
      let i = rank.length - 1;
      while (i >= 0 && ms.some((m) => m.bye && m.p1RegId === rank[i])) i--;
      if (i < 0) i = rank.length - 1;
      bye = rank.splice(i, 1)[0];
    }
    const met = (a, b) => ms.some((m) => !m.bye && ((m.p1RegId === a && m.p2RegId === b) || (m.p1RegId === b && m.p2RegId === a)));
    // pair in rank order with someone not met yet, backtracking when needed (small fields); otherwise greedy
    const solve = (list) => {
      if (!list.length) return [];
      const [a, ...others] = list;
      for (let j = 0; j < others.length; j++) {
        if (met(a, others[j])) continue;
        const sub = solve([...others.slice(0, j), ...others.slice(j + 1)]);
        if (sub) return [[a, others[j]], ...sub];
      }
      return null;
    };
    const solved = rank.length <= 24 ? solve(rank) : null;
    if (solved) pairs.push(...solved);
    else {
      while (rank.length) {
        const a = rank.shift();
        let j = rank.findIndex((b) => !met(a, b));
        if (j < 0) j = 0;   // a rematch is unavoidable
        pairs.push([a, rank.splice(j, 1)[0]]);
      }
    }
  }
  if (bye) pairs.push([bye, null]);
  return pairs;
}

// Table of a round-robin or custom stage, one table per group. Order: wins, game difference, games won, then entry id (stable).
export function standings(s, stageId) {
  const groups = new Map();
  const row = (g, id) => {
    const key = g ?? 0;
    if (!groups.has(key)) groups.set(key, new Map());
    const gm = groups.get(key);
    if (!gm.has(id)) gm.set(id, { regId: id, played: 0, won: 0, lost: 0, gf: 0, ga: 0 });
    return gm.get(id);
  };
  const swiss = s.stages.find((x) => x.id === stageId)?.kind === "swiss";
  for (const m of stageMatches(s, stageId)) {
    if (m.bye && swiss && m.p1RegId) { const a = row(m.groupNo, m.p1RegId); a.played++; a.won++; continue; }   // a Swiss bye counts as a win
    if (m.p1RegId) row(m.groupNo, m.p1RegId);
    if (m.p2RegId) row(m.groupNo, m.p2RegId);
    if (m.status === "done" && !m.bye && m.p1RegId && m.p2RegId) {
      const a = row(m.groupNo, m.p1RegId);
      const b = row(m.groupNo, m.p2RegId);
      a.played++; b.played++;
      a.gf += m.score1; a.ga += m.score2; b.gf += m.score2; b.ga += m.score1;
      if (m.winnerRegId === m.p1RegId) { a.won++; b.lost++; } else { b.won++; a.lost++; }
    }
  }
  return [...groups.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([g, rows]) => ({
      group: g || null,
      rows: [...rows.values()]
        .sort((a, b) => b.won - a.won || b.gf - b.ga - (a.gf - a.ga) || b.gf - a.gf || (a.regId < b.regId ? -1 : 1))
        .map((r, i) => ({ ...r, rank: i + 1 })),
    }));
}

// The category's champion: only once its LAST stage is finished (a knockout's final, or a single-group table's leader).
export function champion(s, categoryId) {
  const stages = stagesOf(s, categoryId);
  const made = stages.filter((st) => stageHasMatches(s, st.id));
  if (!made.length) return null;
  const last = made[made.length - 1];
  if (stages[stages.length - 1].id !== last.id) return null;
  if (last.kind === "double_elim") {
    if (!stageIsDone(s, last.id)) return null;
    const { w, l } = doubleElimPools(s, last.id);
    return w.length + l.length === 1 ? (w[0] || l[0]) : null;
  }
  if (last.kind === "knockout") {
    const ms = stageMatches(s, last.id).filter((m) => !m.thirdPlace);
    const top = Math.max(...ms.map((m) => m.round));
    const cur = ms.filter((m) => m.round === top);
    return cur.length === 1 && cur[0].status === "done" && cur[0].p2RegId ? cur[0].winnerRegId : null;
  }
  if (!stageIsDone(s, last.id)) return null;
  const tables = standings(s, last.id);
  return tables.length === 1 ? tables[0].rows[0].regId : null;
};

export const categoryLabel = (c) =>
  c.format === "team" ? `${c.name} · Teams` : `${c.name} · ${c.gender === "M" ? "Men" : c.gender === "F" ? "Women" : "Mixed"} ${c.format}`;

// `entries` is the public list of who is playing in each category: { id (entry id), categoryId, name }.
// It carries no date of birth, mobile number or payment status, so everyone (even guests) can see brackets.
const entryIndex = new WeakMap();
const entryMap = (s) => {
  let m = entryIndex.get(s.entries);
  if (!m) {
    m = new Map(s.entries.map((e) => [e.id, e]));
    entryIndex.set(s.entries, m);
  }
  return m;
};
export const entryName = (s, regId) => entryMap(s).get(regId)?.name || "Unknown";
export const entryCount = (s, categoryId) => s.entries.filter((e) => e.categoryId === categoryId).length;

export function deriveEntries(s) {
  return s.registrations.flatMap((r) => {
    if (r.teamId) {
      const t = (s.teams || []).find((x) => x.id === r.teamId);
      return t ? [{ id: r.id, categoryId: r.categoryId, name: t.name }] : [];
    }
    const p = s.players.find((x) => x.id === r.playerId);
    if (!p) return [];
    return [{ id: r.id, categoryId: r.categoryId, name: r.partnerName ? `${p.name} & ${r.partnerName}` : p.name }];
  });
}

export const formatMoney = (n) => (Number(n) > 0 ? `₹${Number(n).toLocaleString("en-IN")}` : "Free");


// ---------- the first draw: seeds and society separation (mirrors the SQL functions draw_order and separate_societies) ----------
export function seedSlots(b) {
  let arr = [1];
  let sz = 1;
  while (sz < b) {
    sz *= 2;
    arr = arr.flatMap((x) => [x, sz + 1 - x]);
  }
  return arr;
}

// Society of an entry (a player's society, or a team's), lower case; empty when not filled in.
export function regSociety(s, regId) {
  const r = s.registrations.find((x) => x.id === regId);
  if (!r) return "";
  if (r.teamId) return (s.teams || []).find((t) => t.id === r.teamId)?.society?.trim().toLowerCase() || "";
  return s.players.find((p) => p.id === r.playerId)?.society?.trim().toLowerCase() || "";
}

// Swaps entries between pairs (1,2), (3,4) ... so that two of the same (non-empty) society do not meet in round 1 where possible. Locked slots never move.
export function separateSocieties(s, a, locked = []) {
  const x = [...a];
  const n = x.length;
  const soc = (id) => (id ? regSociety(s, id) : "");
  for (let pass = 0; pass < 50; pass++) {
    let moved = false;
    for (let i = 0; i + 1 < n; i += 2) {
      if (!x[i] || !x[i + 1] || !soc(x[i]) || soc(x[i]) !== soc(x[i + 1]) || locked[i + 1]) continue;
      for (let j = 0; j < n; j++) {
        if (!x[j] || locked[j] || (j >> 1) === (i >> 1)) continue;
        if (soc(x[j]) && soc(x[j]) === soc(x[i])) continue;
        const pj = j % 2 === 0 ? j + 1 : j - 1;
        if (x[pj] && soc(x[i + 1]) && soc(x[i + 1]) === soc(x[pj])) continue;
        [x[i + 1], x[j]] = [x[j], x[i + 1]];
        moved = true;
        break;
      }
    }
    if (!moved) break;
  }
  return x;
}

// Order of a stage's first draw. Knockout with seeds: a standard bracket (nulls = byes). Otherwise seeds first, then the rest at random.
export function drawOrder(s, categoryId, kind, shuffle) {
  const regs = s.registrations.filter((r) => r.categoryId === categoryId);
  const seeds = regs.filter((r) => r.seed != null).sort((a, b) => a.seed - b.seed).map((r) => r.id);
  const rest = shuffle(regs.filter((r) => r.seed == null).map((r) => r.id));
  if (kind !== "knockout") return [...seeds, ...rest];
  const n = seeds.length + rest.length;
  if (!seeds.length) return separateSocieties(s, rest);
  let b = 1;
  while (b < n) b *= 2;
  const slots = seedSlots(b);
  const res = new Array(b).fill(null);
  const locked = new Array(b).fill(false);
  let free = 0;
  slots.forEach((num, i) => {
    if (num <= seeds.length) { res[i] = seeds[num - 1]; locked[i] = true; }
    else if (num <= n) res[i] = rest[free++];
  });
  return separateSocieties(s, res, locked);
}


// ---------- team matches ----------
// A team match (tie) is a set of rubbers; the first team to win most rubbers wins the tie.
export const TIE_FORMATS = [
  { key: "bo3", label: "Best of 3 rubbers", note: "2 singles + 1 doubles", rubbers: ["singles", "singles", "doubles"] },
  { key: "bo5", label: "Best of 5 rubbers", note: "4 singles + 1 doubles (doubles is the 3rd)", rubbers: ["singles", "singles", "doubles", "singles", "singles"] },
  { key: "bo3s", label: "Best of 3, singles only", note: "3 singles", rubbers: ["singles", "singles", "singles"] },
  { key: "bo5s", label: "Best of 5, singles only", note: "5 singles", rubbers: ["singles", "singles", "singles", "singles", "singles"] },
];
export const tieRubbers = (key) => TIE_FORMATS.find((f) => f.key === key)?.rubbers || [];
export const tieNeed = (key) => Math.ceil(tieRubbers(key).length / 2);
export const rubbersOf = (s, matchId) => (s.rubbers || []).filter((r) => r.matchId === matchId).sort((a, b) => a.seq - b.seq);
export const teamMembersOf = (s, teamId) => (s.teamMembers || []).filter((x) => x.teamId === teamId).map((x) => x.name);


// ---------- groups ----------
// `n` entries split into groups of about `size`: how many groups and how big each one is (sizes differ by at most 1,
// bigger groups first, exactly as generateStage fills them). Every group has at least 2 players.
export function groupPlan(n, size) {
  const sz = Math.max(2, Math.floor(Number(size) || 2));
  const groups = Math.max(1, Math.min(Math.ceil(n / sz), Math.floor(n / 2)));
  const base = Math.floor(n / groups);
  const extra = n % groups;
  return { groups, sizes: Array.from({ length: groups }, (_, i) => base + (i < extra ? 1 : 0)) };
}
// Most players that can advance from every group: the smallest group must still lose someone.
export const maxAdvance = (sizes) => Math.max(1, Math.min(...sizes) - 1);
// How many players reach the next stage when the top `adv` of each group advance.
export const qualifierCount = (sizes, adv) => sizes.reduce((t, z) => t + Math.min(adv, z), 0);


// ---------- where a stage stands ----------
// "empty"    no matches yet
// "playing"  matches are waiting for a result
// "between"  every match is played and another round can be made (knockout, Swiss, double elimination)
// "finished" nothing more to play in this stage
export function stageState(s, st) {
  const ms = stageMatches(s, st.id);
  if (!ms.length) return "empty";
  if (ms.some((m) => !m.bye && m.status !== "done")) return "playing";
  const top = Math.max(...ms.map((m) => m.round));
  if (st.kind === "knockout") {
    const cur = ms.filter((m) => m.round === top && !m.thirdPlace && m.winnerRegId);
    return cur.length >= 2 ? "between" : "finished";
  }
  if (st.kind === "swiss") return top >= (st.rounds || 3) ? "finished" : "between";
  if (st.kind === "double_elim") { const { w, l } = doubleElimPools(s, st.id); return w.length + l.length <= 1 ? "finished" : "between"; }
  return "finished";
}

// A category that has never been set up: no matches yet and only the plain default Knockout stage (or none).
export function isFreshCategory(s, categoryId) {
  const stages = stagesOf(s, categoryId);
  if (stages.some((x) => stageHasMatches(s, x.id))) return false;
  if (stages.length === 0) return true;
  const x = stages[0];
  return stages.length === 1 && x.kind === "knockout" && x.name === "Knockout" && !x.bestOf && !x.thirdPlace && !x.published;
}

// Final places of a finished knockout: champion, runner-up and third place (the third-place match winner, or both
// beaten semi-finalists when there is no such match). Empty until the final has been played.
export function knockoutPlacings(s, stageId) {
  const ms = stageMatches(s, stageId);
  const main = ms.filter((m) => !m.thirdPlace);
  if (!main.length) return [];
  const top = Math.max(...main.map((m) => m.round));
  const fin = main.filter((m) => m.round === top);
  if (fin.length !== 1 || fin[0].status !== "done" || !fin[0].p2RegId) return [];
  const f = fin[0];
  const loser = (m) => (m.winnerRegId === m.p1RegId ? m.p2RegId : m.p1RegId);
  const out = [{ place: 1, regId: f.winnerRegId }, { place: 2, regId: loser(f) }];
  const tp = ms.find((m) => m.thirdPlace && m.status === "done");
  if (tp) out.push({ place: 3, regId: tp.winnerRegId });
  else {
    const semis = main.filter((m) => m.round === top - 1 && !m.bye && m.status === "done");
    for (const m of semis) out.push({ place: 3, regId: loser(m), joint: semis.length > 1 });
  }
  return out;
}

// ======================= v0.24: player and admin helpers =======================
export const orgName = (s) => s.config?.orgName || "Tracklex";
export const societyList = (s) => s.config?.societies || [];

// Final places (1, 2, 3) of a finished category, from its last stage. Empty until the category is finished.
export function placingsOf(s, categoryId) {
  const stages = stagesOf(s, categoryId);
  const made = stages.filter((st) => stageHasMatches(s, st.id));
  if (!made.length) return [];
  const last = made[made.length - 1];
  if (stages[stages.length - 1].id !== last.id) return [];
  if (last.kind === "knockout") return knockoutPlacings(s, last.id);
  if (last.kind === "double_elim") {
    const c = champion(s, categoryId);
    return c ? [{ place: 1, regId: c }] : [];
  }
  if (!stageIsDone(s, last.id)) return [];
  const t = standings(s, last.id);
  if (t.length !== 1) return [];
  return t[0].rows.slice(0, 3).map((r, i) => ({ place: i + 1, regId: r.regId }));
}

// Entries (registrations) that belong to the signed-in player's account: their own players, plus pairs they were chosen into.
export function myEntries(s) {
  const mine = new Set(myPlayers(s).map((p) => p.id));
  return s.registrations.filter((r) => mine.has(r.playerId) || (r.partnerPlayerId && mine.has(r.partnerPlayerId)));
}

// Every match of the signed-in player's entries: { match, reg, category, tournament, opponent, when }
export function myMatches(s) {
  const regs = myEntries(s);
  const out = [];
  for (const r of regs) {
    const cat = s.categories.find((c) => c.id === r.categoryId);
    if (!cat) continue;
    const tour = tournamentById(s, cat.tournamentId);
    for (const m of s.matches) {
      if (m.p1RegId !== r.id && m.p2RegId !== r.id) continue;
      if (m.bye) continue;
      const oppId = m.p1RegId === r.id ? m.p2RegId : m.p1RegId;
      const mine = m.p1RegId === r.id ? m.score1 : m.score2;
      const theirs = m.p1RegId === r.id ? m.score2 : m.score1;
      out.push({
        match: m, reg: r, category: cat, tournament: tour, opponent: oppId ? entryName(s, oppId) : "To be decided",
        myName: entryName(s, r.id), done: m.status === "done", won: m.status === "done" ? m.winnerRegId === r.id : null, mine, theirs,
      });
    }
  }
  const t = (x) => (x.match.scheduledAt ? new Date(x.match.scheduledAt).getTime() : Infinity);
  return out.sort((a, b) => (a.done === b.done ? t(a) - t(b) || a.match.round - b.match.round : a.done ? 1 : -1));
}
export const nextMatch = (s) => myMatches(s).find((x) => !x.done && x.match.p1RegId && x.match.p2RegId) || null;

// Partner requests that involve the signed-in account.
export function myPartnerRequests(s) {
  const mine = new Set(myPlayers(s).map((p) => p.id));
  const all = s.partnerRequests || [];
  return {
    incoming: all.filter((q) => q.status === "pending" && mine.has(q.partnerPlayerId)),
    outgoing: all.filter((q) => q.status === "pending" && mine.has(q.requesterPlayerId)),
    answered: all.filter((q) => q.status !== "pending" && mine.has(q.requesterPlayerId)).slice(0, 5),
  };
}

// What a certificate says for one entry: winner places when the category is finished, otherwise participation.
export function certificateFor(s, regId) {
  const reg = s.registrations.find((r) => r.id === regId);
  const cat = reg && s.categories.find((c) => c.id === reg.categoryId);
  if (!cat) return null;
  const tour = tournamentById(s, cat.tournamentId);
  const place = placingsOf(s, cat.id).find((p) => p.regId === regId)?.place || null;
  return { regId, name: entryName(s, regId), category: cat.name, tournament: tour?.name || "", season: tour?.season || "", dates: tour ? [tour.startsOn, tour.endsOn].filter(Boolean).map(dateText).join(" to ") : "", place, kind: place ? "winner" : "participation", org: orgName(s) };
}
export const placeWord = (n) => ({ 1: "Champion", 2: "Runner-up", 3: "Third place" }[n] || "");

// Money per category for a tournament (staff only: uses registrations).
export function paymentSummary(s, tournamentId) {
  const cats = categoriesIn(s, tournamentId);
  const rows = cats.map((c) => {
    const regs = s.registrations.filter((r) => r.categoryId === c.id);
    const paid = regs.filter((r) => r.paid);
    const refunded = regs.reduce((t, r) => t + (r.refundedAmount || 0), 0);
    return { category: c, entries: regs.length, paidCount: paid.length, dueCount: regs.length - paid.length, expected: regs.length * c.fee, collected: paid.length * c.fee - refunded, due: (regs.length - paid.length) * c.fee, refunded };
  });
  const sum = (k) => rows.reduce((t, r) => t + r[k], 0);
  return { rows, entries: sum("entries"), expected: sum("expected"), collected: sum("collected"), due: sum("due"), refunded: sum("refunded") };
}

// One row per entry for exports and the payments list (staff only). Team entries show the team name.
export function entryRows(s, tournamentId) {
  const cats = new Map(categoriesIn(s, tournamentId).map((c) => [c.id, c]));
  return s.registrations.filter((r) => cats.has(r.categoryId)).map((r) => {
    const c = cats.get(r.categoryId);
    const p = s.players.find((x) => x.id === r.playerId);
    const acc = p && s.accounts.find((a) => a.id === p.accountId);
    return { reg: r, category: c, player: p || null, name: entryName(s, r.id), mobile: acc?.mobile || p?.phone || "", fee: c.fee };
  });
}

// ---------- CSV (opens in Excel) ----------
export function toCsv(rows) {
  const q = (v) => {
    const t = v == null ? "" : String(v);
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return "\uFEFF" + rows.map((r) => r.map(q).join(",")).join("\r\n");
}

// Reads CSV or pasted spreadsheet text (comma, semicolon or tab). Returns an array of rows of strings.
export function parseCsv(text) {
  const t = String(text || "").replace(/^\uFEFF/, "");
  const first = t.split(/\r?\n/)[0] || "";
  const delim = [["\t", (first.match(/\t/g) || []).length], [";", (first.match(/;/g) || []).length], [",", (first.match(/,/g) || []).length]].sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [], cur = "", inQ = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inQ) {
      if (c === '"' && t[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') inQ = false;
      else cur += c;
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return rows;
}

const HEAD = {
  name: ["name", "player", "player name", "full name"],
  dob: ["dob", "date of birth", "birth date", "birthdate", "born"],
  gender: ["gender", "sex"],
  society: ["society", "colony", "area"],
  phone: ["phone", "mobile", "mobile number", "contact"],
  category: ["category", "event"],
  partner: ["partner", "doubles partner"],
  paid: ["paid", "payment", "fee paid"],
};
// "13/04/1990", "13-4-90", "1990-04-13" and Excel serial numbers all become 1990-04-13. Returns "" when unreadable.
export function cleanDate(v) {
  if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, "0")}-${String(v.getDate()).padStart(2, "0")}`;
  const t = String(v ?? "").trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  let y, mo, d;
  if (m) [y, mo, d] = [m[1], m[2], m[3]];
  else if ((m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) {
    [d, mo, y] = [m[1], m[2], m[3]];
    if (y.length === 2) y = (Number(y) > 30 ? "19" : "20") + y;
  } else if (/^\d{5}$/.test(t)) {
    const dt = new Date(Math.round((Number(t) - 25569) * 86400000));
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
  } else return "";
  const iso = `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const dt = new Date(iso);
  return isNaN(dt) || dt.toISOString().slice(0, 10) !== iso ? "" : iso;
}
// First row = column titles. Returns { rows: [{name, dob, gender, ...}], missing: ["name", ...] } (missing = required columns not found).
export function importRows(table) {
  if (!table.length) return { rows: [], missing: ["name", "dob", "gender"] };
  const head = table[0].map((h) => String(h ?? "").trim().toLowerCase());
  const col = {};
  for (const [k, names] of Object.entries(HEAD)) col[k] = head.findIndex((h) => names.includes(h));
  const missing = ["name", "dob", "gender"].filter((k) => col[k] < 0);
  const get = (r, k) => (col[k] >= 0 ? r[col[k]] : "");
  const rows = table.slice(1).filter((r) => r.some((x) => String(x ?? "").trim() !== "")).map((r) => {
    const g = String(get(r, "gender") ?? "").trim().toLowerCase();
    return {
      name: String(get(r, "name") ?? "").trim(), dob: cleanDate(get(r, "dob")) || "bad",
      gender: ["m", "male", "man", "boy"].includes(g) ? "M" : ["f", "female", "woman", "girl"].includes(g) ? "F" : g.toUpperCase().slice(0, 1) || "",
      society: String(get(r, "society") ?? "").trim(), phone: String(get(r, "phone") ?? "").trim(), category: String(get(r, "category") ?? "").trim(),
      partner: String(get(r, "partner") ?? "").trim(), paid: String(get(r, "paid") ?? "").trim(),
    };
  });
  return { rows, missing };
}

// A certificate is offered once the category has a winner, or the tournament's end date has passed.
export function certificateReady(s, regId) {
  const c = certificateFor(s, regId);
  if (!c) return false;
  if (c.place) return true;
  const reg = s.registrations.find((r) => r.id === regId);
  const cat = s.categories.find((x) => x.id === reg.categoryId);
  const tour = tournamentById(s, cat.tournamentId);
  return !!tour?.endsOn && tour.endsOn < new Date().toISOString().slice(0, 10);
}
