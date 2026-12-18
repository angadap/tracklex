// Group setup helpers (group sizes, top N advance), stage state, fresh-category check and knockout placings.
const mem = {}; globalThis.localStorage = { getItem:k=>mem[k]??null, setItem:(k,v)=>{mem[k]=String(v)}, removeItem:k=>{delete mem[k]} };
globalThis.sessionStorage = { getItem:k=>mem["s:"+k]??null, setItem:(k,v)=>{mem["s:"+k]=String(v)}, removeItem:k=>{delete mem["s:"+k]} };
const db = await import(new URL("../../src/lib/db.js", import.meta.url).href);
let pass=0, fail=0;
const t=(name,res,expectOk)=>{ const good=res.ok===expectOk; good?pass++:fail++; console.log(good?"PASS":"FAIL", name, res.ok?"(allowed)":"("+res.error+")"); };
const is=(name,a,b)=>{ const good=JSON.stringify(a)===JSON.stringify(b); good?pass++:fail++; console.log(good?"PASS":"FAIL", name, good?"":`got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); };

// ---- pure helpers
is("8 players in groups of 4", db.groupPlan(8,4), {groups:2,sizes:[4,4]});
is("10 players in groups of 4", db.groupPlan(10,4), {groups:3,sizes:[4,3,3]});
is("12 players in groups of 3", db.groupPlan(12,3), {groups:4,sizes:[3,3,3,3]});
is("7 players in groups of 3", db.groupPlan(7,3), {groups:3,sizes:[3,2,2]});
is("group size larger than the field is one group", db.groupPlan(5,9), {groups:1,sizes:[5]});
is("every group keeps at least 2 players", Math.min(...db.groupPlan(9,8).sizes) >= 2, true);
is("top N limited by the smallest group", [db.maxAdvance([4,4]), db.maxAdvance([4,3,3]), db.maxAdvance([3,2,2])], [3,2,1]);
is("qualifiers: top 2 of groups 4,3,3", db.qualifierCount([4,3,3],2), 6);
is("qualifiers: top 3 of group of 2 counts 2", db.qualifierCount([2,4],3), 5);

// ---- a real category with 10 players: Group A/B/C, top 2 go through, then a knockout
await db.ensureDemoAdmin();
await db.staffSignIn({username:"admin",password:"admin123"});
const TID=(await db.saveTournament({sport:"table-tennis",name:"Cup",season:2026})).id;
for (let i=0;i<10;i++) { await db.signOut(); await db.signUp({name:"G"+i,mobile:"98765002"+String(10+i),pin:"4321"}); await db.savePlayer({name:"G"+i,dob:"1996-05-10",gender:"M",society:"",relation:"self"}); }
await db.signOut(); await db.staffSignIn({username:"admin",password:"admin123"});
const c=(await db.saveCategory({tournamentId:TID,name:"Open",gender:"M",format:"singles",minAge:1,maxAge:99})).id;
for (let i=0;i<10;i++) { await db.signOut(); await db.signIn({mobile:"98765002"+String(10+i),pin:"4321"}); await db.register({playerId:db.getState().players.find(p=>p.name==="G"+i).id,categoryId:c}); }
await db.signOut(); await db.staffSignIn({username:"admin",password:"admin123"});

is("a brand new category counts as fresh", db.isFreshCategory(db.getState(), c), true);
const plan = db.groupPlan(10,4);
const g1 = await db.saveStage({id:db.getState().stages.find(x=>x.categoryId===c).id,categoryId:c,name:"Group stage",kind:"round_robin",groups:plan.groups,advance:2});
t("group stage saved with the planned number of groups", g1, true);
const ko = await db.saveStage({categoryId:c,name:"Knockout",kind:"knockout"});
t("knockout stage added", ko, true);
const [gs, ks] = db.stagesOf(db.getState(), c);
is("state is empty before the draw", db.stageState(db.getState(), gs), "empty");
t("group draw made", await db.generateStage(gs.id), true);
const gm = db.stageMatches(db.getState(), gs.id);
is("group sizes match the preview", [1,2,3].map(g=>new Set(gm.filter(m=>m.groupNo===g).flatMap(m=>[m.p1RegId,m.p2RegId])).size), plan.sizes);
is("matches: 6 + 3 + 3 round-robin matches", gm.length, 12);
is("state is playing while matches are open", db.stageState(db.getState(), gs), "playing");
is("category is no longer fresh", db.isFreshCategory(db.getState(), c), false);
t("knockout cannot start before the groups are played", await db.generateStage(ks.id), false);
for (const m of gm) await db.saveScore(m.id,{score1:2,score2:0});
is("state is finished once every group match is played", db.stageState(db.getState(), gs), "finished");
t("knockout drawn from the qualifiers", await db.generateStage(ks.id), true);
const qual = new Set(db.stageMatches(db.getState(), ks.id).flatMap(m=>[m.p1RegId,m.p2RegId]).filter(Boolean));
is("6 qualifiers (top 2 of 3 groups) reach the knockout", qual.size, 6);
const top2 = new Set(db.standings(db.getState(), gs.id).flatMap(g=>g.rows.filter(r=>r.rank<=2).map(r=>r.regId)));
is("they are exactly the top 2 of each group", [...qual].every(r=>top2.has(r)), true);

// ---- finish the knockout and read the placings
const playKo = async()=>{ for (let guard=0; guard<10; guard++) {
  for (const m of db.stageMatches(db.getState(), ks.id).filter(m=>m.status!=="done"&&!m.bye)) await db.saveScore(m.id,{score1:2,score2:0});
  const s=db.stageState(db.getState(), ks); if (s==="finished") return; if (s==="between") t("next knockout round", await db.generateStage(ks.id), true); } };
await playKo();
is("knockout finished", db.stageState(db.getState(), ks), "finished");
const places = db.knockoutPlacings(db.getState(), ks.id);
is("champion, runner-up and the one beaten semi-finalist (the other semi was a bye)", places.map(p=>p.place), [1,2,3]);
is("a lone third place is not marked joint", !!places[2].joint, false);
is("champion matches the category champion", places[0].regId, db.champion(db.getState(), c));

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
