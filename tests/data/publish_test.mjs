// Demo backend: publish/lock, seeds, society-aware first round.
const mem = {}; globalThis.localStorage = { getItem:k=>mem[k]??null, setItem:(k,v)=>{mem[k]=String(v)}, removeItem:k=>{delete mem[k]} };
globalThis.sessionStorage = { getItem:k=>mem["s:"+k]??null, setItem:(k,v)=>{mem["s:"+k]=String(v)}, removeItem:k=>{delete mem["s:"+k]} };
const db = await import(new URL("../../src/lib/db.js", import.meta.url).href);
let pass=0, fail=0;
const t=(name,res,expectOk,re)=>{ const good=(res.ok===expectOk)&&(!re||expectOk||re.test(res.error)); good?pass++:fail++; console.log(good?"PASS":"FAIL", name, res.ok?"(allowed)":"("+res.error+")"); };
const is=(name,a,b)=>{ const good=JSON.stringify(a)===JSON.stringify(b); good?pass++:fail++; console.log(good?"PASS":"FAIL", name, good?"":`got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); };
await db.ensureDemoAdmin();
await db.staffSignIn({username:"admin",password:"admin123"});
const TID=(await db.saveTournament({sport:"table-tennis",name:"Cup",season:2026})).id;
const catId=(await db.saveCategory({tournamentId:TID,name:"Open",gender:"M",format:"singles",minAge:1,maxAge:99,fee:0})).id;
const sid=db.getState().stages.find(x=>x.categoryId===catId).id;
const soc=["A","A","A","B","B","B","C","C"];
for (let i=0;i<8;i++) {
  await db.signOut(); await db.signUp({name:"P"+i,mobile:"98765000"+String(10+i),pin:"4321"});
  await db.savePlayer({name:"P"+i,dob:"1996-05-10",gender:"M",society:soc[i],relation:"self"});
  await db.register({playerId:db.getState().players.find(p=>p.name==="P"+i).id,categoryId:catId});
}
await db.signOut(); await db.staffSignIn({username:"admin",password:"admin123"});
const regOf=(n)=>{ const pl=db.getState().players.find(p=>p.name===n); return db.getState().registrations.find(r=>r.playerId===pl.id).id; };
t("seed 0 refused", await db.setSeed(regOf("P0"),0), false, /1 to 999/);
t("seed 1", await db.setSeed(regOf("P0"),1), true);
t("seed 2", await db.setSeed(regOf("P1"),2), true);
t("duplicate seed refused", await db.setSeed(regOf("P2"),2), false, /already/);
for (let trial=0; trial<10; trial++) {
  t("clear", await db.clearStage(sid), true); 
  await db.generateStage(sid);
  const ms=db.getState().matches.filter(m=>m.stageId===sid&&m.round===1).sort((a,b)=>a.seq-b.seq);
  const pos=(id)=>ms.findIndex(m=>m.p1RegId===id||m.p2RegId===id);
  const sameSoc=ms.filter(m=>m.p2RegId&&soc[Number(db.getState().entries.find(e=>e.id===m.p1RegId).name.slice(1))]===soc[Number(db.getState().entries.find(e=>e.id===m.p2RegId).name.slice(1))]).length;
  if (!(ms.length===4&&pos(regOf("P0"))===0&&pos(regOf("P1"))===2&&sameSoc===0)) { is("seeded draw trial "+trial,[ms.length,pos(regOf("P0")),pos(regOf("P1")),sameSoc],[4,0,2,0]); break; }
  if (trial===9) is("10 draws: seed 1 and 2 on opposite halves, no same-society pair",true,true);
}
// visibility
t("publish needs matches", await db.publishStage(sid,true), true);
t("published draw cannot be cleared", await db.clearStage(sid), false, /locked/);
const m1=db.getState().matches.find(m=>m.stageId===sid&&!m.bye);
t("published draw: players locked", await db.saveMatch({id:m1.id,p1RegId:m1.p2RegId,p2RegId:m1.p1RegId,label:"x",round:1}), false, /locked/);
t("published draw: match cannot be deleted", await db.deleteMatch(m1.id), false, /locked/);
t("scores still allowed", await db.saveScore(m1.id,{score1:2,score2:0}), true);
t("seeds frozen after the draw", await db.setSeed(regOf("P5"),7), false, /started/);
await db.signOut();
is("guest sees the published matches", db.getState().matches.filter(m=>m.stageId===sid).length>0, true);
await db.staffSignIn({username:"admin",password:"admin123"});
t("unpublish", await db.publishStage(sid,false), true);
await db.signOut();
is("signed out: unpublished matches hidden", db.getState().matches.filter(m=>m.stageId===sid).length, 0);
await db.staffSignIn({username:"admin",password:"admin123"});
is("staff still sees unpublished matches", db.getState().matches.filter(m=>m.stageId===sid).length>0, true);
// odd count with one seed: byes go to the top seed
t("clear again", await db.clearStage(sid), true);
for (const n of ["P5","P6","P7"]) { /* leave entries; remove 3 to make 5 */ await db.withdraw(regOf(n)); }
is("5 entries left", db.getState().registrations.filter(r=>r.categoryId===catId).length, 5);
for (const n of ["P0","P1"]) await db.setSeed(regOf(n),null);
await db.setSeed(regOf("P4"),1);
await db.generateStage(sid);
const ms5=db.getState().matches.filter(m=>m.stageId===sid).sort((a,b)=>a.seq-b.seq);
is("5 seeded entries: 4 slots, 3 byes, top seed has a bye", [ms5.length, ms5.filter(m=>m.bye).length, !!ms5.find(m=>m.bye&&m.p1RegId===regOf("P4"))], [4,3,true]);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
