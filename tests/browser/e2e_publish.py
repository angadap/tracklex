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
    chk("no seeds or write-up block on the category page", pg.get_by_text("Seeds",exact=True).count()==0 and pg.get_by_label("Seed for Player 0").count()==0)
    chk("setup tiles are offered", pg.get_by_text("How should this category be played?").count()==1)
    pg.get_by_role("button",name="Knockout",exact=False).first.click(); pg.wait_for_timeout(300)
    pg.get_by_role("dialog").get_by_role("button",name="Make matches").click(); pg.wait_for_timeout(500)
    chk("rankings sit below the matches", pg.get_by_text("Rankings",exact=True).count()==0 or pg.locator("h2",has_text="Matches").bounding_box()["y"]<pg.locator("h2",has_text="Rankings").bounding_box()["y"])
    chk("new draw is a draft", pg.get_by_text("Draft, hidden from players").count()>0)
    pg.get_by_role("button",name="Options").click(); pg.wait_for_timeout(200)
    chk("draft has Publish button and Clear", pg.get_by_role("button",name="Publish to players").count()==1 and pg.get_by_role("button",name="Clear matches of Knockout").count()==1)
    pg.get_by_role("button",name="Close").first.click(); pg.wait_for_timeout(200)
    # a signed-out guest sees nothing yet
    pg.goto(B+"/profile"); pg.get_by_role("button",name="Sign out").first.click(); pg.wait_for_timeout(300)
    pg.get_by_text("Continue without signing in").click(); pg.wait_for_timeout(300)
    pg.goto(B+"/"); pg.wait_for_timeout(200)
    pg.get_by_text("Continue without signing in").first.click() if pg.get_by_text("Continue without signing in").count() else None
    pg.wait_for_timeout(300)
    pg.get_by_text("Table Tennis").first.click(); pg.wait_for_timeout(300); pg.get_by_text("Warje Olympics 2026").first.click(); pg.wait_for_timeout(300)
    chk("guest does not see the draft matches", pg.get_by_text("Quarter-finals").count()==0)
    # publish
    pg.goto(B+"/staff"); pg.locator('input').nth(0).fill("admin"); pg.locator('input[type=password]').fill("admin123")
    pg.get_by_role("button",name="Sign in",exact=True).click(); pg.wait_for_timeout(500)
    pg.goto(B+"/admin/tournaments"); pg.get_by_text("Warje Olympics 2026").first.click(); pg.get_by_text("Open · Men singles").click(); pg.wait_for_timeout(300)
    pg.get_by_role("button",name="Publish to players").click(); pg.wait_for_timeout(300)
    pg.get_by_role("button",name="Options").click(); pg.wait_for_timeout(200)
    chk("published chip and Unpublish button", pg.get_by_text("Published",exact=True).count()>0 and pg.get_by_role("button",name="Unpublish").count()==1)
    chk("published draw cannot be cleared from the screen", pg.get_by_role("button",name="Clear matches of Knockout").count()==0)
    pg.goto(B+"/profile"); pg.get_by_role("button",name="Sign out").first.click(); pg.wait_for_timeout(300)
    pg.get_by_text("Continue without signing in").click(); pg.wait_for_timeout(300)
    pg.get_by_text("Table Tennis").first.click(); pg.wait_for_timeout(300); pg.get_by_text("Warje Olympics 2026").first.click(); pg.wait_for_timeout(300)
    chk("guest now sees the published matches", pg.get_by_text("Quarter-finals").count()>0)
    pg.screenshot(path=S+"/p_guest.png",full_page=True)
    chk("no console errors", not errs)
    if errs: print(errs[:3])
    b.close()
print(f"\n{ok} passed, {bad} failed")
