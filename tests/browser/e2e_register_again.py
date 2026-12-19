# A player who is already entered is not offered Register / themselves again; a child still can be entered.
import json
from playwright.sync_api import sync_playwright
seed=json.load(open("/tmp/seed.json")); B="http://localhost:4181"
ok=bad=0
def chk(n,c):
    global ok,bad
    print(("PASS " if c else "FAIL ")+n); ok+=bool(c); bad+=(not c)
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={"width":390,"height":844})
    ctx.add_init_script("(()=>{const s="+json.dumps(seed)+"; if(!localStorage.getItem('warje.db.v1')) for (const k in s) localStorage.setItem(k,s[k]);})()")
    pg=ctx.new_page(); errs=[]
    pg.on("console",lambda m: errs.append(m.text) if m.type=="error" else None); pg.on("pageerror",lambda e: errs.append(str(e)))
    # Player 0 is already entered in the seeded category (the only one, open to men 18-45)
    pg.goto(B+"/login"); pg.locator("input").nth(0).fill("9876500000"); pg.locator("input").nth(1).fill("4321")
    pg.get_by_role("button",name="Sign in",exact=True).click(); pg.wait_for_timeout(500)
    pg.goto(B+"/sport/table-tennis"); pg.wait_for_timeout(300); pg.get_by_text("Warje Olympics 2026").first.click(); pg.wait_for_timeout(400)
    chk("tournament page shows You're registered", pg.get_by_text("You're registered").count()==1)
    chk("no Register button on tournament page", pg.locator('a[href*="register?t="]').count()==0)
    pg.screenshot(path="/tmp/shots/20_registered.png")
    pg.goto(B+"/sport/table-tennis/register"); pg.wait_for_timeout(400)
    chk("register page says everyone is entered", pg.get_by_text("Everyone is entered in Warje Olympics 2026").count()==1)
    chk("player is not offered as a choice", pg.get_by_role("button",name="Player 0",exact=True).count()==0)
    chk("no category step shown", pg.get_by_text("Choose the categories").count()==0)
    pg.screenshot(path="/tmp/shots/21_everyone_entered.png")
    pg.goto(B+"/profile"); pg.wait_for_timeout(400)
    chk("profile hides Enter Table Tennis for an entered player", pg.get_by_text("Enter Table Tennis").count()==0)
    # a second player in the same account (an adult-age profile so the Open category fits) can still be entered
    pg.get_by_role("button",name="Add player").first.click(); sh=pg.get_by_role("dialog")
    sh.get_by_label("Full name").fill("Second Player"); sh.get_by_label("Date of birth").fill("1996-05-10"); sh.get_by_label("Gender").select_option("M")
    sh.get_by_role("button",name="Save player").click(); pg.wait_for_timeout(500)
    chk("profile offers Enter Table Tennis for the new player only", pg.get_by_text("Enter Table Tennis").count()==1)
    pg.goto(B+"/sport/table-tennis"); pg.wait_for_timeout(300); pg.get_by_text("Warje Olympics 2026").first.click(); pg.wait_for_timeout(400)
    chk("tournament page offers Register another player", pg.get_by_role("link",name="Register another player").count()==1)
    chk("and no longer says You're registered only", pg.get_by_text("You're registered").count()==0)
    pg.get_by_role("link",name="Register another player").click(); pg.wait_for_timeout(400)
    chk("register page lists the new player", pg.get_by_role("button",name="Second Player",exact=True).count()==1)
    chk("but not the entered one as a choice", pg.get_by_role("button",name="Player 0",exact=True).count()==0)
    chk("tells who is already entered", pg.get_by_text("Already entered in Warje Olympics 2026: Player 0.").count()==1)
    pg.screenshot(path="/tmp/shots/22_register_second.png")
    pg.get_by_text("Open · Men singles").click(); pg.get_by_role("button",name="Enter 1 category").click(); pg.wait_for_timeout(500)
    chk("entered", pg.get_by_text("Second Player is entered in 1 category").count()==1)
    pg.goto(B+"/sport/table-tennis"); pg.wait_for_timeout(300); pg.get_by_text("Warje Olympics 2026").first.click(); pg.wait_for_timeout(400)
    chk("now both are registered and Register is gone", pg.get_by_text("You're registered").count()==1 and pg.locator('a[href*="register?t="]').count()==0)
    chk("status names both players", pg.get_by_text("Player 0, Second Player").count()==1)
    chk("no console errors", not errs)
    print(f"\n{ok} passed, {bad} failed")
