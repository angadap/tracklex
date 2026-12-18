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
    # public pages, signed out
    pg.goto(B+"/privacy"); pg.wait_for_timeout(300)
    chk("privacy page opens signed out", pg.get_by_role("heading",name="Privacy policy").count()>0 or pg.get_by_text("Privacy policy").count()>0)
    chk("privacy covers what is collected", pg.get_by_text("What we collect").count()>0)
    chk("no bottom bar on privacy when signed out", pg.get_by_role("navigation").count()==0)
    pg.screenshot(path=S+"/d_privacy.png",full_page=True)
    chk("no horizontal scroll", pg.evaluate("document.documentElement.scrollWidth<=window.innerWidth"))
    pg.goto(B+"/delete-account"); pg.wait_for_timeout(300)
    chk("delete page opens signed out", pg.get_by_text("What gets deleted").count()>0)
    pg.screenshot(path=S+"/d_delete.png",full_page=True)
    pg.get_by_role("button",name="I can't sign in").click()
    pg.locator("input").nth(0).fill("9123456789"); pg.get_by_role("button",name="Send request").click(); pg.wait_for_timeout(300)
    chk("request confirmed", pg.get_by_text("Request received.").count()>0)
    # landing links
    pg.goto(B+"/"); pg.wait_for_timeout(300)
    chk("landing links to privacy and delete", pg.get_by_role("link",name="Privacy policy").count()>0 and pg.get_by_role("link",name="Delete account").count()>0)
    # sign up, add player, delete from profile
    pg.goto(B+"/signup"); pg.wait_for_timeout(300)
    pg.locator("input").nth(0).fill("Del Tester"); pg.locator("input").nth(1).fill("9555500001")
    pg.get_by_role("button",name="Continue").click(); pg.wait_for_timeout(300)
    ps=pg.locator("input[type=password]")
    ps.nth(0).fill("4321"); ps.nth(1).fill("4321")
    pg.get_by_role("button",name="Create account").click(); pg.wait_for_timeout(600)
    pg.goto(B+"/profile"); pg.wait_for_timeout(300)
    pg.get_by_role("link",name="Delete my account").click(); pg.wait_for_timeout(300)
    chk("signed-in delete page has PIN only", pg.get_by_label("Your PIN").count()>0 and pg.get_by_label("Mobile number").count()==0)
    pg.get_by_label("Your PIN").fill("9999"); pg.get_by_role("button",name="Delete my account").click(); pg.wait_for_timeout(300)
    chk("wrong PIN refused", pg.get_by_text("Your PIN is incorrect.").count()>0)
    pg.get_by_label("Your PIN").fill("4321"); pg.get_by_role("button",name="Delete my account").click(); pg.wait_for_timeout(500)
    chk("deleted confirmation", pg.get_by_text("Your account has been deleted.").count()>0)
    pg.get_by_role("button",name="Back to start").click(); pg.wait_for_timeout(300)
    chk("ends on landing", pg.get_by_role("link",name="New registration").count()>0 or pg.get_by_text("New registration").count()>0)
    pg.goto(B+"/login"); pg.locator("input").nth(0).fill("9555500001"); pg.locator("input[type=password]").fill("4321")
    pg.get_by_role("button",name="Sign in",exact=True).click(); pg.wait_for_timeout(400)
    chk("deleted account cannot sign in", pg.get_by_text("Mobile number or PIN is incorrect.").count()>0)
    # admin sees request
    pg.goto(B+"/staff"); pg.locator("input").nth(0).fill("admin"); pg.locator("input[type=password]").fill("admin123")
    pg.get_by_role("button",name="Sign in",exact=True).click(); pg.wait_for_timeout(500)
    pg.goto(B+"/admin/players"); pg.get_by_role("button",name="Accounts").click() if pg.get_by_role("button",name="Accounts").count() else pg.get_by_text("Accounts").click(); pg.wait_for_timeout(300)
    chk("admin sees deletion request", pg.get_by_text("Deletion requests (1)").count()>0)
    pg.screenshot(path=S+"/d_admin.png")
    pg.on("dialog",lambda d:d.accept())
    pg.get_by_role("button",name="Dismiss").click(); pg.wait_for_timeout(300)
    chk("request dismissed", pg.get_by_text("Deletion requests").count()==0)
    chk("no console errors", len(errs)==0)
    if errs: print(errs)
    b.close()
print(f"\n{ok} passed, {bad} failed"); raise SystemExit(1 if bad else 0)
