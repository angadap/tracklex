import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
const M = new URL("../../supabase/migrations/", import.meta.url).pathname;
const db = new PGlite();
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth; create table auth.users (id uuid primary key default gen_random_uuid());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema public to anon, authenticated, service_role; grant usage on schema auth to anon, authenticated, service_role;
`);
for (const f of ["0001_tables","0002_access","0004_auth_attempts","0005_permissions","0006_tournaments","0007_actions","0008_player_extras_and_age","0009_best_of_scores","0010_publish_seeds","0011_teams","0012_swiss_double_third","0013_account_deletion","0014_info_partners_receipts_staff","0015_activity_log","0016_erase_log_names"]) {
  try { await db.exec(fs.readFileSync(M+f+".sql","utf8")); console.log("applied", f); }
  catch (e) { console.log("MIGRATION FAILED", f, e.message); process.exit(2); }
}
let pass=0, fail=0;
const check=(name,good,extra="")=>{ good?pass++:fail++; console.log(good?"PASS":"FAIL", name, good?"":extra); };
// run as a user: returns {ok, rows|error}
async function as(uid, sql, params=[]) {
  await db.exec("reset role");
  if (uid) { await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]); await db.exec("set role authenticated"); }
  else { await db.exec("select set_config('request.jwt.claim.sub','',false)"); await db.exec("set role anon"); }
  try { const r = await db.query(sql, params); return { ok:true, rows:r.rows }; }
  catch (e) { return { ok:false, error:e.message }; }
  finally { await db.exec("reset role"); }
}
const su = async (sql, p=[]) => (await db.query(sql,p)).rows;
const expectOk = async (name, uid, sql, p) => { const r=await as(uid,sql,p); check(name, r.ok, r.error); return r; };
const expectFail = async (name, uid, sql, p, re) => { const r=await as(uid,sql,p); check(name, !r.ok && (!re || re.test(r.error)), r.ok?"(allowed!)":r.error); return r; };

// ---- people
const uid = async () => (await su("insert into auth.users default values returning id"))[0].id;
const admin = await uid(), orgFull = await uid(), orgScorer = await uid(), orgDraws = await uid(), orgBD = await uid();
await su("insert into profiles (id,name,username,role) values ($1,'Admin','admin1','admin')",[admin]);
const ORG=(id,u,sport,perms)=>su("insert into profiles (id,name,username,role,sport,perms) values ($1,$2,$2,'organiser',$3,$4)",[id,u,sport,perms]);
await ORG(orgFull,"full","table-tennis",["categories","entries","draws","scores"]);
await ORG(orgScorer,"scorer","table-tennis",["scores"]);
await ORG(orgDraws,"draws","table-tennis",["draws"]);
await ORG(orgBD,"bdfull","badminton",["categories","entries","draws","scores"]);
const players=[]; // 12 adult men
for (let i=0;i<12;i++){ const id=await uid(); await su("insert into profiles (id,name,mobile,role) values ($1,$2,$3,'player')",[id,"P"+i,"98765000"+String(i).padStart(2,"0")]);
  const pl=(await su("insert into players (account_id,name,dob,gender,relation) values ($1,$2,'1996-05-10','M','self') returning id",[id,"P"+i]))[0].id; players.push({acc:id,pl}); }

// ---- tournament + categories
const T = (await expectOk("admin creates tournament", admin, "select save_tournament(null,'table-tennis','Warje Olympics 2026',2026,'2026-10-01','2026-11-01','2026-11-30',true) as id")).rows[0].id;
await expectFail("badminton organiser cannot create a TT tournament", orgBD, "select save_tournament(null,'table-tennis','X',2026,'2026-10-01',null,null,true)", [], /assigned|permission/);
await expectFail("scorer cannot create a tournament", orgScorer, "select save_tournament(null,'table-tennis','X',2026,'2026-10-01',null,null,true)", [], /permission/);
await expectFail("end before start rejected", admin, "select save_tournament(null,'table-tennis','X',2026,'2026-10-01','2026-11-30','2026-11-01',true)", [], /end date/);
await expectOk("organiser with setup perm creates a tournament", orgFull, "select save_tournament(null,'table-tennis','Side event',2026,'2026-10-01',null,null,true)");
const mk = async (name, t=T) => (await as(admin,"select save_category($1,$2,$3,'M','singles',18,45,0) as id",[null,t,name])).rows[0].id;
const catRR = await mk("RR groups"); 
const stagesOf = async (c) => su("select * from stages where category_id=$1 order by seq",[c]);
check("new category gets one knockout stage", (await stagesOf(catRR)).length===1 && (await stagesOf(catRR))[0].kind==="knockout");
const st1 = (await stagesOf(catRR))[0].id;
await expectFail("scorer cannot edit stages", orgScorer, "select save_stage($1,$2,'G','round_robin',2,1,2)", [st1,catRR], /permission/);
await expectOk("admin turns stage 1 into groups (2 groups, 2 advance)", admin, "select save_stage($1,$2,'Groups','round_robin',2,1,2)", [st1,catRR]);
const st2 = (await as(admin,"select save_stage(null,$1,'Knockout','knockout',1,1,0) as id",[catRR])).rows[0].id;
check("second stage is ordered after the first", (await stagesOf(catRR)).map(s=>s.name).join()==="Groups,Knockout");
await expectFail("bad kind rejected", admin, "select save_stage(null,$1,'X','ladder',1,1,0)", [catRR], /format/);
await expectFail("0 groups rejected", admin, "select save_stage(null,$1,'X','round_robin',0,1,0)", [catRR], /groups/);

// ---- entries
const reg = {};
for (let i=0;i<8;i++) { const r=await as(players[i].acc,"select register_entry($1,$2,'') as id",[players[i].pl,catRR]); check("P"+i+" enters", r.ok, r.error); reg[i]=r.rows?.[0]?.id; }
await su("update tournaments set reg_open=false where id=$1",[T]);
await expectFail("closed tournament refuses entries", players[8].acc, "select register_entry($1,$2,'')", [players[8].pl,catRR], /closed/);
await su("update tournaments set reg_open=true where id=$1",[T]);
await expectFail("full organiser needs setup perm only; scorer cannot generate", orgScorer, "select generate_stage($1)", [st1], /permission/);
await expectFail("later stage before the earlier one", orgFull, "select generate_stage($1)", [st2], /first/);
await expectOk("generate round robin groups", orgFull, "select generate_stage($1)", [st1]);
const ms1 = await su("select * from matches where stage_id=$1 order by group_no, round, seq",[st1]);
check("2 groups of 4 -> 12 matches", ms1.length===12, ms1.length);
check("3 rounds per group", new Set(ms1.filter(m=>m.group_no===1).map(m=>m.round)).size===3);
const pairKey=(m)=>[m.p1_reg_id,m.p2_reg_id].sort().join("|");
check("every pair meets exactly once", new Set(ms1.map(pairKey)).size===12);
check("nobody plays twice in a round", ms1.every(m=>ms1.filter(x=>x.group_no===m.group_no&&x.round===m.round&&(x.p1_reg_id===m.p1_reg_id||x.p2_reg_id===m.p1_reg_id)).length===1));
await expectFail("generating again refused", orgFull, "select generate_stage($1)", [st1], /already has its matches/);
await expectFail("entries close once matches exist", players[9].acc, "select register_entry($1,$2,'')", [players[9].pl,catRR], /closed|started/);
await expectFail("withdraw blocked once drawn", orgFull, "select withdraw_entry($1)", [reg[0]], /draw has started/);
await expectFail("next stage refused while stage 1 unfinished", orgFull, "select generate_stage($1)", [st2], /Finish every match/);
// scores: p1 wins 2-1, scorer enters them
for (const m of ms1) await as(orgScorer,"select save_score($1,2,1,'')",[m.id]);
check("all stage 1 matches done", (await su("select count(*)::int c from matches where stage_id=$1 and status='done'",[st1]))[0].c===12);
const hidden = (await as(null,"select * from stage_standings($1)",[st1])).rows;
check("unpublished stage: standings hidden from anonymous", hidden.length===0);
check("unpublished stage: matches hidden from anonymous", (await as(null,"select * from matches where stage_id=$1",[st1])).rows.length===0);
check("unpublished stage: matches visible to the organiser", (await as(orgFull,"select * from matches where stage_id=$1",[st1])).rows.length===12);
await expectFail("scorer cannot publish", orgScorer, "select publish_stage($1,true)", [st1], /permission/);
await expectOk("organiser publishes stage 1", orgFull, "select publish_stage($1,true)", [st1]);
const stand = (await as(null,"select * from stage_standings($1) order by group_no, rank",[st1])).rows;
// anon may call standings (public)
check("standings: 8 rows, 4 per group, played 3 each", stand.length===8 && stand.every(r=>r.played===3) && [1,2].every(g=>stand.filter(r=>r.group_no===g).length===4));
check("standings ranks 1..4 in each group", [1,2].every(g=>stand.filter(r=>r.group_no===g).map(r=>r.rank).join()==="1,2,3,4"));
check("wins sorted descending within group", [1,2].every(g=>{const w=stand.filter(r=>r.group_no===g).map(r=>r.won); return w.every((x,i)=>i===0||w[i-1]>=x);}));
await expectOk("generate knockout from the top 2 of each group", orgFull, "select generate_stage($1)", [st2]);
const ms2 = await su("select * from matches where stage_id=$1 order by seq",[st2]);
const qual = new Set(stand.filter(r=>r.rank<=2).map(r=>r.reg_id));
check("2 semi-finals", ms2.length===2 && ms2.every(m=>m.round_label==="Semi-finals"));
check("semi-final players are exactly the qualifiers", ms2.flatMap(m=>[m.p1_reg_id,m.p2_reg_id]).every(x=>qual.has(x)) && new Set(ms2.flatMap(m=>[m.p1_reg_id,m.p2_reg_id])).size===4);
await expectFail("stage 1 result locked once stage 2 exists", orgScorer, "select save_score($1,0,2,'')", [ms1[0].id], /later stage/);
await expectFail("clear_score locked too", orgScorer, "select clear_score($1)", [ms1[0].id], /later stage/);
for (const m of ms2) await as(orgScorer,"select save_score($1,2,0,'')",[m.id]);
await expectOk("final made", orgFull, "select generate_stage($1)", [st2]);
const fin = (await su("select * from matches where stage_id=$1 and round=2",[st2]));
check("one final", fin.length===1 && fin[0].round_label==="Final");
await expectFail("semi result locked once final exists", orgScorer, "select save_score($1,0,2,'')", [ms2[0].id], /next round/);
await as(orgScorer,"select save_score($1,2,1,'')",[fin[0].id]);
await expectFail("no more rounds after the final", orgFull, "select generate_stage($1)", [st2], /champion/);
await expectFail("draws-only organiser cannot score", orgDraws, "select save_score($1,1,2,'')", [fin[0].id], /permission/);
await expectFail("published stage 1 cannot be cleared", orgDraws, "select clear_stage($1)", [st1], /locked/);
await expectOk("unpublish stage 1", orgDraws, "select publish_stage($1,false)", [st1]);
await expectOk("clear_stage on stage 1 removes everything after it", orgDraws, "select clear_stage($1)", [st1]);
check("no matches left in the category", (await su("select count(*)::int c from matches where category_id=$1",[catRR]))[0].c===0);
await expectOk("stage can be edited again", admin, "select save_stage($1,$2,'Groups','round_robin',1,2,2)", [st1,catRR]);

// ---- double round robin, one group of 4 -> 12 matches over 6 rounds; second leg swaps sides
await expectOk("generate double round robin", orgDraws, "select generate_stage($1)", [st1]);
const dd = await su("select * from matches where stage_id=$1",[st1]);
check("double RR, 8 players = 56 matches over 14 rounds", dd.length===56 && new Set(dd.map(m=>m.round)).size===14, dd.length);
check("each ordered pair appears once (home and away)", new Set(dd.map(m=>m.p1_reg_id+">"+m.p2_reg_id)).size===56);
await su("delete from matches where category_id=$1",[catRR]);

// ---- odd count round robin (5 -> 10 matches) via a fresh category with a RR stage
const catOdd = await mk("odd RR"); const stOdd=(await stagesOf(catOdd))[0].id;
await as(admin,"select save_stage($1,$2,'League','round_robin',1,1,0)",[stOdd,catOdd]);
for (let i=0;i<5;i++) await as(players[i].acc,"select register_entry($1,$2,'')",[players[i].pl,catOdd]);
await expectOk("generate 5-player league", admin, "select generate_stage($1)", [stOdd]);
check("5 players -> 10 matches, 5 rounds", (await su("select count(*)::int c, count(distinct round)::int r from matches where stage_id=$1",[stOdd]))[0].c===10);
await expectFail("league without advance cannot feed a next stage", admin, "select generate_stage((select id from stages where id=$1))", [stOdd], /already has/);
{ const cg=await mk("3 players 2 groups"); const sg=(await stagesOf(cg))[0].id;
  await as(admin,"select save_stage($1,$2,'G','round_robin',2,1,0)",[sg,cg]);
  for (let i=0;i<3;i++) await as(players[i].acc,"select register_entry($1,$2,'')",[players[i].pl,cg]);
  await expectFail("too many groups for the entries refused", admin, "select generate_stage($1)", [sg], /Too many groups/); }
// ---- odd knockout with byes
const catKO = await mk("KO 5"); const stKO=(await stagesOf(catKO))[0].id;
for (let i=0;i<5;i++) await as(players[i].acc,"select register_entry($1,$2,'')",[players[i].pl,catKO]);
await expectOk("generate 5-player knockout", admin, "select generate_stage($1)", [stKO]);
const ko = await su("select * from matches where stage_id=$1 order by seq",[stKO]);
check("5 entries -> 3 slots, 1 bye", ko.length===3 && ko.filter(m=>m.bye).length===1 && ko.find(m=>m.bye).winner_reg_id===ko.find(m=>m.bye).p1_reg_id);
await expectFail("bye has no score", admin, "select save_score($1,2,0,'')", [ko.find(m=>m.bye).id], /bye/);
await expectFail("tie refused", admin, "select save_score($1,1,1,'')", [ko.find(m=>!m.bye).id], /level/);

// ---- knockout followed by another stage must be refused (knockout does not advance anyone)
const stKO2 = (await as(admin,"select save_stage(null,$1,'Extra','knockout',1,1,0) as id",[catKO])).rows[0].id;
for (const m of ko.filter(m=>!m.bye)) await as(admin,"select save_score($1,2,0,'')",[m.id]);
await expectFail("a stage after a knockout is refused", admin, "select generate_stage($1)", [stKO2], /does not send players/);

// ---- custom stage: slots by hand
const catC = await mk("Custom"); const stC=(await stagesOf(catC))[0].id;
await as(admin,"select save_stage($1,$2,'Friendly','custom',1,1,0)",[stC,catC]);
const rc=[]; for (let i=0;i<4;i++){ const r=await as(players[i].acc,"select register_entry($1,$2,'') as id",[players[i].pl,catC]); rc.push(r.rows[0].id); }
await expectFail("custom stage cannot be auto-generated", admin, "select generate_stage($1)", [stC], /by hand/);
const slot = (await expectOk("add an empty slot", orgDraws, "select save_match(null,$1,null,null,'Opening match',1,'2026-11-05 10:00+05:30') as id",[stC])).rows[0].id;
await expectFail("same player twice refused", orgDraws, "select save_match($1,null,$2,$2,'x',1,null)", [slot,rc[0]], /different/);
await expectFail("player from another category refused", orgDraws, "select save_match($1,null,$2,$3,'x',1,null)", [slot,rc[0],(await su("select id from registrations where category_id=$1 limit 1",[catKO]))[0].id], /not entered/);
await expectFail("score refused until both players set", orgScorer, "select save_score($1,2,0,'')", [slot], /Both players/);
await expectOk("fill the players and set the time", orgDraws, "select save_match($1,null,$2,$3,'Opening match',1,'2026-11-05 11:30+05:30')", [slot,rc[0],rc[1]]);
check("scheduled time stored", (await su("select scheduled_at from matches where id=$1",[slot]))[0].scheduled_at.toISOString()==="2026-11-05T06:00:00.000Z");
await expectOk("scorer can set the schedule", orgScorer, "select set_schedule($1,'2026-11-06 09:00+05:30')", [slot]);
await expectFail("scorer cannot edit players of a slot", orgScorer, "select save_match($1,null,$2,$3,'x',1,null)", [slot,rc[2],rc[3]], /permission/);
await expectOk("score the slot", orgScorer, "select save_score($1,0,2,'')", [slot]);
const dn=(await su("select status, winner_reg_id from matches where id=$1",[slot]))[0]; check("custom match winner set", dn.status==="done"&&dn.winner_reg_id===rc[1]);
await expectFail("players of a finished match are locked", orgDraws, "select save_match($1,null,$2,$3,'x',1,null)", [slot,rc[2],rc[3]], /result/);
await expectOk("clear the result", orgScorer, "select clear_score($1)", [slot]);
await expectOk("add a second slot", orgDraws, "select save_match(null,$1,$2,$3,'Second',2,null)", [stC,rc[2],rc[3]]);
check("custom standings work", (await as(admin,"select count(*)::int c from stage_standings($1)",[stC])).rows[0].c===4);
await expectOk("delete a slot", orgDraws, "select delete_match($1)", [slot]);
await expectFail("delete_stage with matches refused", admin, "select delete_stage($1)", [stC], /has matches/);
await expectFail("changing a stage's format with matches refused", admin, "select save_stage($1,$2,'Friendly','knockout',1,1,0)", [stC,catC], /already has matches/);
await expectOk("renaming a stage with matches is fine", admin, "select save_stage($1,$2,'Friendly games','custom',1,1,0)", [stC,catC]);

// ---- stage order, delete
const catM = await mk("Order"); const s1=(await stagesOf(catM))[0].id;
const s2=(await as(admin,"select save_stage(null,$1,'B','custom',1,1,0) as id",[catM])).rows[0].id;
await expectOk("move stage up", admin, "select move_stage($1,-1)", [s2]);
check("order swapped", (await stagesOf(catM)).map(s=>s.name).join()==="B,Knockout");
await expectOk("delete empty stage", admin, "select delete_stage($1)", [s2]);

// ---- categories / tournaments
const starter = await expectOk("starter categories", admin, "select add_starter_categories($1)", [T]);
check("starter makes 10 categories each with a stage", (await su("select count(*)::int c from categories where tournament_id=$1 and name in ('Under 10','10–17','46–60','Above 60') ",[T]))[0].c===8 && (await su("select count(*)::int c from categories c where tournament_id=$1 and not exists (select 1 from stages s where s.category_id=c.id)",[T]))[0].c===0);
await expectFail("category with entries cannot be deleted", admin, "select delete_category($1)", [catKO], /entries/);
await expectFail("tournament with entries cannot be deleted", admin, "select delete_tournament($1)", [T], /entries/);
const T2 = (await as(admin,"select save_tournament(null,'table-tennis','Empty',2027,'2027-10-01',null,null,true) as id")).rows[0].id;
await as(admin,"select save_category(null,$1,'Tmp','M','singles',1,2,0)",[T2]);
await expectOk("empty tournament (with categories and stages) deleted", admin, "select delete_tournament($1)", [T2]);
check("its categories and stages are gone", (await su("select count(*)::int c from stages where category_id in (select id from categories where tournament_id=$1)",[T2]))[0].c===0);

// ---- reads
const anonRead = await as(null,"select count(*)::int c from tournaments");
check("anyone can read tournaments, stages and matches", anonRead.ok && (await as(null,"select count(*) from stages")).ok && (await as(null,"select count(*) from matches")).ok);
check("anon cannot write directly", !(await as(null,"insert into tournaments (sport,name,season,age_cutoff) values ('table-tennis','x',2026,'2026-10-01')")).ok);
check("authenticated cannot write directly", !(await as(admin,"insert into stages (category_id,seq,name,kind) values ($1,9,'x','custom')",[catC])).ok);
check("scorer cannot read entries (payment info)", (await as(orgScorer,"select count(*)::int c from registrations")).rows[0].c===0);
check("full organiser reads entries of own sport", (await as(orgFull,"select count(*)::int c from registrations")).rows[0].c>0);
check("badminton organiser sees no TT entries", (await as(orgBD,"select count(*)::int c from registrations")).rows[0].c===0);
check("auth_attempt not callable by users", !(await as(admin,"select auth_attempt('k',5,15)")).ok);
// ---- 0008: age counted today, T-shirt and photo
{
  const T3 = (await as(admin,"select save_tournament(null,'table-tennis','Age test',2026,'2020-01-01',null,null,true) as id")).rows[0].id;
  const c = (await as(admin,"select save_category(null,$1,'Under 20 today','M','singles',0,20,0) as id",[T3])).rows[0].id;
  const acc = await uid(); await su("insert into profiles (id,name,mobile,role) values ($1,'Age acc','9000000001','player')",[acc]);
  const today = (await su("select (now() at time zone 'Asia/Kolkata')::date d"))[0].d;
  const dobFor = (years, plusDays) => { const d = new Date(today); d.setUTCFullYear(d.getUTCFullYear()-years); d.setUTCDate(d.getUTCDate()+plusDays); return d.toISOString().slice(0,10); };
  // exactly 21 today (birthday today): too old. 21 tomorrow-birthday => still 20 today: eligible.
  const old = (await su("insert into players (account_id,name,dob,gender,relation) values ($1,'Turned21',$2,'M','self') returning id",[acc, dobFor(21,0)]))[0].id;
  const young = (await su("insert into players (account_id,name,dob,gender,relation) values ($1,'Turns21Tomorrow',$2,'M','self') returning id",[acc, dobFor(21,1)]))[0].id;
  await expectFail("age is counted today: turned 21 today is too old", acc, "select register_entry($1,$2,'')", [old, c], /not eligible/);
  await expectOk("age is counted today: turns 21 tomorrow is still 20", acc, "select register_entry($1,$2,'')", [young, c]);
  await expectOk("player sets T-shirt size and photo", acc, "select set_player_extras($1,'M','data:image/jpeg;base64,AAAA')", [young]);
  check("T-shirt and photo stored", (await su("select tshirt, photo from players where id=$1",[young]))[0].tshirt==="M");
  await expectFail("bad T-shirt size refused", acc, "select set_player_extras($1,'HUGE','')", [young], /size/);
  await expectFail("non-image photo refused", acc, "select set_player_extras($1,'M','http://x')", [young], /photo/);
  await expectFail("oversized photo refused", acc, "select set_player_extras($1,'M',$2)", [young, "data:image/jpeg;base64,"+"A".repeat(200100)], /photo/);
  await expectOk("both fields can be cleared", acc, "select set_player_extras($1,'','')", [young]);
  const other = await uid(); await su("insert into profiles (id,name,mobile,role) values ($1,'Other','9000000002','player')",[other]);
  await expectFail("another player cannot change them", other, "select set_player_extras($1,'L','')", [young], /not found/i);
  await expectFail("anonymous cannot change them", null, "select set_player_extras($1,'L','')", [young]);
  await expectOk("admin can", admin, "select set_player_extras($1,'XL','')", [young]);
}

// ---- 0009: best-of-N game scores, walkovers and retirements
{
  const cat = await mk("Best of 3"); const st = (await stagesOf(cat))[0].id;
  await expectFail("scorer cannot set best-of (needs setup perm)", orgScorer, "select save_stage($1,$2,'KO','knockout',1,1,0,3,11)", [st,cat], /permission/);
  await expectFail("best of 4 refused", admin, "select save_stage($1,$2,'KO','knockout',1,1,0,4,11)", [st,cat], /best of/i);
  await expectFail("9 points per game refused", admin, "select save_stage($1,$2,'KO','knockout',1,1,0,3,9)", [st,cat], /points per game/);
  await expectOk("stage set to best of 3, 11 points", admin, "select save_stage($1,$2,'KO','knockout',1,1,0,3,11)", [st,cat]);
  const row = (await su("select best_of, game_points from stages where id=$1",[st]))[0];
  check("best_of and game_points stored", row.best_of===3 && row.game_points===11);
  for (let i=0;i<4;i++) await as(players[i].acc,"select register_entry($1,$2,'')",[players[i].pl,cat]);
  await expectOk("generate 4-player knockout", admin, "select generate_stage($1)", [st]);
  await expectFail("best-of cannot change once matches exist", admin, "select save_stage($1,$2,'KO','knockout',1,1,0,5,11)", [st,cat], /already has matches/);
  const [a,b] = await su("select * from matches where stage_id=$1 and round=1 order by seq",[st]);
  const sc = (id,games,extra="") => as(orgScorer,"select save_score($1,0,0,'',$2::jsonb"+extra+")",[id,JSON.stringify(games)]);
  const bad = async (name, games, re) => { const r=await sc(a.id,games); check(name, !r.ok && re.test(r.error), r.ok?"(allowed!)":r.error); };
  await bad("game to 10 is not a game", [[10,5],[11,3]], /Game 1/);
  await bad("11-10 is not won by 2", [[11,10],[11,3]], /Game 1/);
  await bad("13-9 is too many points", [[13,9],[11,3]], /Game 1/);
  await bad("draw in a game", [[11,11],[11,3]], /Game 1/);
  await bad("only one game of best of 3", [[11,5]], /Nobody has won 2/);
  await bad("game after the match is decided", [[11,5],[11,6],[11,3]], /already decided before game 3/);
  await bad("four games in best of 3", [[11,5],[5,11],[11,5],[11,5]], /at most 3/);
  await bad("no games at all", [], /points of each game/);
  await bad("text in a game", [[11,"x"],[11,3]], /Game 1/);
  const none = await as(orgScorer,"select save_score($1,2,0,'')",[a.id]);
  check("final-only score is refused when the stage wants games", !none.ok && /points of each game/.test(none.error), none.error);
  await expectOk("11-7, 9-11, 12-10 -> 2-1", orgScorer, "select save_score($1,0,0,'',$2::jsonb)", [a.id, JSON.stringify([[11,7],[9,11],[12,10]])]);
  let r = (await su("select * from matches where id=$1",[a.id]))[0];
  check("games won are derived", r.score1===2 && r.score2===1 && r.winner_reg_id===a.p1_reg_id && r.status==="done" && r.result_type==="played");
  check("game points are stored", JSON.stringify(r.games)===JSON.stringify([[11,7],[9,11],[12,10]]));
  await expectOk("edit: player 2 wins 0-2", orgScorer, "select save_score($1,0,0,'',$2::jsonb)", [a.id, JSON.stringify([[5,11],[3,11]])]);
  r = (await su("select * from matches where id=$1",[a.id]))[0];
  check("edited result replaces the old one", r.score1===0 && r.score2===2 && r.winner_reg_id===a.p2_reg_id);
  await expectFail("walkover needs a winner", orgScorer, "select save_score($1,0,0,'',null,'walkover',null)", [b.id], /Choose who/);
  await expectOk("walkover for player 2", orgScorer, "select save_score($1,0,0,'',null,'walkover',2)", [b.id]);
  r = (await su("select * from matches where id=$1",[b.id]))[0];
  check("walkover is a 0-2 win with no games", r.score1===0 && r.score2===2 && r.games===null && r.winner_reg_id===b.p2_reg_id && r.result_type==="walkover");
  await expectOk("retirement: p1 leads 1-0, then p2 retires, p1 wins", orgScorer, "select save_score($1,0,0,'note',$2::jsonb,'retired',1)", [b.id, JSON.stringify([[11,4],[3,2]])]);
  r = (await su("select * from matches where id=$1",[b.id]))[0];
  check("retired: games kept, unfinished game counts for nobody, winner as chosen", r.score1===1 && r.score2===0 && r.winner_reg_id===b.p1_reg_id && r.result_type==="retired" && r.games.length===2);
  await expectFail("unknown result type", orgScorer, "select save_score($1,0,0,'',null,'abandoned',1)", [b.id], /Unknown result/);
  await expectOk("clear a result", orgScorer, "select clear_score($1)", [b.id]);
  r = (await su("select * from matches where id=$1",[b.id]))[0];
  check("clearing wipes games and result type", r.games===null && r.score1===null && r.status==="scheduled" && r.result_type==="played");
  // a stage with no best-of still takes final scores, plus walkover/retired
  const cat2 = await mk("Final only"); const st2 = (await stagesOf(cat2))[0].id;
  for (let i=0;i<2;i++) await as(players[i].acc,"select register_entry($1,$2,'')",[players[i].pl,cat2]);
  await as(admin,"select generate_stage($1)",[st2]);
  const f = (await su("select * from matches where stage_id=$1",[st2]))[0];
  await expectOk("final-only score still works", orgScorer, "select save_score($1,3,1,'')", [f.id]);
  await expectFail("final-only tie still refused", orgScorer, "select save_score($1,2,2,'')", [f.id], /level/);
  await expectOk("final-only walkover gives 1-0", orgScorer, "select save_score($1,0,0,'',null,'walkover',2)", [f.id]);
  r = (await su("select * from matches where id=$1",[f.id]))[0];
  check("final-only walkover", r.score1===0 && r.score2===1 && r.winner_reg_id===f.p2_reg_id);
  await expectOk("final-only retirement keeps given games", orgScorer, "select save_score($1,1,2,'',null,'retired',1)", [f.id]);
  r = (await su("select * from matches where id=$1",[f.id]))[0];
  check("retired winner can trail on games", r.winner_reg_id===f.p1_reg_id && r.score1===1 && r.score2===2);
  await expectFail("draws-only organiser cannot score games", orgDraws, "select save_score($1,0,0,'',$2::jsonb)", [a.id, JSON.stringify([[11,5],[11,3]])], /permission/);
  check("game_ok accepts 11-9 and 14-12", (await su("select game_ok(11,9,11) a, game_ok(14,12,11) b"))[0].a && (await su("select game_ok(14,12,11) b"))[0].b);
  check("game_ok rejects 14-11 and 10-3 at 11", !(await su("select game_ok(14,11,11) a"))[0].a && !(await su("select game_ok(10,3,11) a"))[0].a);
  check("game_ok at 21 accepts 21-19", (await su("select game_ok(21,19,21) a"))[0].a);
}

// ---- 0010: publish/lock, seeds, society-aware draw
{
  const cat = await mk("Seeded"); const st = (await stagesOf(cat))[0].id;
  const regs=[]; const soc=["A","A","A","B","B","B","C","C"];
  for (let i=0;i<8;i++) { await su("update players set society=$1 where id=$2",[soc[i],players[i].pl]); const r=await as(players[i].acc,"select register_entry($1,$2,'') as id",[players[i].pl,cat]); regs.push(r.rows[0].id); }
  await expectFail("scorer cannot set seeds", orgScorer, "select set_seed($1,1)", [regs[0]], /permission/);
  await expectFail("seed 0 refused", orgDraws, "select set_seed($1,0)", [regs[0]], /1 to 999/);
  await expectOk("seed 1", orgDraws, "select set_seed($1,1)", [regs[0]]);
  await expectOk("seed 2", orgDraws, "select set_seed($1,2)", [regs[1]]);
  await expectFail("duplicate seed refused", orgDraws, "select set_seed($1,2)", [regs[2]], /already/);
  check("seed bracket order for 8", (await su("select seed_slots(8) s"))[0].s.join()==="1,8,4,5,2,7,3,6");
  for (let trial=0; trial<8; trial++) {
    await as(orgDraws,"select clear_stage($1)",[st]);
    await as(orgDraws,"select publish_stage($1,false)",[st]);
    await as(orgDraws,"select generate_stage($1)",[st]);
    const ms = await su("select * from matches where stage_id=$1 and round=1 order by seq",[st]);
    const pos = (id)=>ms.findIndex(m=>m.p1_reg_id===id||m.p2_reg_id===id);
    const ok1 = ms.length===4 && pos(regs[0])===0 && pos(regs[1])===2;   // seeds 1 and 2 on opposite halves
    const same = ms.filter(m=>m.p2_reg_id && soc[regs.indexOf(m.p1_reg_id)]===soc[regs.indexOf(m.p2_reg_id)]).length;
    if (!ok1 || same>0) { check("seeded draw trial "+trial+" (same-society pairs: "+same+")", false); break; }
    if (trial===7) check("8 seeded draws: seeds 1 and 2 on opposite halves, no same-society pair in round 1", true);
  }
  await expectFail("unpublished draw cannot be published twice-empty", orgDraws, "select publish_stage($1,true)", [(await stagesOf(await mk("Empty")))[0].id], /Make the matches/);
  await expectOk("publish the draw", orgDraws, "select publish_stage($1,true)", [st]);
  await expectFail("published draw cannot be cleared", orgDraws, "select clear_stage($1)", [st], /locked/);
  const m1 = (await su("select * from matches where stage_id=$1 and not bye limit 1",[st]))[0];
  await expectFail("published draw: players cannot be swapped", orgDraws, "select save_match($1,null,$2,$3,'',1,null)", [m1.id, m1.p2_reg_id, m1.p1_reg_id], /locked/);
  await expectFail("published draw: match cannot be deleted", orgDraws, "select delete_match($1)", [m1.id], /locked/);
  await expectOk("scores still allowed when published", orgScorer, "select save_score($1,2,0,'')", [m1.id]);
  await expectFail("seeds frozen after the draw", orgDraws, "select set_seed($1,5)", [regs[3]], /started/);
  await expectOk("unpublish", orgDraws, "select publish_stage($1,false)", [st]);
  check("unpublished again: anonymous sees nothing", (await as(null,"select * from matches where stage_id=$1",[st])).rows.length===0);
  // odd counts with seeds: 5 entries, 1 seed -> byes go to the top seed
  const cat5 = await mk("Seeded 5"); const st5=(await stagesOf(cat5))[0].id; const r5=[];
  for (let i=0;i<5;i++) { const r=await as(players[i].acc,"select register_entry($1,$2,'') as id",[players[i].pl,cat5]); r5.push(r.rows[0].id); }
  await as(orgDraws,"select set_seed($1,1)",[r5[4]]);
  await expectOk("generate seeded 5-player knockout", orgDraws, "select generate_stage($1)", [st5]);
  const ms5 = await su("select * from matches where stage_id=$1 order by seq",[st5]);
  check("5 seeded entries: 4 slots in round 1, 3 byes, top seed has a bye", ms5.length===4 && ms5.filter(m=>m.bye).length===3 && ms5.find(m=>m.bye&&m.p1_reg_id===r5[4]));
}

// ---- 0011: team events
{
  const catT = (await expectOk("admin creates a team category", admin, "select save_category(null,$1,'Societies','X','team',0,120,0) as id", [T])).rows[0].id;
  const stT = (await stagesOf(catT))[0].id;
  check("a new team category starts with a bo3 team stage", (await stagesOf(catT))[0].tie_format==="bo3");
  await expectFail("players cannot enter a team category themselves", players[0].acc, "select register_entry($1,$2,'')", [players[0].pl,catT], /organiser/);
  await expectFail("scorer cannot add teams", orgScorer, "select save_team(null,$1,'Kumar Park','Kumar Park',array['A','B'])", [catT], /permission/);
  const ids=[];
  for (const [n,so] of [["Kumar Park","Kumar Park"],["Warje Gaon","Warje"],["Sai Heights","Sai"],["Green Acres","Green"]]) {
    const r = await expectOk("organiser adds team "+n, orgFull, "select save_team(null,$1,$2,$3,array['P1','P2','P3 ','']) as id", [catT,n,so]); ids.push(r.rows[0].id);
  }
  await expectFail("duplicate team name refused", orgFull, "select save_team(null,$1,' kumar park ','x',array[]::text[])", [catT], /already/);
  await expectFail("team in a singles category refused", orgFull, "select save_team(null,$1,'X','',array[]::text[])", [catRR], /not a team/);
  check("each team is an entry with 3 members (blank ignored)", (await su("select count(*)::int c from registrations where category_id=$1 and team_id is not null",[catT]))[0].c===4
    && (await su("select count(*)::int c from team_members where team_id=$1",[ids[0]]))[0].c===3);
  const le = (await as(null,"select * from list_entries() where category_id=$1 order by name",[catT])).rows;
  check("public entry names are team names", le.map(r=>r.name).join()==="Green Acres,Kumar Park,Sai Heights,Warje Gaon");
  await expectFail("bad tie format refused", admin, "select save_stage($1,$2,'KO','knockout',1,1,0,null,11,'bo9')", [stT,catT], /team match format/);
  await expectOk("team stage defaults to bo3 ties", admin, "select save_stage($1,$2,'KO','knockout',1,1,0,null,11,null)", [stT,catT]);
  check("tie format stored", (await su("select tie_format from stages where id=$1",[stT]))[0].tie_format==="bo3");
  check("non-team stage never has a tie format", (await su("select tie_format from stages where category_id=$1",[catRR])).every(r=>r.tie_format===null));
  await expectOk("generate team knockout", orgDraws, "select generate_stage($1)", [stT]);
  await expectFail("teams cannot be added after the draw", orgFull, "select save_team(null,$1,'Late','',array[]::text[])", [catT], /started/);
  await expectFail("team in a match cannot be deleted", orgFull, "select delete_team($1)", [ids[0]], /already in a match/);
  const sf = await su("select * from matches where stage_id=$1 and round=1 order by seq",[stT]);
  check("2 semi-finals", sf.length===2);
  await expectFail("plain score refused for a team match", orgScorer, "select save_score($1,2,1,'')", [sf[0].id], /rubber/);
  await expectFail("rubber 4 does not exist in bo3", orgScorer, "select save_rubber($1,4,'a','b',2,0)", [sf[0].id], /3 rubbers/);
  await expectFail("rubber cannot end level", orgScorer, "select save_rubber($1,1,'a','b',1,1)", [sf[0].id], /level/);
  await expectFail("draws-only organiser cannot score rubbers", orgDraws, "select save_rubber($1,1,'a','b',2,0)", [sf[0].id], /permission/);
  await expectOk("rubber 1 to team 1", orgScorer, "select save_rubber($1,1,'P1','Q1',2,0)", [sf[0].id]);
  let m = (await su("select * from matches where id=$1",[sf[0].id]))[0];
  check("one rubber does not finish the tie", m.status==="scheduled" && m.score1===null);
  await expectOk("rubber 2 to team 2", orgScorer, "select save_rubber($1,2,'P2','Q2',0,2)", [sf[0].id]);
  m = (await su("select * from matches where id=$1",[sf[0].id]))[0];
  check("1-1 is not finished", m.status==="scheduled");
  await expectOk("doubles rubber to team 1", orgScorer, "select save_rubber($1,3,'P1 & P2','Q1 & Q2',2,1)", [sf[0].id]);
  m = (await su("select * from matches where id=$1",[sf[0].id]))[0];
  check("2-1 ends the tie: winner is team 1", m.status==="done" && m.score1===2 && m.score2===1 && m.winner_reg_id===m.p1_reg_id);
  check("rubber kinds follow the format", (await su("select string_agg(kind,',' order by seq) k from rubbers where match_id=$1",[sf[0].id]))[0].k==="singles,singles,doubles");
  await expectOk("a rubber can be corrected: rubber 3 to team 2 makes it 1-2", orgScorer, "select save_rubber($1,3,'P1 & P2','Q1 & Q2',0,2)", [sf[0].id]);
  m = (await su("select * from matches where id=$1",[sf[0].id]))[0];
  check("tie flips to team 2", m.score1===1 && m.score2===2 && m.winner_reg_id===m.p2_reg_id);
  await expectOk("clear the tie", orgScorer, "select clear_score($1)", [sf[0].id]);
  check("clearing removes rubbers", (await su("select count(*)::int c from rubbers where match_id=$1",[sf[0].id]))[0].c===0);
  await expectOk("walkover works for a team match", orgScorer, "select save_score($1,0,0,'',null,'walkover',1)", [sf[0].id]);
  m = (await su("select * from matches where id=$1",[sf[0].id]))[0];
  check("team walkover is 2-0 rubbers", m.score1===2 && m.score2===0 && m.result_type==="walkover");
  // best-of-3 games per rubber, bo5s format
  await expectOk("clear stage", orgDraws, "select clear_stage($1)", [stT]);
  await expectOk("stage: five singles, best of 3 games per rubber", admin, "select save_stage($1,$2,'KO','knockout',1,1,0,3,11,'bo5s')", [stT,catT]);
  await as(orgDraws,"select generate_stage($1)",[stT]);
  const sf2 = await su("select * from matches where stage_id=$1 order by seq",[stT]);
  await expectFail("best-of-3 rubber must have the winner on 2 games", orgScorer, "select save_rubber($1,1,'a','b',3,0)", [sf2[0].id], /best of 3/);
  for (let i=1;i<=3;i++) await as(orgScorer,"select save_rubber($1,$2,'a','b',2,1)",[sf2[0].id,i]);
  m = (await su("select * from matches where id=$1",[sf2[0].id]))[0];
  check("bo5s: three rubbers decide it", m.status==="done" && m.score1===3 && m.score2===0);
  await expectFail("no rubber after the tie is decided", orgScorer, "select save_rubber($1,4,'a','b',2,0)", [sf2[0].id], /already decided/);
  check("rubbers hidden while the stage is a draft", (await as(null,"select * from rubbers where match_id=$1",[sf2[0].id])).rows.length===0);
  await as(orgDraws,"select publish_stage($1,true)",[stT]);
  check("rubbers visible once published", (await as(null,"select * from rubbers where match_id=$1",[sf2[0].id])).rows.length===3);
}

// ---- 0012: Swiss, double elimination, third place
{
  const setup = async (label, n) => { const c = await mk(label); const st = (await stagesOf(c))[0].id; const regs=[];
    for (let i=0;i<n;i++) { const r=await as(players[i].acc,"select register_entry($1,$2,'') as id",[players[i].pl,c]); regs.push(r.rows[0].id); } return {c,st,regs}; };
  const play = async (st, pickP1) => { const ms = await su("select * from matches where stage_id=$1 and status<>'done' and not bye order by round, seq",[st]);
    for (const m of ms) await as(orgScorer,"select save_score($1,$2,$3,'')",[m.id, pickP1(m)?2:0, pickP1(m)?0:2]); return ms.length; };
  // ---- Swiss, 5 players (odd), 3 rounds
  { const {c,st} = await setup("Swiss",5);
    await expectFail("bad Swiss rounds refused", admin, "select save_stage($1,$2,'S','swiss',1,1,0,null,11,null,21,false)", [st,c], /1 and 20/);
    await expectOk("stage becomes Swiss with 3 rounds", admin, "select save_stage($1,$2,'S','swiss',1,1,0,null,11,null,3,false)", [st,c]);
    check("rounds stored", (await su("select kind, rounds from stages where id=$1",[st]))[0].rounds===3);
    await expectOk("Swiss round 1", orgDraws, "select generate_stage($1)", [st]);
    let ms = await su("select * from matches where stage_id=$1 and round=1",[st]);
    check("round 1: 2 matches and 1 bye", ms.length===3 && ms.filter(m=>m.bye).length===1);
    await expectFail("next round needs results", orgDraws, "select generate_stage($1)", [st], /Finish every match/);
    await play(st, ()=>true);
    for (const r of [2,3]) { await expectOk("Swiss round "+r, orgDraws, "select generate_stage($1)", [st]); await play(st, ()=>true); }
    await expectFail("only 3 rounds", orgDraws, "select generate_stage($1)", [st], /All 3 Swiss rounds/);
    const all = await su("select * from matches where stage_id=$1 and not bye",[st]);
    const pairs = new Set(all.map(m=>[m.p1_reg_id,m.p2_reg_id].sort().join()));
    check("nobody meets twice in 3 rounds of 5", pairs.size===all.length);
    const byes = await su("select p1_reg_id from matches where stage_id=$1 and bye",[st]);
    check("3 byes go to 3 different players", byes.length===3 && new Set(byes.map(b=>b.p1_reg_id)).size===3);
    await expectOk("publish for the public table", orgDraws, "select publish_stage($1,true)", [st]);
    const tab = (await as(null,"select * from stage_standings($1) order by rank",[st])).rows;
    check("table counts byes as wins", tab.length===5 && tab.every(r=>r.played===3) && tab.reduce((a,r)=>a+r.won,0)===all.length+3);
    await expectFail("scores of an earlier round are locked once the next round exists", orgScorer, "select save_score($1,2,0,'')", [all[0].id], /next round/);
  }
  // ---- Swiss then a next stage takes the top players
  { const {c,st} = await setup("Swiss to KO",4);
    await as(admin,"select save_stage($1,$2,'S','swiss',1,1,2,null,11,null,2,false)",[st,c]);
    const st2 = (await as(admin,"select save_stage(null,$1,'Final','knockout',1,1,0) as id",[c])).rows[0].id;
    await as(orgDraws,"select generate_stage($1)",[st]); await play(st,()=>true);
    await expectFail("next stage waits for all Swiss rounds", orgDraws, "select generate_stage($1)", [st2], /Make all 2 rounds/);
    await as(orgDraws,"select generate_stage($1)",[st]); await play(st,()=>true);
    await expectOk("top 2 of the Swiss go to the final", orgDraws, "select generate_stage($1)", [st2]);
    check("final has 2 players", (await su("select * from matches where stage_id=$1",[st2])).length===1);
  }
  // ---- double elimination, 4 players, favourites win; then a decider
  { const {c,st,regs} = await setup("Double",4);
    await as(admin,"select save_stage($1,$2,'D','double_elim',1,1,5)",[st,c]);
    check("double elimination never advances anyone", (await su("select advance from stages where id=$1",[st]))[0].advance===0);
    await expectOk("round 1", orgDraws, "select generate_stage($1)", [st]);
    await play(st, ()=>true);
    await expectOk("round 2: winners and losers brackets", orgDraws, "select generate_stage($1)", [st]);
    let ms = await su("select round_label from matches where stage_id=$1 and round=2 order by seq",[st]);
    check("round 2 has a winners match and a losers match", ms.length===2 && ms.some(m=>/Winners/.test(m.round_label)) && ms.some(m=>/Losers/.test(m.round_label)));
    await play(st, ()=>true);
    await expectOk("round 3: the unbeaten player waits, one-defeat players meet", orgDraws, "select generate_stage($1)", [st]);
    ms = await su("select round_label from matches where stage_id=$1 and round=3",[st]);
    check("round 3 is one losers match", ms.length===1 && /Losers/.test(ms[0].round_label));
    await play(st, ()=>true);
    await expectOk("grand final", orgDraws, "select generate_stage($1)", [st]);
    ms = await su("select * from matches where stage_id=$1 and round=4",[st]);
    check("grand final: unbeaten v one-defeat", ms.length===1 && ms[0].round_label==="Grand final");
    await as(orgScorer,"select save_score($1,0,2,'')",[ms[0].id]);   // the one-defeat player wins: both have one defeat
    await expectOk("decider", orgDraws, "select generate_stage($1)", [st]);
    ms = await su("select * from matches where stage_id=$1 and round=5",[st]);
    check("decider between the two", ms.length===1 && ms[0].round_label==="Decider");
    await as(orgScorer,"select save_score($1,2,0,'')",[ms[0].id]);
    await expectFail("then there is a champion", orgDraws, "select generate_stage($1)", [st], /champion/);
  }
  // ---- double elimination, 5 players: byes are not defeats
  { const {c,st} = await setup("Double 5",5);
    await as(admin,"select save_stage($1,$2,'D','double_elim',1,1,0)",[st,c]);
    await as(orgDraws,"select generate_stage($1)",[st]);
    let rounds=1;
    for (; rounds<12; rounds++) { await play(st, ()=>true); const r = await as(orgDraws,"select generate_stage($1)",[st]); if (!r.ok) { check("5-player double elimination ends with a champion (after "+rounds+" rounds)", /champion/.test(r.error), r.error); break; } }
    check("finished within 12 rounds", rounds<12);
  }
  // ---- third place
  { const {c,st,regs} = await setup("Third",4);
    await as(admin,"select save_stage($1,$2,'K','knockout',1,1,0,null,11,null,null,true)",[st,c]);
    check("third_place stored", (await su("select third_place from stages where id=$1",[st]))[0].third_place===true);
    await as(orgDraws,"select generate_stage($1)",[st]);
    const semis = await su("select * from matches where stage_id=$1 and round=1 order by seq",[st]);
    await play(st, ()=>true);
    await expectOk("final and third-place match", orgDraws, "select generate_stage($1)", [st]);
    const r2 = await su("select * from matches where stage_id=$1 and round=2 order by seq",[st]);
    const third = r2.find(m=>m.third_place);
    check("round 2 has a final and a third-place match", r2.length===2 && !!third && r2.some(m=>!m.third_place));
    check("third place is between the semi-final losers", [third.p1_reg_id,third.p2_reg_id].sort().join()===[semis[0].p2_reg_id,semis[1].p2_reg_id].sort().join());
    await expectFail("final needs both matches done", orgDraws, "select generate_stage($1)", [st], /Finish every match/);
    await play(st, ()=>true);
    await expectFail("after final and third place: champion, no extra match", orgDraws, "select generate_stage($1)", [st], /champion/);
    check("no extra matches were made", (await su("select * from matches where stage_id=$1",[st])).length===4);
    const no3 = await setup("No third",4);
    await as(orgDraws,"select generate_stage($1)",[no3.st]); await play(no3.st,()=>true); await as(orgDraws,"select generate_stage($1)",[no3.st]);
    check("without the option there is only a final", (await su("select * from matches where stage_id=$1 and round=2",[no3.st])).length===1);
  }
}

// ---- account deletion (0013)
{
  const accA = await uid(), accB = await uid();
  await su("insert into profiles (id,name,mobile,role) values ($1,'Del A','9123400001','player'),($2,'Del B','9123400002','player')",[accA,accB]);
  const plA = (await su("insert into players (account_id,name,dob,gender,society,relation,tshirt) values ($1,'Del A','1990-01-01','M','Soc','self','L') returning id",[accA]))[0].id;
  const plB = (await su("insert into players (account_id,name,dob,gender,relation) values ($1,'Del B','1991-01-01','M','self') returning id",[accB]))[0].id;
  const plA2 = (await su("insert into players (account_id,name,dob,gender,relation) values ($1,'Del A kid','2015-01-01','M','child') returning id",[accA]))[0].id;
  const cD = (await as(admin,"select save_category(null,$1,'Del cat','M','singles',0,99,0) as id",[T])).rows[0].id;
  const cE = (await as(admin,"select save_category(null,$1,'Del cat 2','M','singles',0,99,0) as id",[T])).rows[0].id;
  const rA = (await as(accA,"select register_entry($1,$2,'') as id",[plA,cD])).rows[0].id;
  const rB = (await as(accB,"select register_entry($1,$2,'') as id",[plB,cD])).rows[0].id;
  const rKid = (await as(accA,"select register_entry($1,$2,'') as id",[plA2,cE])).rows[0].id;
  await su("insert into matches (category_id, stage_id, round, round_label, seq, p1_reg_id, p2_reg_id, status) select $1, id, 1, 'Final', 1, $2, $3, 'scheduled' from stages where category_id=$1 limit 1",[cD,rA,rB]);
  await expectFail("a player cannot call erase_account", accB, "select erase_account($1)", [accA]);
  await expectFail("anonymous cannot call erase_account", null, "select erase_account($1)", [accA]);
  await su("select erase_account($1)",[accA]);
  const a = (await su("select * from players where id=$1",[plA]))[0];
  check("player in a match is kept but anonymised", a && a.name==="Deleted player" && a.account_id===null && a.society==="" && a.tshirt==="" && String(a.dob).includes("2000"));
  check("entry in a match is kept", (await su("select 1 from registrations where id=$1",[rA])).length===1);
  check("child with no matches is deleted with its entry", (await su("select 1 from players where id=$1",[plA2])).length===0 && (await su("select 1 from registrations where id=$1",[rKid])).length===0);
  check("other account untouched", (await su("select name from players where id=$1",[plB]))[0].name==="Del B");
  await su("select erase_account($1)",[accA]);
  check("erase_account is safe to repeat", (await su("select 1 from players where id=$1",[plA])).length===1);
  await su("delete from profiles where id=$1",[accA]);
  check("profile can be deleted afterwards", (await su("select 1 from profiles where id=$1",[accA])).length===0);
  check("kept player survives profile deletion", (await su("select 1 from players where id=$1",[plA])).length===1);
  await su("insert into deletion_requests (mobile,name) values ('9123400009','Zed')");
  const rq = (await su("select id from deletion_requests"))[0].id;
  check("player cannot read deletion requests", (await as(accB,"select * from deletion_requests")).ok===false || (await as(accB,"select * from deletion_requests")).rows.length===0);
  check("admin reads deletion requests", (await as(admin,"select * from deletion_requests")).rows.length===1);
  await expectFail("player cannot dismiss a request", accB, "select dismiss_deletion_request($1)", [rq], /admin/);
  await expectOk("admin dismisses a request", admin, "select dismiss_deletion_request($1)", [rq]);
  check("request marked handled", (await su("select handled_at from deletion_requests"))[0].handled_at!==null);
}

// ---- 0014: info, config, announcements, partners, receipts, staff entry, import
{
  const mkP = async (n, mob, dob, g) => { const a = await uid(); await su("insert into profiles (id,name,mobile,role) values ($1,$2,$3,'player')",[a,n,mob]);
    const p = (await su("insert into players (account_id,name,dob,gender,relation) values ($1,$2,$3,$4,'self') returning id",[a,n,dob,g]))[0].id; return {a,p}; };
  const A = await mkP("Pa A","9300000001","1990-01-01","M"), B = await mkP("Pa B","9300000002","1991-01-01","M");
  const C = await mkP("Pa C","9300000003","1992-01-01","M"), W = await mkP("Pa Woman","9300000004","1992-01-01","F");
  const T2 = (await as(admin,"select save_tournament(null,'table-tennis','Info 2026',2026,'2026-10-01',null,null,true) as id")).rows[0].id;
  const cS = (await as(admin,"select save_category(null,$1,'Men singles 14','M','singles',18,60,100) as id",[T2])).rows[0].id;
  const cD = (await as(admin,"select save_category(null,$1,'Men doubles 14','M','doubles',18,60,200) as id",[T2])).rows[0].id;
  // tournament info
  await expectOk("setup organiser sets tournament info", orgFull, "select set_tournament_info($1,'Warje hall','About','Rules','Ravi','9999999999')", [T2]);
  check("info saved", (await su("select venue,contact_name from tournaments where id=$1",[T2]))[0].venue==="Warje hall");
  await expectFail("scorer cannot set info", orgScorer, "select set_tournament_info($1,'x','','','','')", [T2], /permission/);
  await expectFail("player cannot set info", A.a, "select set_tournament_info($1,'x','','','','')", [T2]);
  // config
  await expectOk("admin saves config", admin, "select save_config('contact_email', to_jsonb('a@b.in'::text))");
  await expectFail("organiser cannot save config", orgFull, "select save_config('org_name', to_jsonb('x'::text))", [], /admin/);
  await expectFail("unknown config key refused", admin, "select save_config('zzz', to_jsonb('x'::text))", [], /Unknown/);
  check("anyone reads config", (await as(null,"select * from app_config")).rows.length===1);
  // announcements
  await expectFail("player cannot post", A.a, "select post_announcement(null,'Hi','x')");
  await expectFail("organiser cannot post to everyone", orgFull, "select post_announcement(null,'Hi','x')", [], /admin/);
  const an = (await expectOk("organiser posts for own tournament", orgFull, "select post_announcement($1,'Start 9am','Be early') as id", [T2])).rows[0].id;
  await expectFail("badminton organiser cannot post for TT", orgBD, "select post_announcement($1,'x','y')", [T2]);
  await expectOk("admin posts to everyone", admin, "select post_announcement(null,'Welcome','Hello')");
  {const q=await as(null,"select * from announcements"); check("anon reads announcements", q.ok && q.rows.length===2, q.error);}
  await expectOk("organiser archives own", orgFull, "select archive_announcement($1,true)", [an]);
  {const q=await as(null,"select * from announcements"); check("archived hidden from public", q.ok && q.rows.length===1, q.error);}
  // sponsors
  await expectFail("organiser cannot save sponsor", orgFull, "select save_sponsor(null,null,'X','','',true)", [], /admin/);
  await expectOk("admin saves sponsor", admin, "select save_sponsor(null,null,'Shop','https://x.in','',true)");
  await expectFail("bad sponsor link", admin, "select save_sponsor(null,null,'Shop','x.in','',true)", [], /link/);
  // singles entry, payments, receipts
  const rS = (await expectOk("A enters singles", A.a, "select register_entry($1,$2,'') as id",[A.p,cS])).rows[0].id;
  await expectFail("player cannot record payment", A.a, "select record_payment($1,true,'cash','')", [rS]);
  await expectFail("scorer cannot record payment", orgScorer, "select record_payment($1,true,'cash','')", [rS], /permission/);
  await expectFail("bad payment mode", orgFull, "select record_payment($1,true,'gold','')", [rS], /how/);
  await expectOk("organiser records payment", orgFull, "select record_payment($1,true,'upi','UTR1')", [rS]);
  const r1 = (await su("select * from registrations where id=$1",[rS]))[0];
  check("receipt number given", /^TLX-\d\d-\d{5}$/.test(r1.receipt_no) && r1.paid && r1.paid_mode==="upi" && r1.paid_ref==="UTR1");
  await expectOk("mark unpaid", orgFull, "select record_payment($1,false)", [rS]);
  await expectOk("mark paid again", orgFull, "select record_payment($1,true,'cash','')", [rS]);
  check("receipt number is kept", (await su("select receipt_no from registrations where id=$1",[rS]))[0].receipt_no===r1.receipt_no);
  await expectFail("refund above the fee refused", orgFull, "select refund_entry($1,500,'x')", [rS], /refund/);
  await expectOk("partial refund", orgFull, "select refund_entry($1,40,'late withdrawal')", [rS]);
  check("refund stored", (await su("select refunded_amount from registrations where id=$1",[rS]))[0].refunded_amount===40);
  await expectFail("unpaid entry cannot be refunded", orgFull, "select refund_entry((select id from registrations where id<>$1 limit 1),10,'')", [rS]);
  // doubles partner approval
  await expectFail("player cannot enter doubles directly", A.a, "select register_entry($1,$2,'Pa B')", [A.p,cD], /approval/);
  const cands = (await expectOk("partner candidates", A.a, "select * from partner_candidates($1,$2)", [cD, A.p])).rows;
  check("candidates exclude self and the woman", cands.some(x=>x.id===B.p) && !cands.some(x=>x.id===A.p) && !cands.some(x=>x.id===W.p));
  await expectFail("cannot list candidates for someone else's player", C.a, "select * from partner_candidates($1,$2)", [cD, A.p]);
  await expectFail("ineligible partner refused", A.a, "select request_partner($1,$2,$3)", [A.p,cD,W.p], /not eligible/);
  check("request goes pending", (await expectOk("A asks B", A.a, "select request_partner($1,$2,$3) as s",[A.p,cD,B.p])).rows[0].s==="pending");
  const rq = (await su("select id from partner_requests where status='pending'"))[0].id;
  await expectFail("second request refused", A.a, "select request_partner($1,$2,$3)", [A.p,cD,C.p], /already asked/);
  check("no entry before approval", (await su("select 1 from registrations where category_id=$1",[cD])).length===0);
  check("partner can read the request", (await as(B.a,"select * from partner_requests")).rows.length===1);
  check("stranger cannot read the request", (await as(C.a,"select * from partner_requests")).rows.length===0);
  await expectFail("requester cannot approve own request", A.a, "select respond_partner($1,true)", [rq], /invited/);
  await expectFail("stranger cannot approve", C.a, "select respond_partner($1,true)", [rq], /invited/);
  await expectOk("B approves", B.a, "select respond_partner($1,true)", [rq]);
  const dr = (await su("select * from registrations where category_id=$1",[cD]));
  check("one entry with linked partner", dr.length===1 && dr[0].player_id===A.p && dr[0].partner_player_id===B.p && dr[0].partner_name==="Pa B");
  check("partner owner can read the entry", (await as(B.a,"select * from registrations where category_id=$1",[cD])).rows.length===1);
  await expectFail("answered request cannot be answered again", B.a, "select respond_partner($1,true)", [rq], /already/);
  await expectFail("partner already in a pair cannot be asked", C.a, "select request_partner($1,$2,$3)", [C.p,cD,B.p], /already entered/);
  // decline + cancel
  const C2 = await mkP("Pa D","9300000005","1993-01-01","M");
  await expectOk("C asks D", C.a, "select request_partner($1,$2,$3)", [C.p,cD,C2.p]);
  const rq2 = (await su("select id from partner_requests where status='pending'"))[0].id;
  await expectOk("D declines", C2.a, "select respond_partner($1,false)", [rq2]);
  check("declined, no entry", (await su("select 1 from registrations where category_id=$1",[cD])).length===1);
  await expectOk("C asks D again", C.a, "select request_partner($1,$2,$3)", [C.p,cD,C2.p]);
  const rq3 = (await su("select id from partner_requests where status='pending'"))[0].id;
  await expectFail("partner cannot cancel", C2.a, "select cancel_partner_request($1)", [rq3], /asked/);
  await expectOk("requester cancels", C.a, "select cancel_partner_request($1)", [rq3]);
  // same account (parent + child) enters at once
  const kid = (await su("insert into players (account_id,name,dob,gender,relation) values ($1,'Pa C son','1995-01-01','M','child') returning id",[C.a]))[0].id;
  check("same account pair is entered at once", (await expectOk("C pairs own players", C.a, "select request_partner($1,$2,$3) as s",[C.p,cD,kid])).rows[0].s==="entered");
  // staff walk-in
  await expectFail("scorer cannot add walk-in", orgScorer, "select staff_add_entry($1,null,'Walk In','1990-02-02','M','','',  '',false,'')", [cS], /permission/);
  await expectFail("player cannot add walk-in", A.a, "select staff_add_entry($1,null,'Walk In','1990-02-02','M','','', '',false,'')", [cS]);
  const w1 = (await expectOk("organiser adds a walk-in (paid cash)", orgFull, "select staff_add_entry($1,null,'Walk In','1990-02-02','M','Soc','9000000000','',true,'cash') as id",[cS])).rows[0].id;
  check("walk-in has no account and is paid with receipt", (await su("select p.account_id, r.paid, r.receipt_no from registrations r join players p on p.id=r.player_id where r.id=$1",[w1]))[0].paid);
  await expectFail("walk-in too young refused", orgFull, "select staff_add_entry($1,null,'Kid','2015-02-02','M','','','',false,'')", [cS], /not eligible/);
  await expectFail("doubles walk-in needs partner", orgFull, "select staff_add_entry($1,null,'Walk Two','1990-02-02','M','','','',false,'')", [cD], /partner/);
  await expectOk("doubles walk-in with typed partner", orgFull, "select staff_add_entry($1,null,'Walk Two','1990-02-02','M','','','Outside Guy',false,'')", [cD]);
  await expectFail("badminton organiser cannot add walk-in to TT", orgBD, "select staff_add_entry($1,null,'Z','1990-02-02','M','','','',false,'')", [cS]);
  // import
  const rows = JSON.stringify([
    {name:"Imp One",dob:"1988-03-03",gender:"M",society:"S1",phone:"9111111111",category:"Men singles 14",paid:"yes"},
    {name:"Imp Two",dob:"1989-03-03",gender:"F",category:"Men singles 14"},
    {name:"",dob:"1989-03-03",gender:"M"},
    {name:"Imp Four",dob:"not a date",gender:"M"},
    {name:"Imp Five",dob:"1990-03-03",gender:"M",category:"Nope"},
    {name:"Imp One",dob:"1988-03-03",gender:"M",category:"Men singles 14"},
    {name:"Imp Six",dob:"1990-03-03",gender:"M"}
  ]);
  const imp = (await expectOk("import runs", orgFull, "select staff_import($1,$2::jsonb) as r",[T2,rows])).rows[0].r;
  check("import counts", imp.players_created===2 && imp.entries_created===1 && imp.skipped.length===5, JSON.stringify(imp));
  await expectFail("scorer cannot import", orgScorer, "select staff_import($1,'[]'::jsonb)", [T2], /permission/);
  await expectFail("over 500 rows refused", orgFull, "select staff_import($1,$2::jsonb)", [T2, JSON.stringify(Array.from({length:501},()=>({})))], /500/);
}

// ---- 0015: activity log (rows written by the triggers while earlier tests ran are checked here after a fresh action)
{
  const rr = (await su("select id from registrations limit 1"))[0].id;
  await as(orgFull,"select record_payment($1,true,'cash','')",[rr]);
  await as(admin,"select save_sponsor(null,null,'Logged','','',true)");
  const q = await as(admin,"select * from activity_log order by id desc limit 5");
  check("admin reads the log", q.ok && q.rows.length>0, q.error);
  check("player cannot read the log", (await as(players[0].acc,"select * from activity_log")).rows?.length===0);
  check("anon cannot read the log", (await as(null,"select * from activity_log")).ok===false);
  check("a payment was logged with the actor", (await su("select 1 from activity_log where subject='registrations' and summary like '%marked paid%' and actor_name<>''")).length>0);
  check("sponsor change was logged", (await su("select 1 from activity_log where subject='sponsors'")).length>0);
  await su("select log_event($1,'reset_pin','player','Reset PIN for X')",[admin]);
  check("named event logged", (await su("select 1 from activity_log where action='reset_pin'")).length===1);
  check("organiser cannot call log_event", (await as(orgFull,"select log_event($1,'x','y','z')",[admin])).ok===false);
}

// ---- 0015: erase_account clears partner links
{
  const mk = async (n, mob) => { const a = await uid(); await su("insert into profiles (id,name,mobile,role) values ($1,$2,$3,'player')",[a,n,mob]);
    return { a, p: (await su("insert into players (account_id,name,dob,gender,relation) values ($1,$2,'1990-01-01','M','self') returning id",[a,n]))[0].id }; };
  const X = await mk("Erase X","9400000001"), Y = await mk("Erase Y","9400000002");
  const T3 = (await as(admin,"select save_tournament(null,'table-tennis','Erase T',2026,'2026-10-01',null,null,true) as id")).rows[0].id;
  const cd = (await as(admin,"select save_category(null,$1,'Erase doubles','M','doubles',18,60,0) as id",[T3])).rows[0].id;
  await as(X.a,"select request_partner($1,$2,$3)",[X.p,cd,Y.p]);
  const rq = (await su("select id from partner_requests where category_id=$1",[cd]))[0].id;
  await as(Y.a,"select respond_partner($1,true)",[rq]);
  await su("insert into activity_log (actor_id,actor_name,actor_role,action,subject,subject_id,summary) values ($1,'Erase Y','player','update','players',$2,'Erase Y')",[Y.a,Y.p]);
  await db.exec("select set_config('request.jwt.claim.sub','',false)"); // the sign-in function calls this with no user, so nothing new is logged
  await su("select erase_account($1)",[Y.a]);
  check("erased player's name is gone from the activity log", (await su("select 1 from activity_log where actor_name='Erase Y' or summary='Erase Y'")).length===0);
  const reg = (await su("select partner_name, partner_player_id from registrations where category_id=$1",[cd]))[0];
  check("partner's name removed from the pair's entry", reg.partner_name==="Deleted player" && reg.partner_player_id===null);
  check("partner requests of the erased player are gone", (await su("select 1 from partner_requests where partner_player_id=$1",[Y.p])).length===0);
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
