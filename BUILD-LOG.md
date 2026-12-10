# Build log: section B, AI decision support

Branch `ai-decision-support`, made from `interaction-spec`. Built with Claude in a cloud workspace, tested in a headless browser, then written to the Mac folder; Jyotirmayee commits and pushes. Screenshots and test scripts are in `build-log/`.

Spec this was built from: `claude/section-b-ai-decision-support-spec.md` in the Claude project (locked 7 Dec 2026).

---

## Entry 1 · 7 Dec 2026 · B.2 iterations and B.5 states

### What was built

| Part | What changed | Files |
| --- | --- | --- |
| Naming | High Confidence / Needs review / Not Validated → **High confidence / Needs review / No signal**. Code key `notvalidated` → `nosignal` | `app.js`, `data.js`, `styles.css` |
| Reasons | Each signal has 2–3 short reasons that name their evidence, marked for (✓), against (!) or a note (?). An icon carries the meaning, not colour. Company Type shows a conflict: 1 for, 2 against | `data.js`, `app.js`, `styles.css` |
| B.2 Compare options | A menu next to Simulate… switches the confidence display: Iteration 1 = score + colour (demo numbers, no reasons, "—" when there's no score); Iteration 2 = label + why | `index.html`, `app.js`, `styles.css` |
| B.5 Updates as you edit | Committing an edit shows "Checking…" (0.9 s), then the new level and reasons, opened so the reviewer sees why. Registry value → High; other Company Type value → Needs review; failed validation → Needs review; any other new value → No signal; back to the requester's value → the original signal. Approve waits while a check runs. Picks, typed edits, revert and restored drafts all re-check | `app.js` |
| B.5 Override | On Approve or Resubmit, every applied field still at Needs review is recorded as an override: the snack bar ("1 applied despite Needs review"), a note on the row in View DCR ("Approved · signal was Needs review"), and "Signal at decision: …" on every field's history step | `app.js`, `styles.css` |
| Docs | README: branch note, "AI decision support" section, updated principles | `README.md` |

### Your prompts (verbatim, from the planning chat)

| Type | Your words | What it changed |
| --- | --- | --- |
| TELL | "do you think the hiring manager would go with that. I feel we should only show two iterations, first iteration had this(we need to decide whats that, it could be combination too which we considered after secondary research may be) and then we decided to go with D because..., I feel this should be the narrative" | B.2 went from four parallel options to two iterations with a reason for the change. The switcher has two options, not four |
| TELL | "Let's go with option A" | Kept your shipped naming (High confidence / Needs review) instead of the plan's High/Medium/Low |
| TELL | "So, what I feel is we should be focusing on section B first … Once we have that in the repo, then we can decide how do we show the designing through agents part" | Order: build section B first, write section A later from this log |
| TELL | "so this will be a completely new branch along with main and interaction spec?" | Kept `main` and `interaction-spec` untouched; new third branch |

### Agent got it wrong

| # | What was wrong | How it was caught | Correction | Result |
| --- | --- | --- | --- | --- |
| 1 | I planned B.2 as four parallel options (percentage, label, colour only, label + why) | You, before the build: "do you think the hiring manager would go with that" | Two iterations: score + colour → label + why, with the reasons for the change | One clear story; a two-option switcher. Screens: `b2-iteration-1-score.png` → `b2-iteration-2-label-why.png` |
| 2 | The story plan assumed High / Medium / Low; the prototype actually uses High / Needs review / Not Validated | Me, reading `data.js` before building | Raised it as a decision instead of building on the plan | You chose your shipped naming (option A) |
| 3 | I suggested merging `interaction-spec` into `main` | Your build record: you'd asked for no changes to the existing HTML and created the branch yourself | Dropped the merge; new branch on top of `interaction-spec` | `main` and `interaction-spec` unchanged |
| 4 | "Simulate → Draft restored" set Company Type to the registry value but kept the old Needs review signal (stale signal, the same problem R24 was meant to fix) | Browser test | The simulated draft re-checks the restored values | Restored drafts show "High confidence · Matches the registry record" |
| 5 | A value the reviewer typed that no source can check was labelled Needs review, and approving it counted as an override of the reviewer's own edit | Me, reviewing the override results | By our own definitions, no evidence either way is No signal, not Needs review | Only real disagreements with the signal are recorded as overrides |
| 6 | Audit copy read "applied by the reviewer anyway", which sounds like blame | Me, reviewing the View DCR screenshot | Neutral wording: "Signal at decision: Needs review · applied by the reviewer" | `b5-3b-history.png` |

### Decisions made while building

- **Reasons are marked by icon, not colour:** ✓ for, ! against, ? note, plus screen-reader text ("Supports:", "Against:", "Note:").
- **After a re-check the reasons open**, even when the field turns High, so the reviewer sees why it changed. They close again on the next render through ⓘ, as normal.
- **Approve waits for a running check** with a visible note ("Checking the signal for Company Type. One moment."), the same pattern as the large-request load.
- **The re-check runs on commit, not per keystroke:** a value picked, focus leaving the box, revert, or a restored draft.
- **Iteration 1 keeps the AI mark** on the score chip, so the only differences between the iterations are the score vs label and no reasons vs reasons.

### Checks

| Check | Result |
| --- | --- |
| `build-log/t_sectionb.py`: naming, reasons open/closed per level, conflicting reasons, both iterations, Checking → High, Approve waits, revert, other values, typed edit → No signal, override in snack bar and View DCR, signal at decision, keyboard pick, restored draft, large request | 34 checks, all pass |
| `build-log/t_smoke.py`: R14 field rejection, Resubmit, View DCR after resubmit, Simulate merged / submit fails / large part fails, merge still blocks Approve, Inbox panel shows labels and reasons | All pass |
| Contrast of every new chip and reason (label mode, score mode, Checking) | All ≥ 4.5:1 |
| Keyboard: picking a Company Type value with arrow keys + Enter re-checks it; focus stays on the field after the check | Pass |
| Console errors | None |
| Phone width (390 px) | Reasons wrap cleanly. **Not fixed, older issue:** the review dialog scrolls sideways because of the count tiles; it's the same on `interaction-spec` |
| Reduced motion | The Checking spinner uses the existing reduced-motion rule. Not tested separately |

### Rules learned (for the reusable checklist)

- **Check the code before planning on the plan.** The plan's naming wasn't what the prototype had.
- **Every place a value changes must re-check its signal:** edit, pick, revert, draft restore, merge.
- **Keep the state definitions strict:** evidence against = Needs review; no evidence = No signal.
- **Audit copy is neutral:** it records what happened, never judges the reviewer.

### Numbers

- 5 files changed in the app (+163 / −42 lines), plus README, this log and 9 files in `build-log/`.
- 2 iterations, 3 signal states, 8 fields with rewritten reasons.
- 34 section B checks and 12 regression checks (plus contrast) written and passing.
- 6 "agent got it wrong" items: 1 caught by you, 1 by a test, 4 by me while reviewing.

### Still open

- Figma screens and the case study images still say "Not Validated": rename to "No signal" later.
- The demo DCR histories (8kqTMD12, Rw4xLB90) don't record a signal at decision; only your own decided DCR does.
- The summary line still says "6 clear" (the older wording) rather than "6 high confidence". Your call.
- Clips for B.2 and B.5 are not recorded yet.

---

## Entry 2 · 8 Dec 2026 · Stage 1 confirm, stage 2 Next flagged field

Section B is now organised by the autonomy ladder: Inform → Suggest → Draft → Act with approval → Act on its own. This entry finishes Inform and builds Suggest.

### What was built

| Part | What changed | Files |
| --- | --- | --- |
| Stage 1, Inform: confirm | Approve or Resubmit while a Needs review field isn't rejected opens the existing confirm dialog, now with a list: the field, its value and its main reason against. "Go to Company Type" is the default (safe) action and jumps to the row; "Approve anyway" applies it. Esc returns to the button. Only Needs review triggers it. History says "Approved after warning · signal was Needs review" | `app.js`, `index.html`, `styles.css` |
| Stage 2, Suggest: Next flagged field | A helper in the summary line steps through Needs review and No signal fields in list order ("2 flagged", then "1 of 2", "2 of 2", wraps). It scrolls, pulses the signal chip and focuses the row. A field drops out when rejected or when it turns High. Hidden when nothing is flagged and in Iteration 1. From the Inbox panel, "Go to" opens the review on the field | `app.js`, `styles.css` |
| Wording | "6 clear" → "6 high confidence", the same words as the chips | `app.js` |

### Your prompts (verbatim)

| Type | Your words | What it changed |
| --- | --- | --- |
| TELL | "I feel before approving, we should give some disclaimer that this needs review, right? Or in this case, also, where you are showing that message that despite needs review, that is not visible enough." | The override moved from an after-the-fact snack bar line to one confirm before the click (option B) |
| TELL | "So we can go stage by stage, and we can see what we are missing in each stage." | Section B is organised by the autonomy ladder |
| TELL | "It basically is showing a gist of changes. the same thing is shown below too … It will be only useful if they can skip the below section and take decision seeing the summary. … do other competitors' show this. do you have any data to back this?" | The prose DCR summary was dropped as a deliberate no, backed by research (see Decisions) |
| TELL | "Requester fix is something I'm not sure of doing it now. Mostly we are solving for the reviewer, right?" | The fix assist moved to "What's next" |
| TELL | "use terms that the user will understand and what we are already using, i want less cognitive load." | The summary line uses the chip words |

### Agent got it wrong

| # | What was wrong | How it was caught | Correction | Result |
| --- | --- | --- | --- | --- |
| 1 | The override needed no extra step, and the only sign was one line in the snack bar after approving | You, trying the flow | One confirm before applying a Needs review change, only when needed | `s1-confirm.png` |
| 2 | I proposed an AI summary of each DCR at the top of the review | You questioned whether it adds reading, especially for 1–2 change DCRs, and asked for evidence | Research showed summaries help where context is missing or changes are large, and make people skip detail; dropped | A deliberate no for the case study |
| 3 | I hadn't organised the AI work by autonomy level, and the drafted comment had slipped to "optional" | You asked how it was planned | Re-planned stage by stage | Stages 1–3 locked |
| 4 | "Next flagged field" first used the small red outline button, so it looked like REJECT, a destructive action | Me, reviewing the screenshot | Restyled as a neutral purple helper, like Add attribute | `s2-next-flagged.png` |

### Decisions

- **The confirm reuses the existing confirm dialog** (the one P6 and bulk Delete use), with a list added. The safe action has default focus, as in the other confirms.
- **Only Needs review triggers the confirm.** No signal has no evidence against the change, and including it would make the dialog common enough to click through.
- **Deliberate no, the prose DCR summary.** Typical DCRs have one or two changes, so the list already is the summary. ServiceNow summarises approvals because approvers lack context; GitHub summarises code changes of hundreds of lines. Pew found people click fewer links when an AI summary is shown; summaries at the top anchor judgement more. No MDM tool found that summarises a single change request in the review. The useful part, "look at these first", became Next flagged field.
- **Next flagged field keeps the list order** (D2) and moves focus to the row, like the merge and draft jumps.

### Checks

| Check | Result |
| --- | --- |
| `build-log/t_stage12.py`: summary wording; Next flagged field count, 1 of 2 / 2 of 2 / wrap, focus, pulse, list order, drops rejected and High fields, hidden when none and in Iteration 1; confirm names the field and reason, ignores No signal, default focus on Go to, Go to approves nothing and focuses the row, Esc returns to Approve, no confirm when the flagged field is rejected or turned High, from the Inbox panel Go to opens the review | 26 checks, all pass |
| `t_sectionb.py` and `t_smoke.py` re-run (updated for the confirm) | All pass |
| Console errors | None |

### Rules learned

- **A helper must not borrow an action's style.** Red outline means Reject in this product.
- **Ask for evidence before adding an AI layer.** If a feature only helps when people skip the detail, it works against a review.
- **Warn before an irreversible click, not after.**

### Still open

- Stage 3: AI-drafted rejection comment.
- Clips for stages 1 and 2 not recorded yet.

---

## Entry 3 · 8 Dec 2026 · Stage 3, Draft: AI-drafted rejection reason

### What was built

| Part | What changed | Files |
| --- | --- | --- |
| Draft from evidence | Reject on a field with evidence (Needs review, No signal, or failed validation) opens the inline reason box (R14) pre-filled with a v1 sentence template: what's wrong + the evidence, then what to do. Labelled "✦ AI draft" | `app.js`, `styles.css` |
| No evidence, no draft | Reject on a High confidence field: empty box, no AI label, no Regenerate. A chip there inserts only the reviewer's own pick ("Phone: Please correct the format and resubmit."), not labelled AI | `app.js` |
| Chips | Conflicts with a source · Wrong format · Needs a document. The chip matching the evidence is pre-selected; picking another rewrites the "what to do" sentence and keeps the evidence sentence | `app.js`, `styles.css` |
| Regenerate / Clear / Edited | Regenerate rebuilds the draft; Clear empties it (the comment is still required, so Reject field disables); typing swaps "AI draft" for "Edited", and typing it back to the draft restores "AI draft" | `app.js` |
| Where it came from | Each rejection comment records its origin. The comment card and View DCR show "✦ AI draft · sent as is" or "✦ AI draft · edited by the reviewer"; the reviewer's own reasons carry no mark | `app.js`, `styles.css` |

Drafts produced by the demo data:
- Company Type (Needs review): "Company Type: Green Corporation doesn't match the registry, which lists Public Limited Company (PLC). Please use the registry's value, or attach a document that confirms yours."
- Tax ID removed (No signal, regulated): "Tax ID: no external source can confirm removing this regulated value. Please attach a document that supports the change."

### Your prompts (verbatim)

| Type | Your words | What it changed |
| --- | --- | --- |
| TELL | "you haven't shown those parts where um, where the rejection case, like the AI will write something itself" | The drafted reason came back from "optional" into section B |
| TELL | "for the AI drafted rejected rejection comment, is this something that the competitors are doing right now? That also we need to see." | Competitor check before building (see Decisions) |
| TELL | "Requester fix is something I'm not sure of doing it now. Mostly we are solving for the reviewer, right?" | Draft stage limited to the reviewer's comment |

### Agent got it wrong

| # | What was wrong | How it was caught | Correction | Result |
| --- | --- | --- | --- | --- |
| 1 | The spec had a fourth chip, "Other". It would have done the same as Clear | Me, while building | Dropped; the box is always free text | Three chips |
| 2 | First pass of the chip handler referenced an undefined variable, so chips would have thrown an error | Me, reading the code before the first browser run | Fixed before any test | — |

### Decisions

- **The draft is only as strong as its evidence.** Needs review → "doesn't match…", No signal → "no source can confirm…", failed validation → the validation message. High confidence → no draft.
- **A chip on a High confidence field is the reviewer's choice, not AI output,** so it isn't labelled AI and history records it as the reviewer's.
- **"Edited" replaces "AI draft"** as soon as the text differs, so the requester never sees AI wording presented as untouched when it isn't, and the reviewer sees what they changed.
- **Origin is kept on the comment,** not just in the UI, so View DCR shows it later and the plan's measure (drafts sent as is / edited / cleared) can be counted.
- **Competitors:** Oracle HCM drafts approval comments with AI and saves only when the user presses Save; Jira Service Management drafts replies and gives none without similar requests; GitHub Copilot code review anchors comments to lines and supplements human review; ServiceNow's approvals agent requires a rejection comment but doesn't draft it; Informatica MDM makes the reviewer type the explanation. Established in enterprise tools, missing in MDM.

### Checks

| Check | Result |
| --- | --- |
| `build-log/t_stage3.py`: draft text and label, chip pre-selected, focus, chip rewrites the action, Edited, Regenerate, Clear disables Reject field, sent-as-is / edited marks on the card, No signal draft, High confidence has no draft / label / Regenerate, chip on High isn't AI, Esc cancels, View DCR keeps origins, keyboard reach and Ctrl+Enter | 26 checks, all pass |
| `t_sectionb.py`, `t_smoke.py`, `t_stage12.py` re-run | All pass |
| Contrast of the AI tag, chips, Regenerate/Clear, hint, origin line, Next flagged field | All ≥ 4.5:1 |
| Console errors | None |

### Rules learned

- **No evidence, no AI text.** A draft must point at something the reviewer can see.
- **Label AI wording until a person changes it, then say so.**

### Still open

- Clips for stage 3 not recorded yet.

---

## Entry 4 · 8 Dec 2026 · Proof on a field's comment

Not AI. It supports section B: the AI draft asks for proof, so the product now gives people a way to provide it. In the case study it strengthens highlight 03, Actionable rejection.

### What was built

| Part | What changed | Files |
| --- | --- | --- |
| Reviewer adds proof | The reason box has **Attach file** and **Add link**, with the rule shown ("PDF, PNG, JPG or DOCX, up to 10 MB"). Proof waiting to be sent can be removed; cancelling the reason drops it | `app.js`, `styles.css`, `icons.js` |
| Rules | Wrong types, files over 10 MB and links that aren't a full `https://` address are refused with an inline reason | `app.js` |
| Where it shows | Under the comment on that field, in the Comments panel, and in View DCR under the field and round. No remove once the DCR is decided | `app.js`, `styles.css` |
| Requester's side | Demo history `8kqTMD12`: the reviewer asked in round 2 to "add the source" for Phone; the requester's round 3 reply now carries a ZoomInfo link and `club-office-confirmation.pdf` | `data.js` |
| Icons | Material `attach_file` and `link` added to the icon set | `icons.js` |

### Your prompts (verbatim)

| Type | Your words | What it changed |
| --- | --- | --- |
| TELL | "how to attach a document or any other things that could be required to support the statement. Sorry reviewer is asking the requester, but comment box doesn't have a way to attach anything. also if reviewer wants to attach something how to do." | Found the gap: the AI draft asked for proof nobody could attach |
| TELL | "If you are saying that in community someone has asked for it, that means this is a requirement. And if the other MDMs and competitors are doing it, I feel we should also do it. … see what other MDMs are um, using. Is it only attachment, or uh, there are also other capabilities that we should look into?" | Overruled my "fix the wording" option; research covered files, links, required/optional, limits and attribute-level comments |

### Agent got it wrong

| # | What was wrong | How it was caught | Correction | Result |
| --- | --- | --- | --- | --- |
| 1 | Stage 3's draft told the requester to "attach a document", but no one could attach anything | You | Built proof on comments | The draft's request is now real |
| 2 | I recommended only rewording the draft, treating attachments as scope creep | You: a community request plus competitor parity make it a requirement | Built it, scoped to the reviewer, with the requester's side shown in demo history | This entry |
| 3 | The spec said the requester's proof would be on Company Type in `8kqTMD12`, but that DCR has no Company Type | Me, reading the demo data | Used its Phone thread, where the reviewer had already asked to "add the source" | A real request-and-answer loop |
| 4 | First layout put the proof block inside the footer row, squashing the hint; links showed their site name twice | Me, reviewing the screenshot | Proof block moved above the footer; site name shown once | `p1-reason-with-proof.png` |

### Decisions

- **Proof sits on the field's comment, not on the whole request.** Informatica, Stibo STEP and SAP attach files at the task, workflow or change request level; the field-level version tells the requester exactly what the proof is for.
- **File or link, not just files** (SAP also supports URLs and related records).
- **Rules shown up front** (like Semarchy's file-type and count settings) rather than only as errors.
- **No removal after the decision** (SAP MDG treats attachments as part of the change request; they can only be archived with it).
- **Not built:** an admin setting to require proof for critical fields (Informatica and Semarchy offer required/optional attachments), and AI reading attachments. Both go in the case study as next steps.

### Checks

| Check | Result |
| --- | --- |
| `build-log/t_proof.py`: controls and rule shown, wrong type and over-10 MB refused, PDF attached with size, bad and good links, remove before sending, proof on the card, file and link both open, AI origin still shown, cancel drops proof, View DCR keeps proof with no remove, demo history shows the requester's link and file | 20 checks, all pass |
| All earlier checks re-run | All pass |
| Contrast of the proof controls and rule text | All ≥ 4.5:1 |
| Console errors | None |

### Fixes after trying it (9 Dec)

| Part | What changed | Files |
| --- | --- | --- |
| Regenerate → **Restore AI draft** | The draft is a template built from the evidence, so the same evidence always gives the same text and Regenerate looked broken. Now **Restore AI draft** shows only when the text differs from the AI draft (after an edit or Clear) and puts it back, keeping the chosen chip | `app.js` |
| Esc in the reason box | Esc only worked in the text box; with focus on Attach file it closed the whole Review DCR. Now Esc anywhere in the box cancels the reason, never the dialog | `app.js` |
| Ask before discarding | If the reviewer changed the reason or added proof, Esc and Cancel ask "Discard this rejection?" (**Keep editing** is the default, **Discard**). Unchanged boxes close at once | `app.js` |
| Same for the requester's reply (two-way flow) | Esc anywhere in the Reply box cancels the reply, not Update DCR; if they typed or attached something it asks "Discard this reply?" first | `app.js` |
| File error says which rule | "… can't be attached. Use a PDF, PNG, JPG or DOCX." for a wrong type; "… is 14.2 MB. Files must be 10 MB or less." for size | `app.js` |

**Your prompts (verbatim)**

| Type | Your words | What it changed |
| --- | --- | --- |
| SHOW + TELL | (screenshot of the reason box) "Regenerate is not working: check how regenerate works in similar products, on what logic." | Research: Gmail's Recreate, SAP Fiori's Regenerate and Shape of AI all mean "a different version from the same input", which a template can't honestly give → Restore AI draft |
| TELL | "I attached a file and pressed esc, the screen changed to profile page. I dont know why do we have an esc functionality here? what do you mean by dropping proof? do you mean attachement?" | Found the Esc bug; added the discard question |
| TELL | "How do I approve after rejecting a field, it should be resubmit right?" | My test steps were wrong (in this version Approve becomes Resubmit once a field is rejected) |
| TELL | "yes fix these first, I will check again and if everything is working fine then I will commit" | Fixes made before the proof commit |
| SHOW + TELL | (View DCR screenshot after Resubmit) "if I have rejected a field and resubmitted, that means the DCR is still ongoing. We should not be showing the history until that DCR has been resolved… the reviewer should still see the pop up… he will not be able to make any further changes… this is factually wrong" | Already fixed by the two-way flow (entry 5), which wasn't on the Mac yet; written with these fixes added |
| TELL | "Okay you build two-way flow too, I will check everything and then commit everything together" | Proof, these fixes and the two-way flow go in one commit |

**Agent got it wrong**

| # | What was wrong | How it was caught | Correction |
| --- | --- | --- | --- |
| 5 | Kept a Regenerate button on a template that can't produce a new version | You | Restore AI draft, shown only when it would change something |
| 6 | Esc was wired to the text box only, so after attaching a file it closed the whole Review DCR and lost the work | You | Esc handled anywhere in the box; the dialog's own Esc is held while a reason is open |
| 7 | My try-it steps said "Approve" after a reject | You | Steps corrected: Resubmit, then View DCR |
| 8 | One error message for two rules, so a 14 MB JPG read as "wrong type" | Me, from your screenshot | Separate messages for type and size |

**Checks:** `t_stage3.py` now 33 checks (Restore AI draft hidden/shown/restores/keeps chip/after Clear, keyboard reach); `t_proof.py` now 28 checks (type and size messages, Esc from Attach file keeps the dialog and asks, Keep editing keeps proof, Cancel asks, Discard closes only the box, unchanged Esc from a chip cancels at once). `t_twoway.py` now 42 checks (reply: Esc asks, Keep editing keeps text and proof). All suites pass on the two-way version; no console errors.

### Still open

- The admin "require proof" setting and AI reading attachments: case study only.
- Clips not recorded yet.

---

## Entry 5 · 8 Dec 2026 · The two-way flow: open and closed DCRs, the requester's side, round 3

Not AI. It completes the conversation the redesign is built on ("a review is a conversation") and gives the AI draft and proof a reader on the other side. In the case study it strengthens highlights 03 (Actionable rejection) and 04 (Review history).

### What was built

| Part | What changed |
| --- | --- |
| Open vs closed | Only an approved or rejected DCR opens as View DCR. A sent-back or resubmitted DCR opens in its current state. "This DCR is closed" only shows on a closed one |
| Nothing applied early | Send back no longer applies anything. Fields that weren't rejected are **Accepted** and wait; everything is applied at the final Approve (approval is at DCR level, D3) |
| One word per state | The reviewer's button and step are **Send back / Sent back** (was "Resubmit" / "Sent for resubmission"); the requester **Resubmits**. Snack bar: "2 fields sent back to j.rivera@reltio.com with your comments · 6 accepted" |
| Reviewer, while it's with the requester | Review DCR, locked: banner "Sent back to … · waiting for changes", **Sent back (2)** with your comments and proof, **Accepted (6)** collapsed, no decision buttons, comment box open |
| Requester: Update DCR | **Sent back to you (2)** (working name) with "Change the value, or reply with an explanation or proof." Each row: editable value, the reviewer's comment, proof and AI label, **Reply** (with Attach file / Add link), status Not answered yet → Changed / Replied, undo. Deleted value: "Keep … instead". "0 of 2 answered"; Resubmit blocked with a reason until all are answered. **Accepted** collapsed and read-only. No signals, reasons, summary line, Next flagged field, Reject or Add attribute |
| Round 3 for the reviewer | **Came back to you (2)** open and fully reviewable; "Changed / Replied in round 3"; the requester's reply and proof under the row; the value they resubmitted is the new starting point (tag and undo follow it); changed values re-checked; the earlier comment marked "Resolved in round 3"; counts and confirm only cover the returned fields; **Accepted** collapsed below |
| History | Built from every round: Submitted → Sent back for changes → Resubmitted → Approved, with Accepted steps for fields that waited, who wrote each comment, and "Resolved in round 3" |
| Proof in the comment box | Attach file / Add link under the main comment box, for both people |
| View as | Demo control: Reviewer · Requester |

### Your prompts (verbatim)

| Type | Your words | What it changed |
| --- | --- | --- |
| TELL | "in the main comment box, we don't have anything. So, do you think should we also give option in the main comment box to provide option to add to attach doc or add a link?" | Proof in the main comment box |
| TELL | "the DCR is ongoing, right? So when I am opening the view DCR, why am I getting this that in the comment box that this DCR is closed?" | Found the "closed" bug on sent-back DCRs (it was already on `main`) |
| TELL | "for open DCRs, we should not be having view DCR … the reviewer will … see the pop-up with uh, with a logged review DCR … because it has already been sent to the requester." | Open vs closed; the reviewer's locked view |
| TELL | "I feel we should also show the requester flow, because it is a two-way conversation … Then only it will be complete." | The requester's Update DCR and round 3 |
| TELL | "I don't think it should show applied because applied will only happen after the save." | Nothing applied until approval; "Accepted" |
| TELL | "Instead of showing accepted for each row, can we color code … do we need to show those AI needs review and all those AI related suggestions? No, right? Because this is for requester" | Two groups instead of a label per row; no AI review layer for the requester |
| TELL | "Needs your changes means the requester is bound to change, but that is not the case." | Neutral group name: "Sent back to you" (working name) |

### Agent got it wrong

| # | What was wrong | How it was caught | Correction | Result |
| --- | --- | --- | --- | --- |
| 1 | Sending back applied the accepted fields immediately, a hidden partial approval | You ("applied will only happen after the save") | Accepted fields wait; applied at the final Approve | Snack bar and history say Accepted |
| 2 | My plan put "Applied ✓" on every accepted row | You | Two groups, said once in a heading | `w2-requester-update.png` |
| 3 | I suggested showing the requester the AI re-check | You: the requester isn't the reviewer | The requester sees no signals; only the AI label on the reviewer's comment stays | Requester view has no AI review layer |
| 4 | "Needs your changes" implied the requester must change something | You | "Sent back to you", with a helper line offering change or reply | Working name |
| 5 | A patch swallowed the start of one line, so the page failed to load | Page error in the browser test | Restored the line | — |
| 6 | Round 3 tagged the requester's change as "Updated" (the reviewer's tag), and undo went back to the first proposal | Me, reviewing the round 3 screenshot | The resubmitted value is the new starting point | `w4-reviewer-round3.png` |
| 7 | The closed View DCR still showed the Proof row from the open view | Me, reviewing the history screenshot | Cleared in history | `w5-history.png` |
| 8 | My contrast scanner treated transparent backgrounds as black and reported false failures | The numbers contradicted the screenshot | Fixed the scanner; real contrast passes | — |

### Decisions

- **Nothing applies until approval** keeps related fields consistent (e.g. Address and Postal Code) and gives one moment to audit. Trade-off: good changes wait until the end.
- **Accepted fields are locked for both people.** To change one, the requester makes a new request after this one is approved.
- **The requester answers each returned field** (change or reply) before resubmitting, so nothing comes back unanswered.
- **The reviewer's AI label stays visible to the requester**: AI wording is always labelled.
- **Round numbers follow the history**: 1 Submitted, 2 Sent back, 3 Resubmitted, 4 Approved.

### Checks

| Check | Result |
| --- | --- |
| `build-log/t_twoway.py`: send back wording and snack bar, Workflow card per person and state, reviewer's locked view, requester's Update DCR (no AI layer, counter, blocked Resubmit, change, reply with proof, main comment with link), resubmit, requester locked, round 3 (came back, badges, re-check, resolved, counts), approve, four-round history, Accepted then Approved steps | 40 checks, all pass |
| `t_smoke.py`, `t_stage3.py`, `t_proof.py` updated for the new flow; `t_sectionb.py`, `t_stage12.py` unchanged | All pass |
| Contrast of banners, group headings, statuses, badges, threads, muted accepted rows | All ≥ 4.5:1 |
| Console errors | None |

### Change after trying it (9 Dec): proof inside the main comment box

| Part | What changed | Files |
| --- | --- | --- |
| One comment box | "Proof · Attach file · Add link" sat above the Comments panel's box, looking like a separate thing. Now the box holds everything: **+** on the left, the text, Send on the right | `index.html`, `app.js`, `styles.css` |
| + menu | **Attach file** (with the rule "PDF, PNG, JPG or DOCX, up to 10 MB") and **Add link** (with "A full link, starting with https://"). Arrow keys, Home/End; Esc closes only the menu and returns to + | `app.js`, `styles.css` |
| Chips inside the box | Files and links show as chips above the text, each with a remove ✕; the link field and errors also sit inside the box | `app.js` |
| Text is required | Send stays off until there's text, even with proof attached; hint "Add a comment that says what this proof shows." Focus goes to the text after adding proof | `app.js` |
| Several lines | The box grows to about 6 lines; Enter sends, Shift+Enter adds a line | `app.js`, `styles.css` |
| Not changed | The reason box (reviewer) and the Reply box (requester) keep their visible "Attach file · Add link": their proof is already inside the comment box, and the AI draft asks for a document, so it should be easy to find | |

**Your prompts (verbatim)**

| Type | Your words | What it changed |
| --- | --- | --- |
| SHOW + TELL | (Update DCR screenshot) "proof attach file add link is outside of the comment box. But uh, like what for are you providing the proof? It should always be linked to a comment, right? … There will be a plus sign within which attachments could be added or links could be added… adding a proof or link without a context is has no meaning" | Proof moved inside the box behind +; Send needs text (GitHub attaches in the comment box; Slack uses + next to the message field) |
| TELL | "Yes I agree to the five points and keeping the reason and Reply boxes as they are. Go on build it" | Built |

**Agent got it wrong**

| # | What was wrong | How it was caught | Correction |
| --- | --- | --- | --- |
| 1 | Put the main box's proof controls above the box, so proof looked unrelated to the comment | You | One box with +, chips inside, text required |

**Checks:** `t_twoway.py` now 54 checks (Send off without text, + menu and focus, rule in the menu, arrow keys, Esc closes only the menu, link field and chip inside the box, hint, focus to text, Shift+Enter, cleared after sending). All suites pass; contrast of the new parts 7.5:1 or more; no console errors.

### Changes after trying it (10 Dec): six fixes

| # | Part | What changed | Files |
| --- | --- | --- | --- |
| 1 | Link field in the comment box | Add and Cancel went out of the panel. The field now takes its own line; Add and Cancel sit under it, aligned right | `styles.css` |
| 2 | Role tag on every comment | Rejection comments only showed "Reviewer" once a DCR had gone back and forth (an accident). Now every comment shows Reviewer or Requester | `app.js` |
| 3–4 | Status doesn't look like a button | The status was purple (the action colour), long and wrapped. Now it's one word with an icon, in a status colour, like Approved / Rejected. Who acts next moved to a plain "Waiting on" line under Step | `app.js`, `styles.css` |
| 5 | A status for open DCRs | **In review** (blue, waiting for the reviewer), **Sent back** (amber, waiting for the requester), **Resubmitted** (blue, back with the reviewer). The first review now shows In review too | `app.js`, `styles.css` |
| 6 | No round numbers | Removed from the card, the Update DCR header, the snack bar, comment links ("Sent back · Company Type"), row tags ("Changed" / "Replied"), "Resolved · the value changed", and View DCR ("Steps" with an icon per step instead of 1–4) | `app.js`, `README.md` |

**Evidence used:** Reltio workflow tasks have an assignee, steps and comments, and can be reassigned; Reltio community posts ask for two-level approval and multi-team approval, so more than two people can be involved (hence role tags everywhere). Atlassian's lozenge is a status indicator, kept apart from actions; we kept icon + text because Approved and Rejected already use it. Rounds as a count stay useful as a metric (approved without being sent back) for section B.7, not on screen.

**Your prompts (verbatim)**

| Type | Your words | What it changed |
| --- | --- | --- |
| SHOW | "cancel is going out of the frame when I am selecting the link" | #1 |
| SHOW + TELL | "You are adding reviewer tag in the second one but not in one. Is there a reason?… will this review will be ever multi-user… How do competitors do it" | #2, with Reltio evidence |
| SHOW + TELL | "Fix the alignment of sent back. Also it looks like a button, whereas it should be a text I guess." / "for requestor sent back 2 fields to answer should not look like button. check how we should show this ideally." | #3–4 |
| TELL | "Like how we are showing approved and rejected, we should show something for ongoing DCRs. like in progress or something like that." | #5 |
| TELL | "I am not liking the use of rounds everywhere. can we get rid of it. What value is it adding? who cares what round is it?" | #6 |
| TELL | "Lock All six and build them" | Built |

**Agent got it wrong**

| # | What was wrong | How it was caught | Correction |
| --- | --- | --- | --- |
| 1 | Link field and buttons in one row, too wide for the panel | You | Stacked |
| 2 | Role tag shown only once a DCR had several steps | You | Always shown |
| 3 | Status in the action colour, long enough to wrap: read as a button | You | One word, status colour, "Waiting on" line |
| 4 | No status for open DCRs, though closed ones had one | You | In review / Sent back / Resubmitted |
| 5 | Round numbers everywhere, and the card counted wrong ("round 4" on the third step) | You | Removed; steps and dates instead |
| 6 | Removing a helper left one use behind ("Changed in round"), so Review DCR stopped opening after a resubmit | Test | Fixed before showing you |

**Checks:** `t_twoway.py` now 59 checks (status and Waiting on in every state, status colour isn't the action colour, role tag on every comment, no "round" anywhere in Review DCR). All suites pass; status contrast 11.8:1 (blue) and 5.4:1 (amber); no console errors.

### Still open

- The group name "Sent back to you" is a working name.
- README step 11 updated (9 Dec): Send back, and nothing is applied until approval.
- View as changes the Workflow card and the DCR; the Inbox still shows the reviewer's tasks.
- The two-way flow isn't kept after a reload (drafts are still saved for a first review).
- The Inbox agent prototype's rule D40 ("applies the rest") needs aligning with "nothing applied until approval".
- Clips not recorded yet.
