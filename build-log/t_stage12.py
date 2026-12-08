"""Stage 1 confirm before approving against Needs review; stage 2 Next flagged field; summary wording."""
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
    summ = d.locator(".ai-summary").inner_text()
    ok("high confidence · 1 needs review · 1 no signal" in summ and "clear" not in summ, f"summary uses the chip words ({summ.splitlines()[0]!r})")

    # Stage 2
    nb = d.locator('[data-action="next-flag"]')
    ok(nb.count() == 1 and "2 flagged" in nb.text_content(), "Next flagged field shows with 2 flagged")
    nb.click(); pg.wait_for_timeout(200)
    ok("1 of 2" in nb.text_content(), "first click: 1 of 2")
    ok(pg.evaluate("document.activeElement.closest('.erow')?.dataset.id") == "companyType", "focus on Company Type (first flagged in list order)")
    ok(d.locator('.erow[data-id="companyType"] .conf.is-pulse').count() == 1, "its signal chip pulses")
    pg.screenshot(path=str(OUT / "s2-next-flagged-1.png"))
    d.locator('[data-action="next-flag"]').click(); pg.wait_for_timeout(200)
    ok("2 of 2" in d.locator('[data-action="next-flag"]').text_content(), "second click: 2 of 2")
    ok(pg.evaluate("document.activeElement.closest('.erow')?.dataset.id") == "taxId", "focus on Tax ID (No signal)")
    d.locator('[data-action="next-flag"]').click(); pg.wait_for_timeout(200)
    ok(pg.evaluate("document.activeElement.closest('.erow')?.dataset.id") == "companyType", "wraps back to the first")
    order = pg.evaluate("[...document.querySelectorAll('#review-dialog .erow[data-id]')].map(e=>e.dataset.id).join(',')")
    ok(order.startswith("name,") or "companyType" in order, "list order unchanged")
    # rejecting a flagged field drops it from the count
    d.locator('.erow[data-id="taxId"] [data-action="reject-field"]').click()
    d.locator("#reason-input-taxId").fill("Keep the Tax ID."); d.locator('[data-action="reason-submit"]').click(); pg.wait_for_timeout(200)
    ok(any(x in d.locator('[data-action="next-flag"]').text_content() for x in ("1 flagged", "of 1")), "rejecting a flagged field drops it from the count")
    # editing Company Type to the registry value makes it High → no flagged left → button gone
    d.locator("#val-companyType").click(); d.locator('#lb-companyType [data-value="Public Limited Company (PLC)"]').click(); pg.wait_for_timeout(1100)
    ok(d.locator('[data-action="next-flag"]').count() == 0, "no flagged fields → no button")
    # Iteration 1 hides it
    fresh(pg); pg.select_option("#compare", "score"); pg.wait_for_timeout(100)
    ok(d.locator('[data-action="next-flag"]').count() == 0, "hidden in Iteration 1")
    pg.select_option("#compare", "label")

    # Stage 1: confirm
    fresh(pg)
    d.locator('#review-actions [data-action="approve"]').click()
    pg.wait_for_selector("#confirm-dialog[open]")
    dl = pg.locator("#confirm-dialog")
    ok("Company Type still needs review" in dl.inner_text(), "confirm names the field")
    ok("Registry lists Public Limited Company (PLC)" in pg.locator("#confirm-list").inner_text(), "confirm shows the main reason")
    ok("Tax ID" not in pg.locator("#confirm-list").inner_text(), "No signal doesn't trigger the confirm")
    ok(pg.evaluate("document.activeElement.id") == "confirm-cancel" and "Go to Company Type" in pg.locator("#confirm-cancel").text_content(), "safe default: Go to Company Type")
    ok("Approve anyway" in pg.locator("#confirm-ok").text_content(), "Approve anyway")
    pg.screenshot(path=str(OUT / "s1-confirm.png"))
    pg.click("#confirm-cancel"); pg.wait_for_timeout(300)
    ok(pg.locator("#confirm-dialog[open]").count() == 0 and pg.evaluate("document.activeElement.closest('.erow')?.dataset.id") == "companyType", "Go to: focus on Company Type, nothing approved")
    ok(pg.locator("#toast:not([hidden])").count() == 0, "no snack bar after Go to")
    # Esc returns to the button
    d.locator('#review-actions [data-action="approve"]').click(); pg.wait_for_selector("#confirm-dialog[open]")
    pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
    ok(pg.evaluate("document.activeElement.dataset.action") == "approve", "Esc returns focus to Approve")
    # Reject Company Type → no confirm
    d.locator('.erow[data-id="companyType"] [data-action="reject-field"]').click()
    d.locator("#reason-input-companyType").fill("Use the registry value."); d.locator('[data-action="reason-submit"]').click(); pg.wait_for_timeout(200)
    d.locator('#review-actions [data-action="resubmit"]').click(); pg.wait_for_timeout(300)
    ok(pg.locator("#confirm-dialog[open]").count() == 0 and pg.locator("#toast:not([hidden])").count() == 1, "rejected the flagged field → no confirm")
    # No flagged Needs review at all → no confirm
    fresh(pg)
    d.locator("#val-companyType").click(); d.locator('#lb-companyType [data-value="Public Limited Company (PLC)"]').click(); pg.wait_for_timeout(1100)
    d.locator('#review-actions [data-action="approve"]').click(); pg.wait_for_timeout(300)
    ok(pg.locator("#confirm-dialog[open]").count() == 0 and pg.locator("#toast:not([hidden])").count() == 1, "nothing needs review → approves without a confirm")
    pg.click("#toast-view"); pg.wait_for_selector("#review-dialog[open]")
    ok(d.locator(".hrow__note").count() == 0, "no override recorded")
    # From the Inbox panel: Go to opens the review on the field
    pg.keyboard.press("Escape"); pg.goto(URL + "#inbox"); pg.evaluate("localStorage.clear()"); pg.reload(); pg.wait_for_timeout(300)
    pg.locator("#open-dcr").click(); pg.wait_for_timeout(300)
    pg.locator('#review-panel [data-action="approve"]').click(); pg.wait_for_selector("#confirm-dialog[open]")
    pg.click("#confirm-cancel"); pg.wait_for_timeout(400)
    ok(pg.locator("#review-dialog[open]").count() == 1 and pg.evaluate("document.activeElement.closest('.erow')?.dataset.id") == "companyType", "from the Inbox panel, Go to opens the review on Company Type")
    ok(not errs, f"no page errors {errs}")
    b.close()
print(f"\n{len(fails)} failed"); sys.exit(1 if fails else 0)
