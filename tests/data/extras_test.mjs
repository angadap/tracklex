// v0.24 features in the demo backend: PIN change, partner approval, payments and receipts, refunds, walk-ins, import, config, announcements, sponsors, reports.
const mem = {}; globalThis.localStorage = { getItem:k=>mem[k]??null, setItem:(k,v)=>{mem[k]=String(v)}, removeItem:k=>{delete mem[k]} };
const db = await import(new URL("../../src/lib/db.js", import.meta.url).href);
let pass=0, fail=0;
const is=(n,v,e)=>{ const g=JSON.stringify(v)===JSON.stringify(e); g?pass++:fail++; console.log(g?"PASS":"FAIL",n,g?"":`got ${JSON.stringify(v)} expected ${JSON.stringify(e)}`); };
const S=()=>db.getState();
await db.ensureDemoAdmin(); await db.staffSignIn({username:"admin",password:"admin123"});
const T=(await db.saveTournament({sport:"table-tennis",name:"Cup",season:2026})).id;
const CS=(await db.saveCategory({tournamentId:T,name:"Men singles",gender:"M",format:"singles",minAge:18,maxAge:60,fee:100})).id;
const CD=(await db.saveCategory({tournamentId:T,name:"Men doubles",gender:"M",format:"doubles",minAge:18,maxAge:60,fee:200})).id;
// organisers
await db.saveOrganiser({name:"Scorer",username:"scorer1",password:"password1",sport:"table-tennis",perms:["scores"]});
await db.saveOrganiser({name:"Desk",username:"desk1",password:"password1",sport:"table-tennis",perms:["entries","categories"]});
await db.signOut();
const mkPlayer = async (name, mobile, dob, g) => { await db.signUp({name,mobile,pin:"1111"}); await db.savePlayer({name,dob,gender:g,society:"S",relation:"self"}); const id=S().players.find(p=>p.name===name).id; await db.signOut(); return id; };
const A=await mkPlayer("Anil","9000000011","1990-01-01","M"), B=await mkPlayer("Bhaskar","9000000012","1991-01-01","M"), C=await mkPlayer("Chetan","9000000013","1992-01-01","M"), W=await mkPlayer("Woman","9000000014","1992-01-01","F");

// change PIN
await db.signIn({mobile:"9000000011",pin:"1111"});
is("wrong current PIN refused", (await db.changePin({current:"9999",next:"2222"})).ok, false);
is("short new PIN refused", (await db.changePin({current:"1111",next:"12"})).ok, false);
is("same PIN refused", (await db.changePin({current:"1111",next:"1111"})).ok, false);
is("PIN changed", (await db.changePin({current:"1111",next:"2222"})).ok, true);
await db.signOut();
is("old PIN stops working", (await db.signIn({mobile:"9000000011",pin:"1111"})).ok, false);
is("new PIN works", (await db.signIn({mobile:"9000000011",pin:"2222"})).ok, true);

// doubles needs approval
is("direct doubles entry refused", (await db.register({playerId:A,categoryId:CD,partnerName:"Bhaskar"})).ok, false);
const cands = (await db.partnerCandidates(CD,A)).rows.map(r=>r.name);
is("candidates: others who fit, not self or woman", cands.sort(), ["Bhaskar","Chetan"]);
is("cannot list candidates for another's player", (await db.partnerCandidates(CD,B)).ok, false);
is("ineligible partner refused", (await db.requestPartner({playerId:A,categoryId:CD,partnerId:W})).ok, false);
const r1 = await db.requestPartner({playerId:A,categoryId:CD,partnerId:B});
is("request is pending", r1.status, "pending");
is("no entry yet", S().registrations.filter(r=>r.categoryId===CD).length, 0);
is("second request refused", (await db.requestPartner({playerId:A,categoryId:CD,partnerId:C})).ok, false);
is("requester sees outgoing", db.myPartnerRequests(S()).outgoing.length, 1);
const q = S().partnerRequests[0];
is("requester cannot approve", (await db.respondPartner(q.id,true)).ok, false);
await db.signOut(); await db.signIn({mobile:"9000000012",pin:"1111"});
is("partner sees incoming", db.myPartnerRequests(S()).incoming.length, 1);
is("partner approves", (await db.respondPartner(q.id,true)).status, "approved");
const dReg = S().registrations.find(r=>r.categoryId===CD);
is("pair entry linked", [dReg.playerId===A, dReg.partnerPlayerId===B, dReg.partnerName], [true,true,"Bhaskar"]);
is("entry name shows both", S().entries.find(e=>e.id===dReg.id).name, "Anil & Bhaskar");
is("partner has it in my entries", db.myEntries(S()).some(r=>r.id===dReg.id), true);
is("partner is not offered the category again", db.entryStatus(S(), S().players.find(p=>p.id===B), S().tournaments[0]).open.some(c=>c.id===CD), false);
is("answered request cannot be answered again", (await db.respondPartner(q.id,true)).ok, false);
await db.signOut(); await db.signIn({mobile:"9000000013",pin:"1111"});
is("taken partner cannot be asked", (await db.requestPartner({playerId:C,categoryId:CD,partnerId:B})).ok, false);
// decline + cancel
await db.signOut(); await db.signUp({name:"Dev",mobile:"9000000015",pin:"1111"}); await db.savePlayer({name:"Dev",dob:"1993-01-01",gender:"M",society:"",relation:"self"}); const D=S().players.find(p=>p.name==="Dev").id; await db.signOut();
await db.signIn({mobile:"9000000013",pin:"1111"});
await db.requestPartner({playerId:C,categoryId:CD,partnerId:D});
const q2 = S().partnerRequests.find(x=>x.requesterPlayerId===C);
is("cancel by requester", (await db.cancelPartnerRequest(q2.id)).ok, true);
is("cancelled request leaves no entry", S().registrations.filter(r=>r.categoryId===CD).length, 1);
// same account pair
await db.savePlayer({name:"Chetan son",dob:"1995-01-01",gender:"M",society:"",relation:"child"});
const son=S().players.find(p=>p.name==="Chetan son").id;
is("same-account pair entered at once", (await db.requestPartner({playerId:C,categoryId:CD,partnerId:son})).status, "entered");
await db.signOut();

// payments, receipts, refunds
await db.signIn({mobile:"9000000011",pin:"2222"});
await db.register({playerId:A,categoryId:CS});
const sReg = S().registrations.find(r=>r.categoryId===CS);
is("player cannot record payment", (await db.recordPayment(sReg.id,true,"cash","")).ok, false);
await db.signOut();
await db.staffSignIn({username:"scorer1",password:"password1"});
is("scorer cannot record payment", (await db.recordPayment(sReg.id,true,"cash","")).ok, false);
await db.signOut();
await db.staffSignIn({username:"desk1",password:"password1"});
is("bad mode refused", (await db.recordPayment(sReg.id,true,"gold","")).ok, false);
is("payment recorded", (await db.recordPayment(sReg.id,true,"upi","UTR1")).ok, true);
const paid = S().registrations.find(r=>r.id===sReg.id);
is("receipt number made", /^TLX-\d\d-00001$/.test(paid.receiptNo), true);
await db.recordPayment(sReg.id,false); await db.recordPayment(sReg.id,true,"cash","");
is("receipt number kept", S().registrations.find(r=>r.id===sReg.id).receiptNo, paid.receiptNo);
is("refund above fee refused", (await db.refundEntry(sReg.id,500,"x")).ok, false);
is("refund recorded", (await db.refundEntry(sReg.id,40,"late")).ok, true);
is("refund stored", S().registrations.find(r=>r.id===sReg.id).refundedAmount, 40);
const sum = db.paymentSummary(S(), T).rows.find(r=>r.category.id===CS);
is("summary after refund", [sum.entries,sum.paidCount,sum.collected,sum.due], [1,1,60,0]);
is("setPaid still works", (await db.setPaid(sReg.id,false)).ok, true);

// walk-in and import
is("walk-in too young refused", (await db.staffAddEntry({categoryId:CS,name:"Kid",dob:"2015-01-01",gender:"M"})).ok, false);
is("doubles walk-in needs partner", (await db.staffAddEntry({categoryId:CD,name:"Walk",dob:"1990-02-02",gender:"M"})).ok, false);
const w = await db.staffAddEntry({categoryId:CS,name:"Walk In",dob:"1990-02-02",gender:"M",society:"X",phone:"9111111111",paid:true,mode:"cash"});
is("walk-in entered and paid", [w.ok, S().registrations.find(r=>r.id===w.regId).paid], [true,true]);
is("walk-in has no account", S().players.find(p=>p.name==="Walk In").accountId, null);
is("duplicate walk-in refused", (await db.staffAddEntry({categoryId:CS,playerId:S().players.find(p=>p.name==="Walk In").id})).ok, false);
const table = db.parseCsv("Name,DOB,Gender,Category,Paid\nImp One,13/04/1988,male,Men singles,yes\nImp Two,1989-05-05,F,Men singles,\n,1990-01-01,M,,\nImp Four,31/02/1990,M,,\nImp Five,1990-01-01,M,Nope,\nImp Six,1990-03-03,M,,");
const ir = db.importRows(table);
is("import columns found", ir.missing, []);
is("date and gender cleaned", [ir.rows[0].dob, ir.rows[0].gender, ir.rows[3].dob], ["1988-04-13","M","bad"]);
const imp = await db.staffImport(T, ir.rows.map(r=>({...r,dob:r.dob==="bad"?"":r.dob})));
is("import counts", [imp.result.players_created, imp.result.entries_created, imp.result.skipped.length], [2,1,4]);
is("imported entry paid with receipt", !!S().registrations.find(r=>r.playerId===S().players.find(p=>p.name==="Imp One").id).receiptNo, true);
is("missing columns reported", db.importRows([["Name"],["x"]]).missing, ["dob","gender"]);
await db.signOut();
await db.staffSignIn({username:"scorer1",password:"password1"});
is("scorer cannot import", (await db.staffImport(T,[{name:"Z",dob:"1990-01-01",gender:"M"}])).ok, false);
is("scorer cannot add walk-in", (await db.staffAddEntry({categoryId:CS,name:"Z",dob:"1990-01-01",gender:"M"})).ok, false);
await db.signOut();

// info, config, announcements, sponsors
await db.staffSignIn({username:"desk1",password:"password1"});
is("organiser sets info", (await db.setTournamentInfo(T,{venue:"Hall",rules:"Be on time",contactName:"Ravi",contactPhone:"9999999999"})).ok, true);
is("info saved", S().tournaments[0].venue, "Hall");
is("organiser cannot save config", (await db.saveConfig("orgName","X")).ok, false);
is("organiser posts tournament notice", (await db.postAnnouncement({tournamentId:T,title:"Start 9am"})).ok, true);
is("organiser cannot post to everyone", (await db.postAnnouncement({title:"All"})).ok, false);
is("organiser cannot save sponsor", (await db.saveSponsor({name:"X"})).ok, false);
await db.signOut(); await db.staffSignIn({username:"admin",password:"admin123"});
is("admin saves org name", (await db.saveConfig("orgName","Warje Olympics")).ok, true);
is("org name read", db.orgName(S()), "Warje Olympics");
is("societies cleaned", (await db.saveConfig("societies",["b ","a","a",""])).ok && S().config.societies, ["a","b"]);
is("unknown key refused", (await db.saveConfig("zzz","x")).ok, false);
is("admin posts to everyone", (await db.postAnnouncement({title:"Welcome",body:"Hi"})).ok, true);
is("sponsor needs name", (await db.saveSponsor({name:""})).ok, false);
is("bad sponsor link refused", (await db.saveSponsor({name:"Shop",link:"shop.in"})).ok, false);
is("sponsor saved", (await db.saveSponsor({name:"Shop",link:"https://shop.in"})).ok, true);
const ann = S().announcements[0];
is("hide announcement", (await db.archiveAnnouncement(ann.id,true)).ok, true);
is("activity logged", S().activity.length>0 && S().activity.some(a=>a.subject==="sponsors"), true);
await db.signOut();

// my matches and certificates
await db.staffSignIn({username:"admin",password:"admin123"});
const cat=S().categories.find(c=>c.id===CS);
// put 4 players into singles for a quick draw
for (const [n,d] of [["Pa","1985-01-01"],["Pb","1986-01-01"]]) await db.staffAddEntry({categoryId:CS,name:n,dob:d,gender:"M"});
await db.saveStage({id:S().stages.find(s=>s.categoryId===CS).id,categoryId:CS,name:"Round robin",kind:"round_robin",groups:1,legs:1,advance:0});
await db.generateStage(S().stages.find(s=>s.categoryId===CS).id);
await db.publishStage(S().stages.find(s=>s.categoryId===CS).id, true);
const ms=S().matches.filter(m=>m.categoryId===CS&&!m.bye);
is("draw has matches", ms.length>0, true);
await db.signOut();
await db.signIn({mobile:"9000000011",pin:"2222"});
const mm = db.myMatches(S());
is("my matches lists Anil's match", mm.length>0 && mm.every(x=>x.myName==="Anil"), true);
is("next match found", !!db.nextMatch(S()), true);
const cert = db.certificateFor(S(), S().registrations.find(r=>r.categoryId===CS && r.playerId===A).id);
is("participation certificate before winners", [cert.kind, cert.name, cert.org], ["participation","Anil","Warje Olympics"]);
is("not ready before the tournament ends", db.certificateReady(S(), cert.regId), false);
await db.signOut();
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail?1:0);
