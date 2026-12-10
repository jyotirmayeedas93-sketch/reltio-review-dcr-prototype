"""Stage 3: AI-drafted rejection reason."""
import sys, pathlib
from playwright.sync_api import sync_playwright
URL = (pathlib.Path(sys.argv[1]).resolve() / "index.html").as_uri()
OUT = pathlib.Path(sys.argv[2]).resolve(); OUT.mkdir(parents=True, exist_ok=True)
fails = []
def ok(c, m): print(("PASS " if c else "FAIL ") + m); (None if c else fails.append(m))
def fresh(pg):
    pg.goto(URL + "#profile"); pg.evaluate("localStorage.clear()"); pg.reload()
    pg.click('[data-action="wf-review"]'); pg.wait_for_selector("#review-dialog[open]")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))
    fresh(pg); d = pg.locator("#review-dialog")

    # Needs review with evidence → AI draft
    d.locator('.erow[data-id="companyType"] [data-action="reject-field"]').click()
    ta = d.locator("#reason-input-companyType")
    txt = ta.input_value()
    ok("Company Type: Green Corporation doesn't match the registry, which lists Public Limited Company (PLC)." in txt, f"draft names the evidence ({txt!r})")
    ok(txt.endswith("Please use the registry's value, or attach a document that confirms yours."), "draft ends with what to do")
    ok(d.locator("#reason-companyType .reason__tag").text_content().strip() == "AI draft", "labelled AI draft")
    ok(d.locator('#reason-companyType [data-chip="conflict"]').get_attribute("aria-pressed") == "true", "chip matches the evidence")
    ok(pg.evaluate("document.activeElement.id") == "reason-input-companyType", "focus in the box")
    ok(d.locator('#reason-companyType [data-action="reason-regen"]').is_hidden(), "Restore AI draft hidden while the text is the AI draft")
    ok(not d.locator('#reason-companyType [data-action="reason-submit"]').is_disabled(), "Reject field enabled with the draft")
    pg.screenshot(path=str(OUT / "s3-ai-draft.png"))
    # chip steers the action sentence
    d.locator('#reason-companyType [data-chip="document"]').click()
    ok(ta.input_value().endswith("Please attach a document that confirms this value."), "chip rewrites what to do")
    ok("doesn't match the registry" in ta.input_value(), "evidence sentence kept")
    # editing turns AI draft into Edited
    ta.press("End"); ta.type(" Thanks.")
    ok(d.locator("#reason-companyType .reason__tag").text_content().strip() == "Edited", "editing shows Edited")
    ok(d.locator('#reason-companyType [data-action="reason-regen"]').is_visible() and d.locator('#reason-companyType [data-action="reason-regen"]').text_content() == "Restore AI draft", "Restore AI draft appears after an edit")
    pg.screenshot(path=str(OUT / "s3-edited.png"))
    # Restore AI draft puts the draft back and hides itself
    d.locator('#reason-companyType [data-action="reason-regen"]').click()
    ok(not ta.input_value().endswith("Thanks.") and d.locator("#reason-companyType .reason__tag").text_content().strip() == "AI draft", "Restore AI draft restores the AI draft")
    ok(ta.input_value().endswith("Please attach a document that confirms this value."), "restore keeps the chosen chip")
    ok(d.locator('#reason-companyType [data-action="reason-regen"]').is_hidden(), "Restore AI draft hides again")
    # Clear empties and disables Reject field
    d.locator('#reason-companyType [data-action="reason-clear"]').click()
    ok(ta.input_value() == "" and d.locator('#reason-companyType [data-action="reason-submit"]').is_disabled(), "Clear empties; comment still required")
    ok(d.locator("#reason-companyType .reason__tag").count() == 0, "no AI label after Clear")
    d.locator('#reason-companyType [data-action="reason-regen"]').click()
    ok(d.locator('#reason-companyType [data-chip="conflict"]').get_attribute("aria-pressed") == "true" and "registry's value" in ta.input_value(), "restore after Clear brings back the evidence's chip")
    # send as is
    d.locator('#reason-companyType [data-action="reason-submit"]').click(); pg.wait_for_timeout(300)
    card = pg.locator("#rail-list .cmt").last
    ok("AI draft · sent as is" in card.text_content(), "comment card says AI draft · sent as is")

    # No signal deletion (Tax ID) → document draft
    d.locator('.erow[data-id="taxId"] [data-action="reject-field"]').click()
    t2 = d.locator("#reason-input-taxId").input_value()
    ok(t2 == "Tax ID: no external source can confirm removing this regulated value. Please attach a document that supports the change.", f"No signal draft ({t2!r})")
    d.locator("#reason-input-taxId").press("End"); d.locator("#reason-input-taxId").type(" It's still needed for filings.")
    d.locator('#reason-taxId [data-action="reason-submit"]').click(); pg.wait_for_timeout(300)
    ok("AI draft · edited by the reviewer" in pg.locator("#rail-list .cmt").last.text_content(), "edited draft marked as edited")

    # High confidence → no draft, chips only, reviewer's own
    d.locator('.erow[data-id="phone"] [data-action="reject-field"]').click()
    ok(d.locator("#reason-input-phone").input_value() == "", "High confidence: no draft")
    ok(d.locator("#reason-phone .reason__tag").count() == 0, "High confidence: no AI label")
    ok(d.locator('#reason-phone [data-action="reason-regen"]').count() == 0, "High confidence: no Restore AI draft")
    d.locator('#reason-phone [data-chip="format"]').click()
    ok(d.locator("#reason-input-phone").input_value() == "Phone: Please correct the format and resubmit.", f"chip on High inserts only the reviewer's pick ({d.locator('#reason-input-phone').input_value()!r})")
    ok(d.locator("#reason-phone .reason__tag").count() == 0, "chip text isn't labelled AI")
    pg.screenshot(path=str(OUT / "s3-high-no-draft.png"))
    d.locator('#reason-phone [data-action="reason-submit"]').click(); pg.wait_for_timeout(300)
    ok("AI draft" not in pg.locator("#rail-list .cmt").last.text_content(), "reviewer's own reason has no AI mark")

    # Esc cancels and drops the draft
    d.locator('.erow[data-id="website"] [data-action="reject-field"]').click()
    d.locator("#reason-input-website").press("Escape"); pg.wait_for_timeout(200)
    ok(d.locator("#reason-website").count() == 0, "Esc cancels")

    # Resubmit → View DCR shows origin
    d.locator('#review-actions [data-action="resubmit"]').click()
    if pg.locator("#confirm-dialog[open]").count(): pg.click("#confirm-ok")
    pg.wait_for_selector("#toast:not([hidden])"); pg.locator('#req-dcr [data-action="wf-review"]').click(); pg.wait_for_selector("#review-dialog[open]")
    rail = pg.locator("#rail-list").text_content()
    ok("AI draft · sent as is" in rail and "AI draft · edited by the reviewer" in rail, "sent-back DCR keeps where each comment came from")
    pg.screenshot(path=str(OUT / "s3-history.png"))

    # Keyboard: Clear, chips and Restore AI draft reachable by Tab, Ctrl+Enter still submits
    fresh(pg)
    d.locator('.erow[data-id="companyType"] [data-action="reject-field"]').click()
    pg.keyboard.press("Shift+Tab")
    ok(pg.evaluate("document.activeElement.dataset.action") == "reason-clear", "Clear reachable by keyboard")
    pg.keyboard.press("Shift+Tab")
    ok(pg.evaluate("document.activeElement.dataset.action") == "reason-chip", "chips reachable by keyboard (hidden Restore skipped)")
    pg.focus("#reason-input-companyType"); pg.keyboard.type(" x")
    pg.keyboard.press("Shift+Tab"); pg.keyboard.press("Shift+Tab")
    ok(pg.evaluate("document.activeElement.dataset.action") == "reason-regen", "Restore AI draft reachable by keyboard after an edit")
    pg.keyboard.press("Enter")
    pg.focus("#reason-input-companyType"); pg.keyboard.press("Control+Enter"); pg.wait_for_timeout(300)
    ok(d.locator('.erow[data-id="companyType"].erow--rejected').count() == 1, "Ctrl+Enter sends the draft")
    ok(not errs, f"no page errors {errs}")
    b.close()
print(f"\n{len(fails)} failed"); sys.exit(1 if fails else 0)
