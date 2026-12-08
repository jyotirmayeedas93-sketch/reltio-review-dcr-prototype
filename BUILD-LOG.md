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
