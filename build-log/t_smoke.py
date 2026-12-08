"""Regression smoke: existing flows still work on the new branch; contrast of new elements."""
import sys, pathlib
from playwright.sync_api import sync_playwright
URL=(pathlib.Path(sys.argv[1]).resolve()/"index.html").as_uri()
fails=[]
def ok(c,m): print(("PASS " if c else "FAIL ")+m); (None if c else fails.append(m))
CONTRAST = """(sel) => [...document.querySelectorAll(sel)].map(el => {
  const rgb = s => s.match(/\\d+(\\.\\d+)?/g).slice(0,3).map(Number);
  const lum = c => { const a = c.map(v => { v/=255; return v <= .03928 ? v/12.92 : ((v+.055)/1.055)**2.4 }); return .2126*a[0]+.7152*a[1]+.0722*a[2] };
  let bgEl = el, bg; while (bgEl) { bg = getComputedStyle(bgEl).backgroundColor; if (!/rgba\\(.*, 0\\)|transparent/.test(bg)) break; bgEl = bgEl.parentElement; }
  const f = lum(rgb(getComputedStyle(el).color)), b = lum(rgb(bg));
  return [el.textContent.trim().slice(0,40), +((Math.max(f,b)+.05)/(Math.min(f,b)+.05)).toFixed(2)]; })"""
with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--no-sandbox"]); pg=b.new_page(viewport={"width":1440,"height":900})
    errs=[]; pg.on("pageerror",lambda e: errs.append(str(e)))
    pg.goto(URL+"#profile"); pg.evaluate("localStorage.clear()"); pg.reload()
    pg.click('[data-action="wf-review"]'); pg.wait_for_selector("#review-dialog[open]")
    d=pg.locator("#review-dialog")
    # contrast of new elements (label mode, then score mode)
    for sel in [".conf", ".why__r"]:
        for t, r in pg.evaluate(CONTRAST, sel): ok(r >= 4.5, f"contrast {r} · {t}")
    pg.select_option("#compare","score"); pg.wait_for_timeout(100)
    for t, r in pg.evaluate(CONTRAST, ".conf--score"): ok(r >= 4.5, f"contrast {r} · score {t}")
    pg.select_option("#compare","label")
    d.locator("#val-employees").fill("300"); d.locator("#val-employees").press("Tab"); pg.wait_for_timeout(100)
    for t, r in pg.evaluate(CONTRAST, ".conf--checking"): ok(r >= 4.5, f"contrast {r} · {t}")
    pg.wait_for_timeout(1000)
    # R14 reject a field with a reason, then Resubmit
    d.locator('.erow[data-id="website"] [data-action="reject-field"]').click()
    d.locator("#reason-input-website").fill("Use the old domain.")
    d.locator('[data-action="reason-submit"]').click(); pg.wait_for_timeout(300)
    ok(d.locator('.erow[data-id="website"].erow--rejected').count()==1, "field rejection with reason (R14)")
    ok(d.locator('#review-actions [data-action="resubmit"]').count()==1, "Approve becomes Resubmit")
    d.locator('#review-actions [data-action="resubmit"]').click()
    pg.wait_for_selector("#confirm-dialog[open]"); pg.click("#confirm-ok")
    pg.wait_for_selector("#toast:not([hidden])")
    ok("returned" in pg.locator("#toast-text").inner_text(), "resubmitted toast")
    pg.click("#toast-view"); pg.wait_for_selector("#review-dialog[open]")
    ok(d.locator('.hrow[data-hfield="website"]').count()==1, "View DCR after resubmit")
    ok(d.locator(".hrow__note").count()==1, "only the Needs review field counts as an override (the reviewer's own edit doesn't)")
    # Simulate scenarios
    for sc, wait in [("merged",800),("submitFails",500),("largeFails",8000)]:
        pg.keyboard.press("Escape"); pg.select_option("#simulate", sc); pg.wait_for_timeout(wait)
        ok(pg.locator("#review-dialog[open]").count()==1, f"Simulate {sc} opens the review")
    ok("couldn't load" in d.inner_text(), "part-failure message")
    # merge flow still blocks Approve
    pg.keyboard.press("Escape"); pg.select_option("#simulate","merged"); pg.wait_for_timeout(800)
    d.locator('#review-actions [data-action="approve"]').click(); pg.wait_for_timeout(200)
    ok("merge" in pg.locator(".actions-note").inner_text(), "merge still blocks Approve with a reason")
    # Inbox panel shows the new chips and reasons
    pg.keyboard.press("Escape"); pg.click("#reset-demo"); pg.goto(URL+"#inbox"); pg.wait_for_timeout(300)
    pg.locator("#open-dcr").click(); pg.wait_for_timeout(300)
    ok("Needs review" in pg.locator("#review-panel").inner_text() and "Registry lists" in pg.locator("#review-panel").inner_text(), "Inbox panel shows label and reasons")
    ok(not errs, f"no page errors {errs}")
    b.close()
print(f"\n{len(fails)} failed"); sys.exit(1 if fails else 0)
