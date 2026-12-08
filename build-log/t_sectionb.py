"""Section B checks: naming, reasons, Compare options, re-check on edit, override in history."""
import sys, pathlib
from playwright.sync_api import sync_playwright

REPO = pathlib.Path(sys.argv[1]).resolve()
OUT = pathlib.Path(sys.argv[2]).resolve(); OUT.mkdir(parents=True, exist_ok=True)
URL = (REPO / "index.html").as_uri()
fails = []
def ok(cond, msg):
    print(("PASS " if cond else "FAIL ") + msg)
    if not cond: fails.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.goto(URL + "#profile")
    pg.evaluate("localStorage.clear()"); pg.reload()
    pg.click('[data-action="wf-review"]')
    pg.wait_for_selector("#review-dialog[open]")
    d = pg.locator("#review-dialog")

    # 1. Naming and reasons
    chips = d.locator(".erow .conf").all_inner_texts()
    ok(any("High confidence" in c for c in chips), "High confidence label")
    ok(any("Needs review" in c for c in chips), "Needs review label")
    ok(any("No signal" in c for c in chips), "No signal label")
    ok(not any("Not Validated" in c for c in chips), "Not Validated is gone")
    ct = d.locator('.erow[data-id="companyType"] .why')
    ok(ct.is_visible(), "Needs review reasons open by default")
    ok(ct.locator(".why__r").count() == 3, "Company Type has 3 reasons")
    ok(ct.locator(".why__r--for").count() == 1 and ct.locator(".why__r--against").count() == 2, "one reason for, two against (conflicting signals)")
    ok(d.locator('.erow[data-id="taxId"] .why').is_visible(), "No signal reason open by default")
    ok(not d.locator('.erow[data-id="phone"] .why').is_visible(), "High confidence reasons hidden behind the info button")
    d.locator('.erow[data-id="phone"] [data-action="why"]').click()
    ok(d.locator('.erow[data-id="phone"] .why').is_visible(), "info button shows High confidence reasons")
    d.locator('.erow[data-id="phone"] [data-action="why"]').click()
    pg.screenshot(path=str(OUT / "b5-1-three-signals.png"))

    # 2. Compare options: Iteration 1
    pg.select_option("#compare", "score")
    pg.wait_for_timeout(100)
    chips = d.locator(".erow .conf").all_inner_texts()
    ok(any("54%" in c for c in chips) and any("96%" in c for c in chips), "Iteration 1 shows percentages")
    ok(any("—" in c for c in chips), "Iteration 1 shows a dash for No signal")
    ok(d.locator(".erow .why").count() == 0, "Iteration 1 shows no reasons")
    ok("demo numbers" in d.locator(".ai-summary").inner_text(), "Iteration 1 says demo numbers")
    pg.screenshot(path=str(OUT / "b2-iteration-1-score.png"))
    pg.select_option("#compare", "label")
    pg.wait_for_timeout(100)
    ok(d.locator('.erow[data-id="companyType"] .why').is_visible(), "back to Iteration 2")
    pg.screenshot(path=str(OUT / "b2-iteration-2-label-why.png"))

    # 3. Re-check after an edit: Company Type → registry value
    d.locator("#val-companyType").click()
    d.locator('#lb-companyType [data-value="Public Limited Company (PLC)"]').click()
    pg.wait_for_timeout(150)
    ok("Checking" in d.locator('.erow[data-id="companyType"] .conf').inner_text(), "shows Checking… right after the edit")
    pg.screenshot(path=str(OUT / "b5-2a-checking.png"))
    # Approve waits while checking
    d.locator('#review-actions [data-action="approve"]').click()
    ok(pg.locator(".actions-note").count() == 1 and "Checking the signal" in pg.locator(".actions-note").inner_text(), "Approve waits for the check")
    pg.wait_for_timeout(1000)
    chip = d.locator('.erow[data-id="companyType"] .conf').inner_text()
    ok("High confidence" in chip, f"turns High confidence after the check ({chip!r})")
    why = d.locator('.erow[data-id="companyType"] .why')
    ok(why.is_visible() and "Matches the registry record" in why.inner_text(), "shows why it changed")
    ok("2 needs review" not in d.locator(".ai-summary").inner_text(), "summary updates")
    pg.screenshot(path=str(OUT / "b5-2b-now-high.png"))
    # back to requester's value restores the original signal
    d.locator("#val-companyType").click()
    d.locator('#lb-companyType [data-value="Green Corporation"]').click()
    pg.wait_for_timeout(1100)
    ok("Needs review" in d.locator('.erow[data-id="companyType"] .conf').inner_text(), "back to the proposed value restores Needs review")
    # another value: still needs review, names the registry
    d.locator("#val-companyType").click()
    d.locator('#lb-companyType [data-value="Social Enterprise"]').click()
    pg.wait_for_timeout(1100)
    ok("Registry lists" in d.locator('.erow[data-id="companyType"] .why').inner_text(), "a non-registry value still needs review")
    # a free-text edit: Employee Count
    inp = d.locator("#val-employees"); inp.fill("300"); inp.press("Tab")
    pg.wait_for_timeout(1100)
    ok("No signal" in d.locator('.erow[data-id="employees"] .conf').inner_text(), "an edited value no source can check is No signal")
    d.locator('.erow[data-id="employees"] [data-action="revert"]').click()
    pg.wait_for_timeout(1100)
    ok("High confidence" in d.locator('.erow[data-id="employees"] .conf').inner_text(), "revert restores High confidence")

    # 4. Override: approve with Company Type still Needs review
    d.locator("#val-companyType").click()
    d.locator('#lb-companyType [data-value="Green Corporation"]').click()
    pg.wait_for_timeout(1100)
    d.locator('#review-actions [data-action="approve"]').click()
    pg.wait_for_selector("#confirm-dialog[open]")
    pg.click("#confirm-ok")
    pg.wait_for_selector("#toast:not([hidden])")
    t = pg.locator("#toast-text").inner_text()
    ok("1 applied despite Needs review" in t, f"toast notes the override ({t!r})")
    pg.screenshot(path=str(OUT / "b5-3a-toast.png"))
    pg.click("#toast-view")
    pg.wait_for_selector("#review-dialog[open]")
    note = d.locator('.hrow[data-hfield="companyType"] .hrow__note')
    ok(note.count() == 1 and "Approved after warning · signal was Needs review" in note.inner_text(), "View DCR notes the override on the row")
    ok(d.locator(".hrow__note").count() == 1, "only the overridden field is noted")
    d.locator('.hrow[data-hfield="companyType"] [data-action="hist-toggle"]').click()
    sig = d.locator('.hrow[data-hfield="companyType"] .hist__signal').inner_text()
    ok("Signal at decision: Needs review" in sig and "applied by the reviewer" in sig, "history records the signal at decision time")
    d.locator('.hrow[data-hfield="phone"] [data-action="hist-toggle"]').click()
    ok("Signal at decision: High confidence" in d.locator('.hrow[data-hfield="phone"] .hist__signal').inner_text(), "High fields record their signal too")
    pg.screenshot(path=str(OUT / "b5-3b-history.png"))

    # 5. Keyboard: Company Type dropdown by keyboard triggers the re-check
    pg.evaluate("localStorage.clear()"); pg.goto(URL + "#profile"); pg.reload()
    pg.click('[data-action="wf-review"]'); pg.wait_for_selector("#review-dialog[open]")
    pg.focus("#val-companyType"); pg.keyboard.press("ArrowDown")
    for _ in range(6):
        if "PLC" in (pg.evaluate("document.querySelector('#lb-companyType .is-active')?.textContent || ''")): break
        pg.keyboard.press("ArrowDown")
    pg.keyboard.press("Enter"); pg.wait_for_timeout(1100)
    ok("High confidence" in d.locator('.erow[data-id="companyType"] .conf').inner_text(), "keyboard pick re-checks too")
    ok(pg.evaluate("document.activeElement.id") == "val-companyType", "focus stays on the field after the check")

    # 6. Draft restore recomputes the signal (Simulate draft sets Company Type to PLC)
    pg.select_option("#simulate", "draft"); pg.wait_for_selector("#review-dialog[open]")
    ok("High confidence" in d.locator('.erow[data-id="companyType"] .conf').inner_text(), "restored draft shows the re-checked signal")

    # 7. Large request still works with the new reasons
    pg.select_option("#simulate", "large"); pg.wait_for_timeout(7000)
    ok("No signal" in d.locator(".ai-summary").inner_text() or "no signal" in d.locator(".ai-summary").inner_text(), "large request summary")

    ok(not errs, f"no console errors {errs}")
    b.close()
print(f"\n{len(fails)} failed")
sys.exit(1 if fails else 0)
