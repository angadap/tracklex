import json
from playwright.sync_api import sync_playwright
S="/tmp"
seed=json.load(open(S+"/seed.json"))
ok=bad=0
def chk(n,c):
    global ok,bad
    print(("PASS " if c else "FAIL ")+n); ok+=bool(c); bad+=(not c)
B="http://localhost:4181"
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={"width":390,"height":844})
    ctx.add_init_script("(()=>{const s="+json.dumps(seed)+"; if(!localStorage.getItem('warje.db.v1')) for (const k in s) localStorage.setItem(k,s[k]);})()")
    pg=ctx.new_page()
    errs=[]; pg.on("console",lambda m: errs.append(m.text) if m.type=="error" else None); pg.on("pageerror",lambda e: errs.append(str(e)))
    pg.goto(B+"/staff")
    pg.locator('input').nth(0).fill("admin"); pg.locator('input[type=password]').fill("admin123")
    pg.get_by_role("button",name="Sign in",exact=True).click(); pg.wait_for_timeout(500)
    pg.goto(B+"/admin/tournaments"); pg.get_by_text("Warje Olympics 2026").first.click(); pg.get_by_text("Open · Men singles").click(); pg.wait_for_timeout(300)
    def play_all():
        while pg.get_by_text("To be played").count():
            pg.get_by_text("To be played").first.click(); sh=pg.get_by_role("dialog")
            ins=sh.locator("input[inputmode=numeric]"); n=ins.count(); ins.nth(n-2).fill("2"); ins.nth(n-1).fill("0")
            sh.get_by_role("button",name="Save result").click(); pg.wait_for_timeout(150)
            if pg.get_by_role("dialog").count(): print("DIALOG STILL OPEN:", pg.get_by_role("dialog").inner_text()[:900]); raise SystemExit(1)
    # Swiss
    pg.get_by_role("button",name="Edit Knockout").click(); sh=pg.get_by_role("dialog")
    chk("Swiss and Double elimination are offered", sh.get_by_text("Swiss",exact=True).count()>0 and sh.get_by_text("Double elimination",exact=True).count()>0)
    chk("knockout offers a third-place match", sh.get_by_text("Add a third-place match between the semi-final losers").count()==1)
    sh.get_by_text("Double elimination",exact=True).click()
    chk("double elimination has no advance or rounds fields", sh.get_by_role("textbox", name="Number of rounds").count()==0 and sh.get_by_role("textbox", name="Advance to the next stage").count()==0)
    sh.get_by_text("Swiss",exact=True).click()
    chk("Swiss has no third-place option", sh.get_by_text("Add a third-place match between the semi-final losers").count()==0)
    chk("rounds field appears", sh.get_by_role("textbox", name="Number of rounds").count()==1)
    sh.get_by_role("textbox", name="Number of rounds").fill("2")
    pg.screenshot(path=S+"/f_stage.png")
    sh.get_by_role("button",name="Save stage").click(); pg.wait_for_timeout(300)
    chk("summary says Swiss · 2 rounds", pg.get_by_text("Swiss · 2 rounds").count()>0)
    pg.get_by_role("button",name="Make matches").first.click(); pg.wait_for_timeout(300)
    chk("round 1 made (4 matches)", pg.get_by_text("To be played").count()==4)
    play_all()
    pg.get_by_role("button",name="Make next round").first.click(); pg.wait_for_timeout(300)
    chk("round 2 made (4 matches)", pg.get_by_text("To be played").count()==4)
    play_all()
    pg.get_by_role("button",name="Make next round").first.click(); pg.wait_for_timeout(300)
    chk("a third round is refused with a message", pg.get_by_text("All 2 Swiss rounds are made.").count()>0)
    chk("Swiss table is shown", pg.get_by_text("Games").count()>0)
    pg.screenshot(path=S+"/f_swiss.png",full_page=True)
    chk("no console errors", not errs)
    if errs: print(errs[:3])
    b.close()
print(f"\n{ok} passed, {bad} failed")
