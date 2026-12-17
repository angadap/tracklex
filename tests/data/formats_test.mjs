// Demo backend: Swiss, double elimination, third-place match (mirrors the SQL tests).
const mem = {}; globalThis.localStorage = { getItem:k=>mem[k]??null, setItem:(k,v)=>{mem[k]=String(v)}, removeItem:k=>{delete mem[k]} };
globalThis.sessionStorage = { getItem:k=>mem["s:"+k]??null, setItem:(k,v)=>{mem["s:"+k]=String(v)}, removeItem:k=>{delete mem["s:"+k]} };
const db = await import(new URL("../../src/lib/db.js", import.meta.url).href);
let pass=0, fail=0;
const t=(name,res,expectOk,re)=>{ const good=(res.ok===expectOk)&&(!re||expectOk||re.test(res.error)); good?pass++:fail++; console.log(good?"PASS":"FAIL", name, res.ok?"(allowed)":"("+res.error+")"); };
const is=(name,a,b)=>{ const good=JSON.stringify(a)===JSON.stringify(b); good?pass++:fail++; console.log(good?"PASS":"FAIL", name, good?"":`got ${JSON.stringify(a)} want ${JSON.stringify(b)}`); };
await db.ensureDemoAdmin();
await db.staffSignIn({username:"admin",password:"admin123"});
const TID=(await db.saveTournament({sport:"table-tennis",name:"Cup",season:2026})).id;
// 6 players registered once, then entered in each category
const mobiles=[]; 
for (let i=0;i<6;i++) { await db.signOut(); await db.signUp({name:"P"+i,mobile:"98765001"+String(10+i),pin:"4321"}); await db.savePlayer({name:"P"+i,dob:"1996-05-10",gender:"M",society:"",relation:"self"}); mobiles.push(i); }
const cat=async(name,n)=>{ await db.signOut(); await db.staffSignIn({username:"admin",password:"admin123"}); const c=(await db.saveCategory({tournamentId:TID,name,gender:"M",format:"singles",minAge:1,maxAge:99,fee:0})).id;
  for (let i=0;i<n;i++) { await db.signOut(); await db.signIn({mobile:"98765001"+String(10+i),pin:"4321"}); await db.register({playerId:db.getState().players.find(p=>p.name==="P"+i).id,categoryId:c}); }
  await db.signOut(); await db.staffSignIn({username:"admin",password:"admin123"}); return {c, st:db.getState().stages.find(x=>x.categoryId===c).id}; };
const matches=(st)=>db.getState().matches.filter(m=>m.stageId===st);
const play=async(st,p1wins=()=>true)=>{ for (const m of matches(st).filter(m=>m.status!=="done"&&!m.bye)) await db.saveScore(m.id,p1wins(m)?{score1:2,score2:0}:{score1:0,score2:2}); };
// Swiss with 5 players
{ const {c,st}=await cat("Swiss",5);
  t("0 Swiss rounds refused", await db.saveStage({id:st,categoryId:c,name:"S",kind:"swiss",rounds:21}), false, /1 and 20/);
  t("stage becomes Swiss", await db.saveStage({id:st,categoryId:c,name:"S",kind:"swiss",rounds:3}), true);
  is("summary", db.stageSummary(db.getState().stages.find(x=>x.id===st)), "Swiss · 3 rounds");
  t("round 1", await db.generateStage(st), true);
  is("round 1: 3 matches, 1 bye", [matches(st).length, matches(st).filter(m=>m.bye).length], [3,1]);
  t("next round needs results", await db.generateStage(st), false, /Finish every match/);
  await play(st); t("round 2", await db.generateStage(st), true); await play(st); t("round 3", await db.generateStage(st), true); await play(st);
  t("only 3 rounds", await db.generateStage(st), false, /All 3 Swiss rounds/);
  const real=matches(st).filter(m=>!m.bye);
  is("nobody meets twice", new Set(real.map(m=>[m.p1RegId,m.p2RegId].sort().join())).size, real.length);
  const byes=matches(st).filter(m=>m.bye);
  is("3 byes to 3 players", [byes.length,new Set(byes.map(m=>m.p1RegId)).size],[3,3]);
  const tab=db.standings(db.getState(),st)[0].rows;
  is("byes count as wins in the table", [tab.length, tab.every(r=>r.played===3), tab.reduce((a,r)=>a+r.won,0)], [5,true,real.length+3]);
  is("champion is the table leader once all rounds are made", db.champion(db.getState(),c), tab[0].regId);
  t("earlier round locked", await db.saveScore(real[0].id,{score1:0,score2:2}), false, /next round/);
}
// Swiss followed by a knockout
{ const {c,st}=await cat("Swiss to KO",4);
  await db.saveStage({id:st,categoryId:c,name:"S",kind:"swiss",rounds:2,advance:2});
  const st2=(await db.saveStage({categoryId:c,name:"Final",kind:"knockout"})).id;
  await db.generateStage(st); await play(st);
  t("next stage waits for all Swiss rounds", await db.generateStage(st2), false, /Make all 2 rounds/);
  await db.generateStage(st); await play(st);
  t("top 2 to the final", await db.generateStage(st2), true);
  is("final of 2", matches(st2).length, 1);
}
// double elimination with 4 players
{ const {c,st}=await cat("Double",4);
  await db.saveStage({id:st,categoryId:c,name:"D",kind:"double_elim",advance:5});
  is("never advances anyone", db.getState().stages.find(x=>x.id===st).advance, 0);
  t("round 1", await db.generateStage(st), true); await play(st);
  t("round 2", await db.generateStage(st), true);
  is("round 2 labels", matches(st).filter(m=>m.round===2).map(m=>m.roundLabel.split(",")[0]).sort(), ["Losers","Winners"]);
  await play(st);
  t("round 3", await db.generateStage(st), true);
  is("round 3 is one losers match", matches(st).filter(m=>m.round===3).map(m=>m.roundLabel.split(",")[0]), ["Losers"]);
  await play(st); t("grand final", await db.generateStage(st), true);
  const gf=matches(st).find(m=>m.round===4); is("grand final label", gf.roundLabel, "Grand final");
  is("no champion yet", db.champion(db.getState(),c), null);
  await db.saveScore(gf.id,{score1:0,score2:2});
  t("decider", await db.generateStage(st), true);
  const dec=matches(st).find(m=>m.round===5); is("decider label", dec.roundLabel, "Decider");
  await db.saveScore(dec.id,{score1:2,score2:0});
  t("champion exists", await db.generateStage(st), false, /champion/);
  is("champion is the decider winner", db.champion(db.getState(),c), dec.p1RegId);
}
// double elimination with 5 players ends
{ const {c,st}=await cat("Double 5",5);
  await db.saveStage({id:st,categoryId:c,name:"D",kind:"double_elim"}); await db.generateStage(st);
  let ended=false;
  for (let r=0;r<12;r++) { await play(st); const res=await db.generateStage(st); if(!res.ok){ ended=/champion/.test(res.error); break; } }
  is("5 players: ends with a champion", [ended, !!db.champion(db.getState(),c)], [true,true]);
}
// third place
{ const {c,st}=await cat("Third",4);
  await db.saveStage({id:st,categoryId:c,name:"K",kind:"knockout",thirdPlace:true});
  is("summary", db.stageSummary(db.getState().stages.find(x=>x.id===st)), "Knockout · third-place match");
  await db.generateStage(st); const semis=matches(st).filter(m=>m.round===1).sort((a,b)=>a.seq-b.seq); await play(st);
  t("final and third place", await db.generateStage(st), true);
  const r2=matches(st).filter(m=>m.round===2); const third=r2.find(m=>m.thirdPlace);
  is("round 2 = final + third place", [r2.length, !!third, third.roundLabel], [2,true,"Third place"]);
  is("third place = semi-final losers", [third.p1RegId,third.p2RegId].sort(), [semis[0].p2RegId,semis[1].p2RegId].sort());
  is("no champion before the final is played", db.champion(db.getState(),c), null);
  await play(st);
  t("then a champion, no extra match", await db.generateStage(st), false, /champion/);
  is("champion is the final winner (not the third-place winner)", db.champion(db.getState(),c), r2.find(m=>!m.thirdPlace).p1RegId);
  is("4 matches in total", matches(st).length, 4);
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
