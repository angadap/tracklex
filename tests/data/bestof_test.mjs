// Demo backend: best-of-N game scores, walkovers and retirements (mirrors the SQL tests in sql_test.mjs).
const mem = {}; globalThis.localStorage = { getItem:k=>mem[k]??null, setItem:(k,v)=>{mem[k]=String(v)}, removeItem:k=>{delete mem[k]} };
globalThis.sessionStorage = { getItem:k=>mem["s:"+k]??null, setItem:(k,v)=>{mem["s:"+k]=String(v)}, removeItem:k=>{delete mem["s:"+k]} };
const db = await import(new URL("../../src/lib/db.js", import.meta.url).href);
let pass=0, fail=0;
const t=(name,res,expectOk,re)=>{ const good=(res.ok===expectOk)&&(!re||expectOk||re.test(res.error)); good?pass++:fail++; console.log(good?"PASS":"FAIL", name, res.ok?"(allowed)":"("+res.error+")"); };
const is=(name,a,b)=>{ const good=JSON.stringify(a)===JSON.stringify(b); good?pass++:fail++; console.log(good?"PASS":"FAIL", name, good?"":`got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); };
await db.ensureDemoAdmin();
t("admin signs in", await db.staffSignIn({username:"admin",password:"admin123"}), true);
const TID=(await db.saveTournament({sport:"table-tennis",name:"Warje Olympics 2026",season:2026,ageCutoff:"2026-10-01"})).id;
const catId=(await db.saveCategory({tournamentId:TID,name:"Open",gender:"M",format:"singles",minAge:1,maxAge:99,fee:0})).id;
const stg=()=>db.getState().stages.find(x=>x.categoryId===catId);
const sid=stg().id;
t("best of 4 refused", await db.saveStage({id:sid,categoryId:catId,name:"KO",kind:"knockout",bestOf:4,gamePoints:11}), false, /best of/i);
t("9 points per game refused", await db.saveStage({id:sid,categoryId:catId,name:"KO",kind:"knockout",bestOf:3,gamePoints:9}), false, /points per game/);
t("stage set to best of 3", await db.saveStage({id:sid,categoryId:catId,name:"KO",kind:"knockout",bestOf:3,gamePoints:11}), true);
is("stage stores best of", [stg().bestOf, stg().gamePoints], [3,11]);
is("summary mentions best of", db.stageSummary(stg()), "Knockout · best of 3, games to 11");
for (const [n,m] of [["A","9876500001"],["B","9876500002"],["C","9876500003"],["D","9876500004"]]) {
  await db.signUp({name:n,mobile:m,pin:"4321"});
  await db.savePlayer({name:n,dob:"1996-05-10",gender:"M",society:"",relation:"self"});
  await db.register({playerId:db.getState().players.find(p=>p.name===n).id,categoryId:catId});
  await db.signOut();
}
await db.staffSignIn({username:"admin",password:"admin123"});
t("make 4-player draw", await db.generateStage(sid), true);
t("best-of cannot change with matches", await db.saveStage({id:sid,categoryId:catId,name:"KO",kind:"knockout",bestOf:5,gamePoints:11}), false, /already has matches/);
const [a,b]=db.getState().matches.filter(m=>m.stageId===sid&&m.round===1);
const bad=async(name,games,re)=>t(name, await db.saveScore(a.id,{games}), false, re);
await bad("10-5 is not a game",[[10,5],[11,3]],/Game 1/);
await bad("11-10 not won by 2",[[11,10],[11,3]],/Game 1/);
await bad("13-9 too many points",[[13,9],[11,3]],/Game 1/);
await bad("only one game of best of 3",[[11,5]],/Nobody has won 2/);
await bad("game after decided",[[11,5],[11,6],[11,3]],/already decided before game 3/);
await bad("four games",[[11,5],[5,11],[11,5],[11,5]],/at most 3/);
await bad("no games",[],/points of each game/);
t("11-7, 9-11, 12-10", await db.saveScore(a.id,{games:[[11,7],[9,11],[12,10]]}), true);
let r=db.getState().matches.find(m=>m.id===a.id);
is("games won derived", [r.score1,r.score2,r.winnerRegId===a.p1RegId,r.status,r.resultType], [2,1,true,"done","played"]);
is("game points kept", r.games, [[11,7],[9,11],[12,10]]);
t("edit to 0-2", await db.saveScore(a.id,{games:[[5,11],[3,11]]}), true);
r=db.getState().matches.find(m=>m.id===a.id);
is("edit replaced result", [r.score1,r.score2,r.winnerRegId===a.p2RegId], [0,2,true]);
t("walkover needs a winner", await db.saveScore(b.id,{result:"walkover"}), false, /Choose who/);
t("walkover for player 2", await db.saveScore(b.id,{result:"walkover",winner:2}), true);
r=db.getState().matches.find(m=>m.id===b.id);
is("walkover 0-2 no games", [r.score1,r.score2,r.games,r.resultType,r.winnerRegId===b.p2RegId], [0,2,null,"walkover",true]);
t("retired: unfinished 2nd game", await db.saveScore(b.id,{result:"retired",winner:1,games:[[11,4],[3,2]]}), true);
r=db.getState().matches.find(m=>m.id===b.id);
is("retired keeps games, unfinished counts for nobody", [r.score1,r.score2,r.games.length,r.resultType,r.winnerRegId===b.p1RegId], [1,0,2,"retired",true]);
t("clear result", await db.clearScore(b.id), true);
r=db.getState().matches.find(m=>m.id===b.id);
is("clear wipes games and type", [r.games,r.score1,r.status,r.resultType], [null,null,"scheduled","played"]);
// final-only stage
const cat2=(await db.saveCategory({tournamentId:TID,name:"Plain",gender:"M",format:"singles",minAge:1,maxAge:99,fee:0})).id;
const s2=db.getState().stages.find(x=>x.categoryId===cat2).id;
for (const n of ["A","B"]) { await db.signOut(); await db.signIn({mobile:n==="A"?"9876500001":"9876500002",pin:"4321"}); await db.register({playerId:db.getState().players.find(p=>p.name===n).id,categoryId:cat2}); }
await db.signOut(); await db.staffSignIn({username:"admin",password:"admin123"});
await db.generateStage(s2);
const f=db.getState().matches.find(m=>m.stageId===s2);
t("final-only 3-1", await db.saveScore(f.id,{score1:3,score2:1}), true);
t("final-only tie refused", await db.saveScore(f.id,{score1:2,score2:2}), false, /level/);
t("final-only walkover", await db.saveScore(f.id,{result:"walkover",winner:2}), true);
r=db.getState().matches.find(m=>m.id===f.id);
is("final-only walkover is 0-1", [r.score1,r.score2,r.winnerRegId===f.p2RegId], [0,1,true]);
// shared rule helpers
is("gameOk", [db.gameOk(11,9),db.gameOk(14,12),db.gameOk(21,19),db.gameOk(14,11),db.gameOk(10,3),db.gameOk(11,11),db.gameOk(21,19,21)], [true,true,true,false,false,false,true]);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
