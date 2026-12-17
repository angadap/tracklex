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
    pg.goto(B+"/staff"); pg.locator('input').nth(0).fill("admin"); pg.locator('input[type=password]').fill("admin123")
    pg.get_by_role("button",name="Sign in",exact=True).click(); pg.wait_for_timeout(500)
    pg.goto(B+"/admin/tournaments"); pg.get_by_text("Warje Olympics 2026").first.click(); pg.get_by_text("Open · Men singles").click(); pg.wait_for_timeout(300)
    # seed rows show the player's name next to a small box
    chk("seed row shows the player name", pg.get_by_text("Player 0",exact=True).count()>0)
    pg.screenshot(path=S+"/m_seeds.png",full_page=True)
    # no stages: remove the default one to see the quick setup
    pg.get_by_label("Edit Knockout").first.click(); pg.get_by_role("button",name="Delete stage").click(); pg.wait_for_timeout(300)
    chk("quick setup offered when no stages", pg.get_by_text("How should this category be played?").count()==1)
    pg.screenshot(path=S+"/m_quick.png",full_page=True)
    pg.get_by_role("button",name="Knockout, I pick who plays whom").click(); pg.wait_for_timeout(400)
    chk("hand draw sheet opens with players", pg.get_by_text("Players not placed (8)").count()==1)
    # drag Player 0 onto first slot with the mouse
    chip=pg.get_by_role("button",name="Player 0",exact=True).first
    slot=pg.locator('[data-slot="0:0"]'); cb=chip.bounding_box(); sb=slot.bounding_box()
    pg.mouse.move(cb["x"]+10,cb["y"]+10); pg.mouse.down(); pg.mouse.move(sb["x"]+30,sb["y"]+20,steps=8); pg.mouse.up(); pg.wait_for_timeout(200)
    chk("drag puts player in the slot", pg.get_by_text("Players not placed (7)").count()==1)
    # tap to select then tap slot
    pg.get_by_role("button",name="Player 1",exact=True).first.click(); pg.locator('[data-slot="0:1"]').click(); pg.wait_for_timeout(200)
    chk("tap then tap places a player", pg.get_by_text("Players not placed (6)").count()==1)
    pg.get_by_role("button",name="Shuffle the rest").click(); pg.wait_for_timeout(200)
    chk("shuffle places everyone", pg.get_by_text("Everyone is placed.").count()==1)
    pg.screenshot(path=S+"/m_hand.png")
    pg.get_by_role("button",name="Save 4 matches").click(); pg.wait_for_timeout(500)
    chk("matches saved", pg.get_by_text("4 of 4 played").count()==0 and pg.get_by_text("0 of 4 played").count()==1)
    pg.screenshot(path=S+"/m_done.png",full_page=True)
    chk("no console errors", not errs)
    if errs: print(errs[:3])
    b.close()
print(f"\n{ok} passed, {bad} failed")
