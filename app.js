/*
 * Review DCR prototype — app logic (vanilla JS, no build step).
 * Flow follows the Figma "Final end to end workflow" page. The reviewer starts on
 * the entity profile ("Profile Page 01 — Reviewer Viewing"): Workflow panel →
 * REVIEW DCR opens the Review DCR dialog. The same task is also in the Inbox:
 *   Inbox (07) → review panel (08) → Review DCR dialog (09)
 *   → REJECT on a field → required comment (10/11) → Rejected + comment (12)
 *   → Approve / Reject → back to the Inbox with a snack bar.
 * All UI is rendered from one state object; tallies are always derived.
 */
(function () {
  "use strict";

  const { dcr, fields: SEED, tasks: TASKS, totalTasks, user, profile, merge: MERGE } = window.DEMO;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const icon = window.icon;

  // Workflow panel filters (profile page)
  const WF_DEFAULT = { q: "", type: "all", status: "all", priority: "all", assignee: "all", due: "all", created: "all" };

  // ---------- State ----------
  function freshState() {
    return {
      fields: SEED.map((f) => withSeed({ ...f, value: f.proposed, status: "pending", whyOpen: false })),
      comments: [],           // { id, fieldId|null, kind: "rejection"|"note"|"request", text, at }
      extra: [],              // values the REVIEWER adds with "+": { id, of: fieldId, value }
      touched: new Set(),     // row ids whose value was committed (show "incomplete" errors only after that)
      newAttrs: [],           // profile attributes the REVIEWER adds with "Add attribute", one row per value: { id, attr, current, value }
      selected: new Set(),    // indices into TASKS
      deleted: new Set(),     // I4: tasks removed with bulk Delete
      dcrInInbox: true,
      resolved: null,         // { kind: "approved"|"rejected", applied, rejected }
      pending: null,          // what the open comment dialog will do: { kind: "field", id } | { kind: "request", from }
      orgOpen: true,
      wfOpen: true,           // Workflow panel on the profile (open in Figma "Reviewer Viewing")
      wfExpanded: true,       // the DCR card's details (due date, priority, assignee)
      wfForm: { ...profile.workflow.open.form }, // due date (DD/MM/YYYY), priority, assignee — editable
      wfFilter: { ...WF_DEFAULT },  // applied Workflow filters
      wfDraft: { ...WF_DEFAULT },   // filters being edited in the open filter form
      wfFiltersOpen: false,
      panelTab: "info",       // Inbox review panel tab: "info" | "details"
      pdClosed: new Set(),    // collapsed sections in Additional details
      viewing: null,          // DCR id shown in "View DCR" (history), or null for Review DCR
      histOpen: new Set(),    // fields whose history is expanded in View DCR
      mode: "viewing",        // profile header mode: "viewing" | "suggesting" | "editing"
      saved: {},              // profile values saved in Editing mode: { [card|label]: values[] }
      moreOpen: new Set(),    // profile cards expanded with "Show more"
      sug: null,              // Suggesting draft: { rows: { [attrKey]: [{ rid, orig, value, del, added }] } }
      dueMsg: null,           // P9: { level: "error"|"warning", text } under the typed due date
      rejecting: null,        // field id whose inline rejection reason box is open (R14)
      drafts: {},             // unsent rejection reasons per field id (kept when another box opens)
      draftMeta: {},          // stage 3: per field id { ai, chip, generated } for an AI-drafted reason
      proof: {},              // proof waiting to be sent, by key (field id, "main", "r-<field id>"): [{ kind: "file"|"link", name, size?, url? }]
      // Two-way flow. phase: "review" (with the reviewer) | "sentback" (with the requester). Closed = state.resolved.
      phase: "review",
      log: { stages: [{ id: "s1", label: "Submitted", by: dcr.createdBy, role: "Requester", at: dcr.createdOn }], steps: {} },
      replying: null,         // field id whose reply box is open (requester)
      replyDrafts: {},
      accOpen: false,         // the "Accepted" group is collapsed by default
      merge: null,            // Clip 2: { checked: Set } once the profile was merged into another one
      submit: null,           // Clip 5: { kind: "approved"|"resubmitted", phase: "sending"|"failed" }
      simFail: 0,             // Clip 5 (Simulate): how many submit attempts fail before one goes through
      draft: { savedAt: null, sig: "", status: "idle" }, // Clip 4: the review saves itself as a draft
      draftBanner: null,      // Clip 4: { n, at } while a restored draft is shown in this open review
      loading: null,          // Clip 1: { total, loaded, signals: bool, failed, slow, failAt } while a big request loads
      seq: 0,
    };
  }
  let state = freshState();
  // Who the demo is shown as. Reviewer = alexander.kirsanov; requester = whoever created the DCR.
  let persona = "reviewer";
  const REVIEWER = user.reviewer, REQUESTER = dcr.createdBy;
  const me = () => persona === "requester" ? REQUESTER : REVIEWER;
  const myRole = () => persona === "requester" ? "Requester" : "Reviewer";
  const fmtDay = (at) => String(at).split(" ")[0];
  // Section B: the signal a field arrived with, so reverting an edit restores it exactly
  function withSeed(f) {
    f.reasons = f.reasons || [{ kind: f.confidence === "review" ? "against" : f.confidence === "high" ? "for" : "note", text: f.reasoning }];
    f.seed = { confidence: f.confidence, reasons: f.reasons, score: f.score ?? null };
    f.checking = false;
    return f;
  }
  // Compare options (B.2): "label" = Iteration 2, label + why (the pick); "score" = Iteration 1, percentage + colour
  let display = "label";

  // Requester's change types. "Updated" is the reviewer's own change (value differs from the proposal).
  const CHANGE_LABEL = { added: "Added", edited: "Edited", deleted: "Deleted" };
  const CONF = {
    review: { label: "Needs review" },
    high: { label: "High confidence" },
    nosignal: { label: "No signal" },
  };
  const PRIORITY = { High: "error", Medium: "progress", Low: "success" };
  const slug = (s) => s.toLowerCase().replace(/\s+/g, "-");
  const field = (id) => state.fields.find((f) => f.id === id);
  const extraOf = (fid) => state.extra.filter((x) => x.of === fid);
  // A row is either a requester field or a value the reviewer added under it
  const item = (id) => field(id)
    || (() => { const x = state.extra.find((e) => e.id === id); return x && { ...field(x.of), ...x, isExtra: true, ref: x }; })()
    || (() => { const r = state.newAttrs.find((e) => e.id === id); return r && { ...r, label: r.attr, isNew: true, ref: r }; })();
  // Profile attributes (Figma profile cards) that are not in this DCR and not added yet
  // A card's attributes, including those behind "Show more"; values reflect anything saved in Editing mode
  const cardAttrs = (c) => [...(c.attrs || []), ...(c.more || [])];
  const valsOf = (c, a) => (state.saved && state.saved[`${c.title}|${a[0]}`]) || a[2];
  const withVals = (c) => cardAttrs(c).map((a) => [a[0], a[1], valsOf(c, a), a[3], a[4]]);
  const profileAttrs = () => profile.columns.flat().flatMap(withVals).map(([label, , values]) => ({ label, values }));
  const availableAttrs = () => profileAttrs().filter((a) => !profile.inDcr[a.label] && !state.newAttrs.some((r) => r.attr === a.label));
  // A reviewer-added attribute row counts as a change when its value differs from the profile
  const newAttrChanged = (r) => (r.value || null) !== (r.current || null);
  // Values already in this DCR for the attribute (other rows), so a menu can grey them out
  const usedValues = (fid, exceptId) => [field(fid), ...extraOf(fid)].filter((r) => r.id !== exceptId).map((r) => r.value).filter((v) => v != null && v !== "");
  const now = () => {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    let h = d.getHours(); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12;
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(h)}:${p(d.getMinutes())} ${ap}`; // DD/MM/YYYY like the profile
  };
  function announce(msg) { const l = $("#live"); l.textContent = ""; setTimeout(() => (l.textContent = msg), 50); }

  // Fill static [data-icon] placeholders
  function hydrateIcons(root = document) {
    root.querySelectorAll("[data-icon]:not([data-hydrated])").forEach((el) => {
      let name = el.dataset.icon;
      if (name.startsWith("expand_less")) name = "expand_less";
      el.innerHTML = name === "expand_less"
        ? `<svg class="ico" width="${el.dataset.size || 20}" height="${el.dataset.size || 20}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 8L6 14L7.41 15.41L12 10.83L16.59 15.41L18 14L12 8Z"/></svg>`
        : icon(name, +(el.dataset.size || 20));
      el.dataset.hydrated = "";
    });
  }

  // ---------- Derived ----------
  function tally() {
    const t = { edited: 0, added: 0, deleted: 0, rejected: 0 };
    state.fields.forEach((f) => {
      if (f.done || f.accepted) return; // merged already, or accepted in an earlier round: not part of this decision
      if (f.status === "rejected") t.rejected++;
      else if (f.change === "added") t.added++;
      else if (f.change === "deleted") t.deleted++;
      else t.edited++;
    });
    return t;
  }
  function confCounts() {
    const c = { high: 0, review: 0, nosignal: 0 };
    state.fields.forEach((f) => { if (!f.accepted) c[f.confidence]++; });
    return c;
  }
  function summaryText() {
    if (display === "score") return "Confidence scores · demo numbers";
    const c = confCounts();
    return `${c.high} high confidence · ${c.review} needs review · ${c.nosignal} no signal`;
  }
  // ---------- Clip 2: profile merged while the request waited ----------
  // Every row is checked again against the merged profile: unaffected rows keep their decisions,
  // rows whose current value changed are flagged and must be decided again, rows the merged profile
  // already has are left out of the approval.
  function applyMerge() {
    state.merge = { checked: new Set() };
    state.fields.forEach((f) => {
      if (MERGE.done.includes(f.id)) { f.done = true; f.original = f.proposed; f.value = f.proposed; f.status = "pending"; return; }
      const now = MERGE.changed[f.id];
      if (now === undefined) return;
      f.prevDecision = f.status === "rejected" ? "You had rejected this." : f.value !== f.proposed ? `You had changed this to ${fmt(f.value)}.` : null;
      if (f.status === "rejected") state.comments = state.comments.filter((c) => c.fieldId !== f.id);
      f.wasOriginal = f.original; f.original = now; f.value = f.proposed; f.status = "pending"; f.mergeFlag = true;
    });
  }
  const toCheck = () => state.merge ? state.fields.filter((f) => f.mergeFlag && f.status !== "rejected" && f.value === f.proposed && !state.merge.checked.has(f.id)) : [];
  function mergeBannerHTML() {
    const n = toCheck().length;
    return `
      <section class="mbanner" aria-labelledby="mbanner-title" tabindex="-1" id="mbanner">
        ${icon("error_outline", 20)}
        <div class="mbanner__body">
          <h3 class="mbanner__title" id="mbanner-title">This profile was merged into another profile</h3>
          <p class="mbanner__text">${esc(dcr.entityName)} was merged into ${esc(MERGE.into.name)} (ID ${esc(MERGE.into.id)}) on ${esc(MERGE.on)} by ${esc(MERGE.by)}. Approved changes will be applied to the merged profile.</p>
          <p class="mbanner__actions">
            <a class="link-btn" href="#profile" target="_blank" rel="noopener">View merged profile<span class="sr-only"> (opens in a new tab)</span></a>
            ${n ? `<button type="button" class="link-btn" data-action="merge-next">Show ${n} to check</button>`
                : `<span class="mbanner__ok">${icon("check", 16)}All changes affected by the merge are checked.</span>`}
          </p>
        </div>
      </section>`;
  }
  function mergeFlagHTML(f) {
    if (!f.mergeFlag) return "";
    const what = `current value was ${esc(fmt(f.wasOriginal))}, now ${esc(fmt(f.original))}.`;
    if (!toCheck().includes(f))
      return `<p class="mflag mflag--done" id="mflag-${f.id}">${icon("check", 16)}<span>Changed by merge: ${what} ${f.status === "rejected" ? "Rejected after checking." : f.value !== f.proposed ? "Checked and changed." : "Checked and kept."}</span></p>`;
    return `
      <div class="mflag" id="mflag-${f.id}">
        ${icon("error_outline", 16)}
        <p class="mflag__text"><strong>Changed by merge:</strong> ${what} ${f.prevDecision ? esc(f.prevDecision) + " " : ""}Check this change again.</p>
        <button type="button" class="text-btn text-btn--primary" data-action="merge-keep" aria-describedby="mflag-${f.id}">Keep change<span class="sr-only"> to ${esc(f.label)}</span></button>
      </div>`;
  }
  function focusNextToCheck(msg) {
    const next = toCheck()[0];
    const el = next ? review.querySelector(`.erow[data-id="${next.id}"] [data-action="merge-keep"]`) : $("#mbanner");
    if (el) { scrollWithin($("#review-main"), el.closest(".erow") || el); el.focus({ preventScroll: true }); }
    if (msg) announce(msg);
  }
  // ---------- Clip 1: loading a large request ----------
  // A request with 240 changes arrives in batches of 50. Nothing shows for the first 300 ms (no flash on
  // fast loads), then a skeleton. Loaded rows can be acted on straight away; Approve waits until every
  // row and its confidence signal is in. A part that fails to load keeps what loaded and retries only the rest.
  function bigRequest() {
    const CITY = ["Groton", "New London", "Mystic", "Ledyard", "Stonington"];
    const MGR = ["Dana Whitfield", "Luis Ortega", "Priya Nair", "Tom Becker", "Aisha Khan", "Mei Lin", "Owen Price", "Sara Holm"];
    const REVIEW = [5, 38, 77, 121, 160, 199, 233], NOSIG = [64, 182];
    const attrs = [
      ["address", "Address Line 1", (k) => `${10 + k} Main Street`, (k) => `${10 + k}A Main Street`, "Matches a standardised postal address."],
      ["city", "City", (k) => CITY[k % 5], (k) => CITY[(k + 1) % 5], "Consistent with the postal code on this record."],
      ["postal", "Postal Code", (k) => `063${40 + (k % 10)}`, (k) => `063${41 + (k % 9)}`, "Valid postal code for the city."],
      ["phone", "Phone", (k) => `+1 860 555 ${String(1000 + k * 7).slice(-4)}`, (k) => `+1 860 555 ${String(2000 + k * 7).slice(-4)}`, "Valid US number for this area."],
      ["hours", "Opening Hours", () => "Mon–Fri 9:00–17:00", () => "Mon–Sat 9:00–17:00", "Matches the hours on the location's website."],
      ["manager", "Manager", (k) => MGR[k % 8], (k) => MGR[(k + 3) % 8], "Name matches the staff directory."],
    ];
    const rows = [];
    for (let k = 1; k <= 40; k++) attrs.forEach(([key, name, oldV, newV, why]) => {
      const i = rows.length;
      const change = i % 23 === 7 ? "deleted" : i % 9 === 4 ? "added" : "edited";
      const confidence = REVIEW.includes(i) ? "review" : NOSIG.includes(i) ? "nosignal" : "high";
      rows.push({ id: `L${k}-${key}`, label: `Location ${String(k).padStart(2, "0")} · ${name}`, change,
        original: change === "added" ? null : oldV(k), proposed: change === "deleted" ? null : newV(k), confidence,
        reasons: confidence === "review" ? [{ kind: "against", text: "Doesn't match the other values for this location" }]
          : confidence === "nosignal" ? [{ kind: "note", text: "No external source to check this value" }] : [{ kind: "for", text: why.replace(/\.$/, "") }],
        score: confidence === "review" ? 40 + (i % 20) : confidence === "nosignal" ? null : 80 + (i % 18),
        value: change === "deleted" ? null : newV(k), status: "pending", whyOpen: false });
      withSeed(rows[rows.length - 1]);
    });
    return rows;
  }
  const loadingNow = () => !!state.loading && (state.loading.loaded < state.loading.total || !state.loading.signals);
  const shownFields = () => state.loading ? state.fields.slice(0, state.loading.loaded) : state.fields;
  const skelRow = () => `
      <li class="erow erow--skel" aria-hidden="true">
        <span class="skel skel--chip"></span>
        <div class="erow__content"><span class="skel skel--label"></span><span class="skel skel--old"></span><span class="skel skel--field"></span><span class="skel skel--tag"></span></div>
      </li>`;
  function loadTailHTML() {
    const L = state.loading;
    if (!L || L.loaded >= L.total) return "";
    if (L.failed) return `
      <li class="load-fail" id="load-fail">
        ${icon("error_outline", 18)}<span>${L.total - L.loaded} changes couldn't load. The ones above are ready to review.</span>
        <button type="button" class="text-btn text-btn--primary" data-action="load-retry">Retry</button>
      </li>`;
    return L.visible ? skelRow().repeat(L.loaded ? 3 : 6) : "";
  }
  function progressHTML() {
    const L = state.loading;
    if (!L || !L.visible || (L.loaded >= L.total && L.signals)) return "";
    const text = L.failed ? `${L.loaded} of ${L.total} loaded` : !L.loaded ? `Loading ${L.total} changes…` : L.loaded < L.total ? `${L.loaded} of ${L.total} loaded` : `All ${L.total} changes loaded · checking signals…`;
    if (L.failed) return `
      <p class="load-progress load-progress--failed" id="load-progress">${icon("error_outline", 16)}
        <span>${L.loaded} of ${L.total} loaded. <strong>${L.total - L.loaded} changes couldn't load.</strong> You can review the loaded ones meanwhile.</span>
        <button type="button" class="link-btn" data-action="load-retry">Retry</button></p>`;
    return `<p class="load-progress" id="load-progress"><span class="spinner" aria-hidden="true"></span><span>${text}${L.slow ? ". Large requests can take up to 30 seconds." : ""}</span></p>`;
  }
  // Update the parts that change per batch without re-rendering rows the reviewer may be working in
  function paintLoading() {
    if (!review.open || state.viewing) return;
    const list = review.querySelector(".edit-rows");
    if (!list) return;
    list.querySelectorAll(".erow--skel, .load-fail").forEach((n) => n.remove());
    const ids = new Set(state.fields.map((f) => f.id));
    const have = [...list.querySelectorAll(".erow[data-id]")].filter((r) => ids.has(r.dataset.id)).length;
    const next = shownFields().slice(have);
    list.insertAdjacentHTML("beforeend", next.map(erowHTML).join("") + loadTailHTML());
    list.setAttribute("aria-busy", String(loadingNow()));
    const prog = $("#load-progress"), ph = progressHTML();
    if (prog) prog.outerHTML = ph || ""; else if (ph) review.querySelector(".sc__title").insertAdjacentHTML("afterend", ph);
    $("#req-summary").innerHTML = tallyHTML();
    review.querySelector(".ai-summary").innerHTML = aiSummaryInner();
    const keepFocus = review.querySelector(".review__actions")?.contains(document.activeElement) ? document.activeElement.dataset.action : null;
    $("#review-actions").innerHTML = actionsHTML("dialog");
    if (keepFocus) review.querySelector(`.review__actions [data-action="${keepFocus}"]`)?.focus();
  }
  let loadTimers = [];
  function startLoading({ failAt = 0 } = {}) {
    loadTimers.forEach(clearTimeout); loadTimers = [];
    state.fields = bigRequest();
    state.loading = { total: state.fields.length, loaded: 0, signals: false, failed: false, slow: false, visible: false, failAt };
    const L = state.loading;
    const later = (ms, fn) => loadTimers.push(setTimeout(() => { if (state.loading === L) fn(); }, ms));
    later(300, () => { L.visible = true; paintLoading(); });
    later(8000, () => { if (loadingNow() && !L.failed && !L.retried) { L.slow = true; paintLoading(); } });
    const batch = (n) => later(900, () => {
      const upTo = Math.min(L.total, 50 * n);
      if (L.failAt && upTo > L.failAt) { L.loaded = L.failAt; L.failed = true; paintLoading(); announce(`${L.loaded} of ${L.total} changes loaded. ${L.total - L.loaded} couldn't load. Retry is at the top of the list.`); return; }
      L.loaded = upTo; paintLoading();
      if (upTo < L.total) batch(n + 1);
      else later(1000, () => finishSignals());
    });
    batch(1);
  }
  function finishSignals() {
    const L = state.loading; L.signals = true; L.slow = false; paintLoading();
    const c = confCounts();
    announce(`${L.total} changes loaded. ${c.review} need review, ${c.nosignal} with no signal.`);
  }
  function retryLoad() {
    const L = state.loading; L.failed = false; L.failAt = 0; L.slow = false; L.retried = true; paintLoading();
    loadTimers.push(setTimeout(() => { if (state.loading !== L) return; L.loaded = L.total; paintLoading(); loadTimers.push(setTimeout(() => state.loading === L && finishSignals(), 1000)); }, 1200));
  }
  function tallyHTML() {
    const t = tally(), d = dcr, busy = loadingNow();
    const n = (k) => busy ? `<span class="tally__n skel skel--n" aria-hidden="true"></span><span class="sr-only">loading</span>` : `<span class="tally__n">${t[k]}</span>`;
    return `
        <p class="req-summary__id"><strong>DCR ID: ${esc(d.dcrId)}</strong><span>Created by ${esc(d.createdBy)}  ·  ${esc(d.createdOn)}  ·  Step: ${esc(d.step)}</span></p>
        <p class="tally tally--edited">${n("edited")}<span class="tally__l">Edited</span></p>
        <p class="tally tally--added">${n("added")}<span class="tally__l">Added</span></p>
        <p class="tally tally--deleted">${n("deleted")}<span class="tally__l">Deleted</span></p>
        <p class="tally tally--rejected">${n("rejected")}<span class="tally__l">Rejected</span></p>`;
  }
  // Stage 2, Suggest: "Next flagged field" steps through Needs review and No signal fields in list order.
  // The list never reorders (D2); the AI only points to where to look.
  const flaggedFields = () => state.fields.filter((f) => !f.done && !f.accepted && f.status !== "rejected" && !f.checking && (f.confidence === "review" || f.confidence === "nosignal"));
  function nextFlagLabel() {
    const list = flaggedFields(), i = list.findIndex((f) => f.id === state.flagAt);
    return `Next flagged field<span class="ai-summary__pos"> · ${i < 0 ? `${list.length} flagged` : `${i + 1} of ${list.length}`}</span>`;
  }
  const nextFlagBtn = () => !loadingNow() && display === "label" && !state.resolved && flaggedFields().length
    ? `<button type="button" class="ai-summary__next" data-action="next-flag">${nextFlagLabel()}</button>` : "";
  const aiSummaryInner = () => `${icon("ai", 18)}<span>${loadingNow() ? "Checking signals…" : summaryText()}</span>${nextFlagBtn()}<span class="ai-summary__right">Confidence updates as you edit</span>`;
  function goToFlag(f) {
    const row = review.querySelector(`.erow[data-id="${f.id}"]`); if (!row) return;
    state.flagAt = f.id;
    const b = review.querySelector('[data-action="next-flag"]'); if (b) b.innerHTML = nextFlagLabel();
    scrollWithin($("#review-main"), row);
    const chip = row.querySelector(".conf"); if (chip) { chip.classList.remove("is-pulse"); void chip.offsetWidth; chip.classList.add("is-pulse"); }
    (row.querySelector('.erow__input:not([readonly]), .dd__trigger, [data-action="reject-field"]') || row).focus({ preventScroll: true });
    const list = flaggedFields(), i = list.indexOf(f);
    announce(`${f.label}, flagged ${i + 1} of ${list.length}: ${CONF[f.confidence].label}. ${f.reasons.map((r) => r.text).join(". ")}.`);
  }
  function showActionsNote(btn, msg) {
    const box = btn.closest(".review__actions, .panel__actions") || btn.parentElement;
    box.querySelector(".actions-note")?.remove();
    const note = document.createElement("p");
    note.className = "actions-note"; note.textContent = msg; note.setAttribute("aria-hidden", "true");
    box.prepend(note);
    clearTimeout(noteTimer); noteTimer = setTimeout(() => note.remove(), 5000);
    announce(msg);
  }

  // ---------- Clip 4: draft restored ----------
  // Every decision, edit and reason saves itself (no Save button). The draft is kept with the task
  // (here: the browser's localStorage, so it also survives a reload) until the request is decided,
  // discarded or the demo is reset. Reopening a review with a draft says so and marks the changed rows.
  const DRAFT_KEY = "rdcr-draft-v1";
  const store = {
    get() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); } catch (e) { return null; } },
    set(v) { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(v)); return true; } catch (e) { return false; } },
    clear() { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* private mode */ } },
  };
  // What the reviewer has decided so far, one entry per row they changed
  function draftChanges() {
    return [
      ...state.fields.filter((f) => f.status === "rejected" || f.value !== f.proposed).map((f) => ({ id: f.id, label: f.label })),
      ...state.extra.filter((x) => x.value).map((x) => ({ id: x.id, label: field(x.of).label })),
      ...state.newAttrs.filter(newAttrChanged).map((r) => ({ id: r.id, label: r.attr })),
    ];
  }
  const draftData = () => ({ fields: state.fields.map((f) => ({ id: f.id, value: f.value, status: f.status })), comments: state.comments,
    extra: state.extra, newAttrs: state.newAttrs, drafts: state.drafts, draftMeta: state.draftMeta, seq: state.seq });
  const draftWhen = (d) => {
    const t = new Date(d), today = new Date(); const y = new Date(today); y.setDate(today.getDate() - 1);
    const time = t.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    if (t.toDateString() === today.toDateString()) return `today, ${time}`;
    if (t.toDateString() === y.toDateString()) return `yesterday, ${time}`;
    return `${t.getDate()} ${MONTHS[t.getMonth()].slice(0, 3)}, ${time}`;
  };
  let saveTimer = null;
  function paintDraftStatus() {
    const el = $("#draft-status");
    const show = review.open && !state.viewing && !state.resolved && state.draft.status !== "idle";
    el.hidden = !show;
    if (!show) return;
    el.className = `draft-status draft-status--${state.draft.status}`;
    el.innerHTML = state.draft.status === "saving" ? `<span class="spinner" aria-hidden="true"></span>Saving…`
      : state.draft.status === "failed" ? `${icon("error_outline", 16)}Not saved`
      : `${icon("check", 16)}Draft saved`;
    el.title = state.draft.savedAt ? `Saved ${draftWhen(state.draft.savedAt)}` : "";
  }
  function trackDraft() {
    if (state.resolved || state.viewing || persona !== "reviewer" || state.log.stages.length > 1) return;
    const sig = JSON.stringify(draftData());
    if (sig === state.draft.sig) return;
    state.draft.sig = sig;
    clearTimeout(saveTimer);
    if (!draftChanges().length && !state.comments.length) {
      store.clear(); state.draft.savedAt = null; state.draft.status = "idle";
      paintDraftStatus(); renderInbox(); renderWorkflow(); return;
    }
    state.draft.status = "saving"; paintDraftStatus();
    saveTimer = setTimeout(saveDraft, 700);
  }
  function saveDraft() {
    saveTimer = null;
    const at = Date.now();
    if (store.set({ ...draftData(), savedAt: at })) { state.draft.savedAt = at; state.draft.status = "saved"; }
    else state.draft.status = "failed";
    paintDraftStatus(); renderInbox(); renderWorkflow();
  }
  // Leaving (closing the review or the page) never waits for the timer
  const flushDraft = () => { if (saveTimer) { clearTimeout(saveTimer); saveDraft(); } };
  addEventListener("pagehide", flushDraft);
  function loadDraft(d) {
    d.fields.forEach((s) => { const f = field(s.id); if (f) { f.value = s.value; f.status = s.status; recheck(f, { immediate: true }); } });
    Object.assign(state, { comments: d.comments || [], extra: d.extra || [], newAttrs: d.newAttrs || [], drafts: d.drafts || {}, draftMeta: d.draftMeta || {}, seq: d.seq || 0 });
    state.draft = { savedAt: d.savedAt, sig: JSON.stringify(draftData()), status: "saved" };
  }
  function draftBannerHTML() {
    const b = state.draftBanner;
    if (!b) return "";
    return `
      <section class="dbanner" aria-labelledby="dbanner-title" id="dbanner" tabindex="-1">
        ${icon("refresh_date", 20)}
        <div class="dbanner__body">
          <h3 class="dbanner__title" id="dbanner-title">Draft restored · ${b.n} ${b.n === 1 ? "decision" : "decisions"}</h3>
          <p class="dbanner__text">Saved ${esc(draftWhen(b.at))}. Pick up where you left off; rows in your draft are marked.</p>
        </div>
        <span class="dbanner__actions">
          <button type="button" class="link-btn" data-action="draft-show">Show changes</button>
          <button type="button" class="link-btn" data-action="draft-discard">Discard draft</button>
        </span>
      </section>`;
  }
  const inDraft = (id) => !!state.draftBanner && draftChanges().some((c) => c.id === id);
  function discardDraft() {
    const n = draftChanges().length;
    confirmDialog({ title: `Discard ${n} ${n === 1 ? "decision" : "decisions"}?`,
      text: "Your rejections, reasons and edits in this draft will be removed. This can't be undone.", ok: "Discard", cancel: "Keep draft" })
      .then((ok) => {
        if (!ok) return;
        const fresh = freshState();
        Object.assign(state, { fields: fresh.fields, comments: [], extra: [], newAttrs: [], drafts: {}, rejecting: null, touched: new Set(), draftBanner: null });
        store.clear(); state.draft = { savedAt: null, sig: "", status: "idle" };
        renderReview(); renderInbox(); renderWorkflow();
        $("#close-review").focus();
        announce("Draft discarded. The request is back to how the requester sent it.");
      });
  }

  // ---------- Clip 5: submit fails, then retry ----------
  // A decision is sent once; while it's on its way every action waits. A dropped connection gets one
  // silent retry. If that fails too, the dialog stays open with everything the reviewer did, and
  // Retry sends the same decision again (same request ID on a real server, so it can't apply twice).
  const sending = () => !!state.submit && state.submit.phase === "sending";
  const VERB = { approved: ["Approve", "Approving…", "approve this request"], resubmitted: ["Send back", "Sending back…", "send this request back"] };
  let offline = !navigator.onLine;
  function submitDecision(kind) {
    if (sending()) return;
    if (offline) { announce(`You're offline. Your decisions are kept. ${VERB[kind][0]} when you're back online.`); return; }
    if (!state.simFail && !state.submit) { resolve(kind); return; } // the demo's normal path stays instant; a retry shows its progress
    state.submit = { kind, phase: "sending" };
    renderReview();
    review.querySelector(".review__actions .is-busy")?.focus();
    announce(VERB[kind][1]);
    const attempt = (n) => setTimeout(() => {
      if (!state.submit) return;               // demo reset meanwhile
      if (state.simFail > 0) {
        state.simFail--;
        if (n === 1) return attempt(2);        // one quiet retry after a short wait
        state.submit.phase = "failed";
        renderReview();
        $("#retry-submit")?.focus();
        return;
      }
      state.submit = null;
      resolve(kind);
    }, n === 1 ? 1100 : 1600);
    attempt(1);
  }
  function submitBannerHTML() {
    if (offline) return `
      <section class="sbanner sbanner--offline" role="status" aria-labelledby="sbanner-title">
        ${icon("error_outline", 20)}
        <div class="sbanner__body">
          <h3 class="sbanner__title" id="sbanner-title">You're offline</h3>
          <p class="sbanner__text">Your decisions are kept. You can keep reviewing, and approve once you're back online.</p>
        </div>
      </section>`;
    if (!state.submit || state.submit.phase !== "failed") return "";
    const [, , what] = VERB[state.submit.kind];
    return `
      <section class="sbanner" role="alert" aria-labelledby="sbanner-title">
        ${icon("error_outline", 20)}
        <div class="sbanner__body">
          <h3 class="sbanner__title" id="sbanner-title">Couldn't ${what}</h3>
          <p class="sbanner__text">The connection dropped before it went through, so nothing was applied. Your decisions and comments are kept.</p>
        </div>
        <button type="button" class="btn btn--primary sbanner__retry" id="retry-submit" data-action="retry-submit">Try again</button>
      </section>`;
  }
  addEventListener("offline", () => { offline = true; if (review.open) renderReview(); });
  addEventListener("online", () => { offline = false; if (review.open) { renderReview(); announce("You're back online."); } });

  // Approve / Resubmit while merge rows are unchecked: say why next to the button, then take the
  // reviewer to the first row to check and pulse every row that still needs a look.
  let noteTimer = null;
  function blockedByMerge(btn, msg) {
    const box = btn.closest(".review__actions, .panel__actions") || btn.parentElement;
    box.querySelector(".actions-note")?.remove();
    const note = document.createElement("p");
    note.className = "actions-note"; note.textContent = msg; note.setAttribute("aria-hidden", "true"); // announced via #live
    box.prepend(note);
    clearTimeout(noteTimer); noteTimer = setTimeout(() => note.remove(), 5000);
    if (!btn.closest("#review-dialog")) return announce(msg);
    toCheck().forEach((f) => { const el = review.querySelector(`#mflag-${f.id}`); if (el) { el.classList.remove("is-pulse"); void el.offsetWidth; el.classList.add("is-pulse"); } });
    const first = review.querySelector(`.erow[data-id="${toCheck()[0].id}"]`);
    first.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    const keep = first.querySelector('[data-action="merge-keep"]');
    keep.classList.add("is-target"); keep.addEventListener("blur", () => keep.classList.remove("is-target"), { once: true });
    keep.focus({ preventScroll: true });
    announce(msg);
  }
  const visibleTasks = () => TASKS.map((t, i) => ({ t, i })).filter(({ i }) => (i !== 0 || state.dcrInInbox) && !state.deleted.has(i));

  // ---------- Inbox ----------
  function renderInbox() {
    const rows = visibleTasks().map(({ t, i }) => {
      const [type, ent, more, pri, by, on, status, due] = t;
      const isDcr = i === 0;
      const checked = state.selected.has(i);
      const typeCell = isDcr
        ? `<button type="button" class="row-open" id="open-dcr" aria-haspopup="true">${esc(type)}</button>`
        : `<span class="cell-type__text">${esc(type)}</span>`;
      return `
        <tr data-i="${i}" class="${checked ? "is-checked" : ""}${isDcr && !$("#review-panel").hidden ? " is-open" : ""}">
          <td class="col-type"><div class="cell-type">
            <label class="cb"><input type="checkbox" data-row="${i}" ${checked ? "checked" : ""} aria-label="Select ${esc(type)} for ${esc(ent)}"><span class="cb__box" aria-hidden="true"></span></label>
            ${typeCell}</div></td>
          <td class="col-ent"><span class="pill pill--default">${esc(ent)}</span>${more ? `<span class="pill-more">+${more}</span>` : ""}</td>
          <td class="col-pri"><span class="pill pill--${PRIORITY[pri]}">${esc(pri)}</span></td>
          <td class="col-by">${esc(by)}</td>
          <td class="col-on">${esc(on)}</td>
          <td class="col-st"><span class="status status--${slug(status)}"><span class="status__dot" aria-hidden="true"></span>${esc(status)}</span>${isDcr && state.draft.savedAt ? `<span class="draft-tag">Draft</span>` : ""}</td>
          <td class="col-due">${esc(due)}</td>
        </tr>`;
    });
    $("#task-rows").innerHTML = rows.join("");
    const shown = visibleTasks().length;
    $("#inbox-count").textContent = shown;
    $("#page-range").textContent = `1–${shown} of ${totalTasks - (state.dcrInInbox ? 0 : 1) - state.deleted.size}`;
    renderSelection();
  }
  function renderSelection() {
    const n = state.selected.size;
    $("#selected-count").textContent = `${n} ${n === 1 ? "task" : "tasks"} selected`;
    const all = $("#select-all");
    const total = visibleTasks().length;
    all.checked = n > 0 && n === total;
    all.indeterminate = n > 0 && n < total;
    const bulk = $("#bulk-actions");
    if (!n && bulk.contains(document.activeElement)) all.focus(); // don't strand focus on a hidden button
    bulk.hidden = n === 0;
  }
  // Bulk actions: tooltips on hover and focus (Esc hides them, WCAG 1.4.13). The actions aren't built yet.
  $("#bulk-actions").addEventListener("click", (e) => {
    const b = e.target.closest("[data-bulk]");
    if (!b) return;
    if (b.dataset.bulk === "Delete") { bulkDelete(); return; }
    announce(`${b.dataset.bulk} for ${state.selected.size} selected ${state.selected.size === 1 ? "task" : "tasks"} isn't part of this prototype yet.`);
  });
  /* I4 (interaction spec): Delete can't be undone, so it always confirms (Cancel has focus), then a snack bar
     reports the result. A data change request can't be deleted, only rejected, so it is left out and kept
     selected, and the confirm says so ("Delete applies to 2 of 3 selected tasks"). */
  function bulkDelete() {
    const sel = [...state.selected], eligible = sel.filter((i) => i !== 0), n = sel.length, k = eligible.length;
    const tasks = (x) => `${x} ${x === 1 ? "task" : "tasks"}`;
    const kept = n - k ? ` Delete applies to ${k} of ${n} selected tasks: data change requests can only be rejected.` : "";
    if (!k) { bulkToast("Nothing deleted", "Data change requests can't be deleted. Reject them instead.", "rejected"); return; }
    confirmDialog({ title: `Delete ${tasks(k)}?`, text: `This can't be undone.${kept}`, ok: "Delete", cancel: "Cancel" }).then((ok) => {
      if (!ok) return;
      eligible.forEach((i) => { state.deleted.add(i); state.selected.delete(i); });
      renderInbox();
      $("#task-table").focus();
      bulkToast(`${tasks(k)} deleted`, n - k ? `${n - k} data change request is still selected.` : "Deleted tasks can't be restored.", "deleted");
    });
  }
  function bulkToast(title, text, kind) {
    $("#toast-title").textContent = title;
    $("#toast-text").textContent = text;
    $("#toast-view").hidden = true;
    toast.className = `toast toast--${kind}`;
    toast.hidden = false;
    announce(`${title}. ${text}`);
  }
  $("#bulk-actions").addEventListener("keydown", (e) => {
    const w = e.target.closest(".tip-wrap");
    if (e.key === "Escape" && w && !w.classList.contains("tip-off")) { e.stopPropagation(); w.classList.add("tip-off"); }
  });
  ["mouseleave", "focusout"].forEach((ev) => $("#bulk-actions").addEventListener(ev, (e) => {
    const w = e.target.closest && e.target.closest(".tip-wrap"); if (w) w.classList.remove("tip-off");
  }, true));


  // ---------- Validation (Review DCR text inputs) ----------
  // chars: what may be typed at all (checked live). full: the complete value (checked once committed).
  const RULES = {
    phone:  { chars: /^[\d\s()+.-]*$/, full: (v) => /^\+?[\d\s().-]+$/.test(v) && (v.match(/\d/g) || []).length >= 7 && (v.match(/\d/g) || []).length <= 15,
              msg: "Enter a phone number using digits, spaces and an optional +, e.g. +1 860 555 0148." },
    url:    { chars: /^\S*$/, full: (v) => /^(https?:\/\/)?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(\/\S*)?$/i.test(v),
              msg: "Enter a web address, e.g. groton-mystic-falcons.com." },
    integer:{ chars: /^[\d,]*$/, full: (v) => /^\d{1,3}(,?\d{3})*$/.test(v), msg: "Enter a whole number, e.g. 310." },
    place:  { chars: /^[\p{L}\s.'-]*$/u, full: (v) => /^\p{L}[\p{L}\s.'-]*$/u.test(v), msg: "Use letters only, e.g. Groton." },
    taxid:  { chars: /^[\d-]*$/, full: (v) => /^\d[\d-]*\d$/.test(v), msg: "Use digits and hyphens only, e.g. 06-1234567." },
    digits: { chars: /^\d*$/, full: (v) => /^\d+$/.test(v), msg: "Use digits only, e.g. 2069885596." },
    email:  { chars: /^\S*$/, full: (v) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v), msg: "Enter an email address, e.g. info@grotonmysticfalcons.com." },
    year:   { chars: /^\d*$/, full: (v) => /^\d{4}$/.test(v) && +v >= 1800 && +v <= new Date().getFullYear(), msg: "Enter a 4-digit year, e.g. 2004." },
  };
  const KIND = { phone: "phone", website: "url", employees: "integer", city: "place", taxId: "taxid", "Data Provider Organization ID": "digits", Email: "email", Fax: "phone", "Founded Year": "year" };
  // Returns { level: "error" | "warning", text, live } or null. live = may show while typing.
  function check(row, raw) {
    const v = (raw ?? "").trim();
    const kind = KIND[row.isNew ? row.attr : row.isExtra ? row.of : row.id];
    const rule = kind && RULES[kind];
    if (rule && v && !rule.chars.test(v)) return { level: "error", text: rule.msg, live: true };
    if (row.isNew) {
      if (!v) return row.current == null ? null : { level: "error", text: "Enter a value, or delete this row." };
      if (rule && !rule.full(v)) return { level: "error", text: rule.msg };
      if (v === (row.current || "")) return { level: "warning", text: "Same as the current profile value, so this won't be sent as a change. Edit it, or delete the row.", live: true };
      return null;
    }
    if (row.isExtra) return v && rule && !rule.full(v) ? { level: "error", text: rule.msg } : null;
    if (!v || v === "—") return row.change === "deleted" ? null : { level: "error", text: `Enter a ${row.label.toLowerCase()}, or reject this change instead.` };
    return rule && !rule.full(v) ? { level: "error", text: rule.msg } : null;
  }
  const rowValue = (it) => (it.isExtra || it.isNew ? it.ref.value : it.value) ?? "";
  // What to show under a row right now (incomplete-value errors wait until the value is committed)
  function shownMsg(it, raw = rowValue(it)) {
    if (it.options || state.resolved || it.status === "rejected" || (!it.isExtra && !it.isNew && it.change === "deleted")) return null;
    const r = check(it, raw);
    return r && (r.live || r.level === "warning" || state.touched.has(it.id)) ? r : null;
  }
  function msgHTML(id, r) {
    return `<p class="erow__msg erow__msg--${r ? r.level : "none"}" id="msg-${id}" ${r ? "" : "hidden"}>${r ? `${icon("error_outline", 16)}<span><span class="sr-only">${r.level === "error" ? "Error: " : "Note: "}</span>${esc(r.text)}</span>` : ""}</p>`;
  }
  const invalidAttrs = (r) => r && r.level === "error" ? `aria-invalid="true"` : "";
  // All rows that would block Approve / Resubmit
  function blockingRows() {
    const rows = [...state.newAttrs.map((r) => item(r.id)), ...state.fields.flatMap((f) => [f, ...extraOf(f.id).map((x) => item(x.id))])];
    return rows.filter((it) => !it.options && !state.resolved && it.status !== "rejected" && !(!it.isExtra && !it.isNew && it.change === "deleted"))
      .filter((it) => { const r = check(it, rowValue(it)); return r && r.level === "error"; });
  }

  // ---------- Shared bits ----------
  const band = (n) => n == null ? "none" : n >= 80 ? "hi" : n >= 50 ? "mid" : "low";
  function confChip(f, withInfo) {
    if (f.checking) return `<span class="conf conf--checking"><span class="spinner" aria-hidden="true"></span>Checking…</span>`;
    // Iteration 1: a score-style signal, the way match scores are shown elsewhere. Number + colour, no reasons.
    if (display === "score") return `<span class="conf conf--score conf--score-${band(f.score)}">${icon("ai", 12)}<span class="sr-only">Confidence score: </span>${f.score == null ? `—<span class="sr-only">no score</span>` : `${f.score}%`}</span>`;
    const info = f.confidence === "high" && withInfo
      ? `<button type="button" class="conf__info" data-action="why" aria-expanded="${f.whyOpen}" aria-controls="${withInfo}-why-${f.id}" aria-label="Why ${CONF.high.label.toLowerCase()} for ${esc(f.label)}">${icon("error_outline", 18)}</button>`
      : "";
    return `<span class="conf conf--${f.confidence}">${icon("ai", 12)}${CONF[f.confidence].label}${info}</span>`;
  }
  // Iteration 2: 2–3 short reasons, each naming its evidence and marked for or against the change.
  // Needs review and No signal show them open; High confidence keeps them behind the ⓘ.
  const REASON = { for: ["done", "Supports"], against: ["error_outline", "Against"], note: ["help_outline", "Note"] };
  function whyHTML(f, prefix) {
    if (display === "score" || f.checking) return "";
    const open = f.confidence !== "high" || f.whyOpen;
    return `<div class="why why--${f.confidence}" id="${prefix}-why-${f.id}" ${open ? "" : "hidden"}><span class="why__bar" aria-hidden="true"></span>
      <ul class="why__list" aria-label="Why ${esc(CONF[f.confidence].label.toLowerCase())}">${f.reasons.map((r) => `<li class="why__r why__r--${r.kind}">${icon(REASON[r.kind][0], 14)}<span><span class="sr-only">${REASON[r.kind][1]}: </span>${esc(r.text)}</span></li>`).join("")}</ul></div>`;
  }
  // ---------- Section B: the signal is checked again when the reviewer edits a value ----------
  // Scripted for the demo. Back to the requester's value = the original signal. Company Type is checked
  // against the registry: a match is High, a mismatch is evidence against, so Needs review. A value that
  // fails validation needs review. Any other new value has no evidence either way, so it's No signal.
  function signalFor(f) {
    if (f.value === f.proposed) return f.seed;
    if (f.registry) return f.value === f.registry
      ? { confidence: "high", score: 95, reasons: [{ kind: "for", text: "Matches the registry record" }, { kind: "for", text: "Passes validation" }] }
      : { confidence: "review", score: 48, reasons: [{ kind: "against", text: `Registry lists ${f.registry}` }, { kind: "against", text: `No source confirms ${f.value}` }] };
    const bad = check(f, f.value);
    if (bad && bad.level === "error") return { confidence: "review", score: 30, reasons: [{ kind: "against", text: "Doesn't pass validation" }] };
    return { confidence: "nosignal", score: null, reasons: [{ kind: "note", text: "Changed by you during review" }, { kind: "note", text: "No source to check the new value" }] };
  }
  const setSignal = (f, sig) => Object.assign(f, { confidence: sig.confidence, reasons: sig.reasons, score: sig.score });
  const checkTimers = {};
  const checkingAny = () => state.fields.find((f) => f.checking);
  // Runs when an edit is committed (focus leaves the box or a value is picked), never on each keystroke
  function recheck(f, { immediate = false } = {}) {
    clearTimeout(checkTimers[f.id]);
    if (immediate) { f.checking = false; setSignal(f, signalFor(f)); return; }
    f.checking = true;
    checkTimers[f.id] = setTimeout(() => {
      if (!f.checking) return;
      f.checking = false;
      setSignal(f, signalFor(f));
      f.whyOpen = true; // show why it changed, even when it's now High confidence
      if (review.open && !state.viewing) renderReviewKeepFocus(f.id);
      if (!panel.hidden) renderPanel();
      announce(`${f.label} checked again: ${CONF[f.confidence].label}. ${f.reasons.map((r) => r.text).join(". ")}.`);
    }, 900);
  }
  // "Edited"/"Added"/"Deleted" = what the requester did. "Updated" = the reviewer changed the value here.
  // The requester's latest value: their first proposal, or what they resubmitted in a later round
  const baseOf = (f) => f.cameBack ? f.resubValue : f.proposed;
  function tagHTML(f) {
    if (f.value !== baseOf(f)) return `<span class="tag tag--updated">Updated<span class="sr-only"> by you</span></span>`;
    return `<span class="tag tag--${f.change}">${CHANGE_LABEL[f.change]}</span>`;
  }
  const fmt = (v) => (v == null || v === "" ? "—" : v);

  // ---------- Review panel (Inbox-08) ----------
  const panel = $("#review-panel");
  function panelRowHTML(f) {
    const rejected = f.status === "rejected";
    return `
      <li class="chg${rejected ? " chg--rejected" : ""}" data-id="${f.id}">
        <div class="chg__head">
          <span class="chg__label">${esc(f.label)}</span>
          ${rejected ? `<span class="tag tag--deleted">Rejected</span>` : tagHTML(f)}
          <span class="chg__spacer"></span>
          ${confChip(f, "p")}
        </div>
        <p class="chg__values">
          <span class="sr-only">From</span><span class="val-old">${esc(fmt(f.original))}</span>
          <span class="val-arrow" aria-hidden="true">→</span>
          <span class="sr-only">to</span><span class="val-new">${esc(fmt(f.value))}</span>
        </p>
        ${whyHTML(f, "p")}
      </li>`;
  }
  function renderPanel() {
    $("#panel-avatar").textContent = dcr.entityInitials;
    $("#panel-entity-name").textContent = dcr.entityName;
    $("#panel-entity-type").textContent = dcr.entityType;
    $("#panel-entity-id").textContent = `Entity ID: ${dcr.entityId}`;
    $("#panel-summary").innerHTML = `${icon("ai", 18)}<span>${summaryText()}</span>`;
    $("#panel-changes").innerHTML = state.newAttrs.filter(newAttrChanged).map((r) => `
      <li class="chg chg--extra">
        <div class="chg__head"><span class="chg__label">${esc(r.attr)}</span><span class="tag tag--${r.current == null ? "added" : "updated"}">${r.current == null ? "Added" : "Updated"}<span class="sr-only"> by you</span></span></div>
        <p class="chg__values"><span class="sr-only">From</span><span class="val-old">${esc(fmt(r.current))}</span><span class="val-arrow" aria-hidden="true">→</span><span class="sr-only">to</span><span class="val-new">${esc(fmt(r.value))}</span></p>
      </li>`).join("") + state.fields.map((f) => panelRowHTML(f) + extraOf(f.id).filter((x) => x.value).map((x) => `
      <li class="chg chg--extra">
        <div class="chg__head"><span class="chg__label">${esc(f.label)}</span><span class="tag tag--added">Added<span class="sr-only"> by you</span></span></div>
        <p class="chg__values"><span class="sr-only">From</span><span class="val-old">—</span><span class="val-arrow" aria-hidden="true">→</span><span class="sr-only">to</span><span class="val-new">${esc(x.value)}</span></p>
      </li>`).join("")).join("");
    const t = tally();
    $("#more-info-body").innerHTML = `
      <dt>DCR ID</dt><dd>${esc(dcr.dcrId)}</dd>
      <dt>Created by</dt><dd>${esc(dcr.createdBy)} · ${esc(dcr.createdOn)}</dd>
      <dt>Step</dt><dd>${esc(dcr.step)}</dd>
      <dt>Changes</dt><dd>${t.edited} edited · ${t.added} added · ${t.deleted} deleted · ${t.rejected} rejected</dd>`;
    const r = state.resolved;
    $("#panel-actions").innerHTML = r
      ? `<p class="resolved-note resolved-note--${r.kind}">${r.kind === "approved" ? `Approved · ${r.applied} applied` : r.kind === "resubmitted" ? `Sent for resubmission · ${r.rejected} returned, ${r.applied} applied` : "Rejected · returned to the requester"}</p>`
      : actionsHTML("panel");
  }
  function openPanel() {
    setPanelTab("info");
    renderPanel();
    panel.hidden = false;
    renderInbox();
    $("#panel-title").focus();
  }
  function closePanel({ focus = true } = {}) {
    panel.hidden = true;
    renderInbox();
    if (focus) ($("#open-dcr") || $("#task-table")).focus();
  }

  // ---------- Review DCR dialog (Inbox-09 … 12) ----------
  const review = $("#review-dialog");
  function erowHTML(f) {
    const rejected = f.status === "rejected";
    const locked = !!state.resolved || !!f.done || sending();
    const flagged = f.mergeFlag && toCheck().includes(f);
    const n = state.comments.filter((c) => c.fieldId === f.id).length;
    const changed = f.value !== baseOf(f);
    const inputId = `val-${f.id}`;
    const fMsg = shownMsg(f);
    const fieldCtl = f.options
      ? ddHTML(f.id, f.options, f.value, usedValues(f.id, f.id), rejected || locked)
      : `<input class="erow__input" id="${inputId}" data-action="edit" value="${esc(f.value == null ? "—" : f.value)}" aria-describedby="msg-${f.id}" ${invalidAttrs(fMsg)} ${rejected || locked || f.change === "deleted" ? 'readonly aria-readonly="true"' : ""}>`;
    return `
      <li class="erow${rejected ? " erow--rejected" : ""}${flagged ? " erow--flag" : ""}${f.done ? " erow--done" : ""}" data-id="${f.id}">
        ${confChip(f, "d")}
        <div class="erow__content">
          <label class="erow__label" id="lbl-${f.id}" for="${inputId}">${inDraft(f.id) ? `<span class="draft-dot" aria-hidden="true" title="In your draft"></span>` : ""}${esc(f.label)}${inDraft(f.id) ? `<span class="sr-only"> (in your draft)</span>` : ""}${f.cameBack ? `<span class="came-back came-back--${f.cameBack}">${f.cameBack === "changed" ? "Changed" : "Replied"}</span>` : ""}</label>
          <span class="erow__old${f.change === "deleted" ? " erow__old--removed" : ""}"><span class="sr-only">Current value${f.mergeFlag || f.done ? " on the merged profile" : ""}: </span>${esc(fmt(f.original))}</span>
          <span class="erow__arrow" aria-hidden="true">→</span>
          <span class="erow__field">${fieldCtl}</span>
          <span class="erow__tools">
            <button type="button" class="icon-btn" data-action="add-value" aria-label="Add another ${esc(f.label)} value" ${rejected || locked ? 'aria-disabled="true"' : ""}>${icon("add", 20)}</button>
            ${changed && !rejected && !locked ? `<button type="button" class="icon-btn" data-action="revert" aria-label="Revert ${esc(f.label)} to the requester's value">${icon("undo", 20)}</button>` : ""}
          </span>
          <span class="erow__end">
            ${f.done ? `<span class="done-chip">Already on merged profile</span>` : tagHTML(f)}
            ${f.done ? "" : rejected
              ? `<button type="button" class="rejected-chip" data-action="unreject" ${locked ? "disabled" : ""} aria-label="Rejected. Undo rejection of ${esc(f.label)}">Rejected${icon("clear", 14)}</button>`
              : locked ? "" : `<button type="button" class="btn-xs" data-action="reject-field" aria-expanded="${state.rejecting === f.id}" aria-controls="reason-${f.id}"${flagged ? ` aria-describedby="mflag-${f.id}"` : ""}>Reject<span class="sr-only"> ${esc(f.label)}</span></button>`}
          </span>
        </div>
        ${f.options ? "" : msgHTML(f.id, fMsg)}
        ${state.merge ? mergeFlagHTML(f) : ""}
        ${whyHTML(f, "d")}
        ${f.cameBack ? threadHTML(f, { lastOnly: true }) : ""}
        ${reasonHTML(f)}
        ${n ? `<button type="button" class="comment-pin" data-action="show-comments" aria-label="${n} ${n === 1 ? "comment" : "comments"} on ${esc(f.label)}">${icon("mode_comment", 18)}<span class="comment-pin__n" aria-hidden="true">${n}</span></button>` : ""}
      </li>${extraOf(f.id).map((x) => xrowHTML(f, x)).join("")}`;
  }
  /* R14 (interaction spec, option b): the reason for a field rejection is written in a box under the row,
     so the value and its signal stay in view. A reason is required; Ctrl/Cmd+Enter submits, Esc cancels.
     Only one box is open at a time; an unsent reason is kept as a draft when another row's box opens. */
  const MOD_KEY = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? "⌘" : "Ctrl";
  // ---------- Stage 3, Draft: the AI drafts the rejection reason from the evidence on screen ----------
  // v1 is a sentence template: what's wrong + the evidence, then what to do. It uses only the field's
  // value and its signal reasons or validation message, never anything else. No evidence, no draft.
  const CHIPS = [["conflict", "Conflicts with a source"], ["format", "Wrong format"], ["document", "Needs a document"]];
  function evidenceOf(f) {
    const bad = f.change !== "deleted" ? check(f, f.value) : null;
    if (bad && bad.level === "error") return { kind: "format", text: bad.text };
    if (f.confidence === "review") return { kind: "conflict", text: (f.reasons.find((r) => r.kind === "against") || f.reasons[0]).text };
    if (f.confidence === "nosignal") return { kind: "document", text: f.reasons[0].text, regulated: f.reasons.some((r) => /regulated/i.test(r.text)) };
    return null; // High confidence: nothing against the change, so the AI doesn't draft
  }
  const lc = (t) => t.charAt(0).toLowerCase() + t.slice(1);
  function draftReason(f, chip) {
    const ev = evidenceOf(f), val = f.value == null ? null : f.value;
    let what;
    if (!ev) what = `${f.label}:`; // reviewer's own pick on a High confidence field: no evidence sentence
    else if (ev.kind === "format") what = `${f.label}: ${val} doesn't pass validation. ${ev.text.replace(/\.?$/, ".")}`;
    else if (ev.kind === "conflict" && f.registry && /^Registry lists/.test(ev.text)) what = `${f.label}: ${val} doesn't match the registry, which lists ${f.registry}.`;
    else if (ev.kind === "conflict") what = `${f.label}: ${val ?? "the change"} ${/^(doesn|does|is|has|conflicts|matches)/i.test(ev.text) ? lc(ev.text) : `needs a check (${lc(ev.text)})`}.`;
    else what = f.change === "deleted"
      ? `${f.label}: no external source can confirm removing this ${ev.regulated ? "regulated " : ""}value.`
      : `${f.label}: no source can confirm ${val}.`;
    const c = chip || (ev && ev.kind);
    const todo = c === "conflict" ? (f.registry ? "Please use the registry's value, or attach a document that confirms yours." : "Please update the value or attach a document that confirms it.")
      : c === "format" ? "Please correct the format and resubmit."
      : c === "document" ? (f.change === "deleted" ? "Please attach a document that supports the change." : "Please attach a document that confirms this value.")
      : "";
    return [what, todo].filter(Boolean).join(" ");
  }
  // The AI draft for the chip in use (or the evidence's own chip). "Restore AI draft" shows only when the text differs.
  const aiDraftOf = (f) => { const ev = evidenceOf(f); if (!ev) return null; const m = state.draftMeta[f.id] || {}; return draftReason(f, m.chip || ev.kind); };
  function startReason(f) {
    if (state.drafts[f.id]) return; // keep what the reviewer already has
    const ev = evidenceOf(f);
    if (!ev) { state.draftMeta[f.id] = { ai: false, chip: null }; return; }
    const text = draftReason(f, null);
    state.drafts[f.id] = text;
    state.draftMeta[f.id] = { ai: true, chip: ev.kind, generated: text };
  }
  // ---------- Proof: a file or a link attached to a field's comment ----------
  // Proof sits on the field it supports (not somewhere on the request), travels with the comment into
  // View DCR, and can't be removed once the DCR is decided. Demo: files stay in this browser tab only.
  const PROOF_TYPES = /\.(pdf|png|jpe?g|docx)$/i, PROOF_MAX = 10 * 1024 * 1024;
  const fileSize = (n) => n == null ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
  const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return u; } };
  function proofItemHTML(a) {
    const ic = icon(a.kind === "link" ? "link" : "attach_file", 14);
    const label = a.kind === "link" ? `${esc(a.name)}${a.name !== hostOf(a.url) ? ` <span class="proof__meta">${esc(hostOf(a.url))}</span>` : ""}` : `${esc(a.name)} <span class="proof__meta">${fileSize(a.size)}</span>`;
    return a.url ? `<a class="proof__open" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${ic}<span>${label}</span><span class="sr-only"> (opens in a new tab)</span></a>`
      : `<span class="proof__open">${ic}<span>${label}</span></span>`;
  }
  const attachHTML = (c) => c.attachments && c.attachments.length
    ? `<ul class="proof proof--sent" aria-label="Proof attached">${c.attachments.map((a) => `<li class="proof__item">${proofItemHTML(a)}</li>`).join("")}</ul>` : "";
  function proofEditHTML(key) {
    const f = { id: key }; // the key names the box: a field id (reason), "main" (comment box) or "r-<field>" (reply)
    const list = state.proof[f.id] || [], adding = state.addingLink === f.id;
    return `<div class="proof-edit" data-proof-for="${esc(key)}">
        <div class="proof-edit__bar">
          <span class="proof-edit__label">Proof</span>
          <button type="button" class="link-btn" data-action="proof-file">${icon("attach_file", 14)}Attach file</button>
          <input type="file" class="sr-only" id="proof-file-${f.id}" data-proof-file="${f.id}" accept=".pdf,.png,.jpg,.jpeg,.docx" tabindex="-1" aria-hidden="true">
          <button type="button" class="link-btn" data-action="proof-link" aria-expanded="${adding}">${icon("link", 14)}Add link</button>
          <span class="proof-edit__rule">PDF, PNG, JPG or DOCX, up to 10 MB</span>
        </div>
        ${adding ? `<div class="proof-edit__link">
          <label class="sr-only" for="proof-url-${f.id}">Link to the source</label>
          <input type="url" class="proof-edit__url" id="proof-url-${f.id}" placeholder="https://" value="${esc(state.linkDraft || "")}" aria-describedby="proof-err-${f.id}">
          <button type="button" class="text-btn" data-action="proof-link-add">Add</button>
          <button type="button" class="text-btn" data-action="proof-link-cancel">Cancel</button>
        </div>` : ""}
        <p class="proof-edit__err" id="proof-err-${f.id}" role="alert">${state.proofErr && state.proofErr.id === f.id ? esc(state.proofErr.text) : ""}</p>
        ${list.length ? `<ul class="proof" aria-label="Proof to send">${list.map((a, i) => `<li class="proof__item">${proofItemHTML(a)}<button type="button" class="proof__remove" data-action="proof-remove" data-i="${i}" aria-label="Remove ${esc(a.name)}">${icon("close", 14)}</button></li>`).join("")}</ul>` : ""}
      </div>`;
  }
  // Main comment box: proof chips, the link field and errors sit inside the box, above the text
  function composerHTML() {
    const list = state.proof.main || [], adding = state.addingLink === "main", err = state.proofErr && state.proofErr.id === "main" ? state.proofErr.text : "";
    if (!list.length && !adding && !err) return "";
    return `${list.length ? `<ul class="proof composer__chips" aria-label="Proof to send">${list.map((a, i) => `<li class="proof__item">${proofItemHTML(a)}<button type="button" class="proof__remove" data-action="proof-remove" data-i="${i}" aria-label="Remove ${esc(a.name)}">${icon("close", 14)}</button></li>`).join("")}</ul>` : ""}
      ${adding ? `<div class="proof-edit__link">
          <label class="sr-only" for="proof-url-main">Link to the source</label>
          <input type="url" class="proof-edit__url" id="proof-url-main" placeholder="https://" value="${esc(state.linkDraft || "")}" aria-describedby="proof-err-main">
          <button type="button" class="text-btn" data-action="proof-link-add">Add</button>
          <button type="button" class="text-btn" data-action="proof-link-cancel">Cancel</button>
        </div>` : ""}
      ${err ? `<p class="proof-edit__err" id="proof-err-main" role="alert">${esc(err)}</p>` : ""}`;
  }
  // Send needs text: proof never goes without a comment that says what it shows
  function syncComposer() {
    const ta = $("#comment-input"); if (!ta) return;
    const txt = ta.value.trim(), has = (state.proof.main || []).length > 0;
    $("#comment-send").disabled = !txt;
    $("#composer-hint").textContent = has && !txt ? "Add a comment that says what this proof shows." : "";
    ta.style.height = "auto"; ta.style.height = `${Math.min(ta.scrollHeight, 120)}px`;
  }
  function reasonHTML(f) {
    if (state.rejecting !== f.id || state.resolved || f.status === "rejected") return "";
    const v = state.drafts[f.id] || "";
    const m = state.draftMeta[f.id] || {};
    const ai = m.ai && v === m.generated, edited = m.ai && v !== m.generated && v.trim();
    return `<div class="reason" id="reason-${f.id}">
        <div class="reason__top">
          <label class="reason__label" for="reason-input-${f.id}">Why are you rejecting ${esc(f.label)}?</label>
          ${ai ? `<span class="reason__tag">${icon("ai", 12)}AI draft</span>` : edited ? `<span class="reason__tag reason__tag--edited">Edited</span>` : ""}
        </div>
        <div class="reason__tools">
          <div class="reason__chips" role="group" aria-label="Reason type">${CHIPS.map(([k, t]) => `<button type="button" class="chip" data-action="reason-chip" data-chip="${k}" aria-pressed="${m.chip === k}">${t}</button>`).join("")}</div>
          ${evidenceOf(f) ? `<button type="button" class="link-btn reason__regen" data-action="reason-regen" ${v === aiDraftOf(f) ? "hidden" : ""}>Restore AI draft</button>` : ""}
          <button type="button" class="link-btn" data-action="reason-clear" ${v ? "" : "disabled"}>Clear</button>
        </div>
        <textarea class="reason__input" id="reason-input-${f.id}" data-reason="${f.id}" rows="2" maxlength="1000" aria-required="true" aria-describedby="reason-hint-${f.id}">${esc(v)}</textarea>
        ${proofEditHTML(f.id)}
        <div class="reason__foot">
          <p class="reason__hint" id="reason-hint-${f.id}">${ai ? "Drafted from the evidence above. Check it before you send. " : ""}The requester sees this next to the field. ${MOD_KEY}+Enter rejects, Esc cancels.</p>
          <p class="reason__count" ${v.length >= 900 ? "" : "hidden"}>${v.length} / 1,000</p>
          <button type="button" class="text-btn" data-action="reason-cancel">Cancel</button>
          <button type="button" class="text-btn text-btn--danger" data-action="reason-submit" ${v.trim() ? "" : "disabled"}>Reject field</button>
        </div>
      </div>`;
  }
  function openReason(id) {
    state.rejecting = id;
    startReason(field(id));
    renderReview();
    const ta = $(`#reason-input-${id}`);
    scrollWithin($("#review-main"), ta.closest(".erow"));
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }
  // Changed = the reviewer typed something other than the AI draft, or added proof. Then Cancel/Esc asks first.
  function reasonChanged(id) {
    const v = (state.drafts[id] || "").trim(), m = state.draftMeta[id] || {};
    return (state.proof[id] || []).length > 0 || (!!v && v !== (m.generated || "").trim());
  }
  async function askCancelReason(id) {
    if (!reasonChanged(id)) { cancelReason(id); return; }
    const ok = await confirmDialog({ title: "Discard this rejection?", text: `Your reason${(state.proof[id] || []).length ? " and proof" : ""} for ${field(id).label} will be removed. The field won't be rejected.`, cancel: "Keep editing", ok: "Discard" });
    if (ok) cancelReason(id);
  }
  // The requester's reply box works the same way: Esc or Cancel, and a question first if they typed or attached something
  function cancelReply() {
    const fid = state.replying; if (!fid) return;
    state.replying = null; delete state.replyDrafts[fid]; delete state.proof[`r-${fid}`]; state.addingLink = null; state.proofErr = null;
    renderReview(); review.querySelector(`.erow[data-id="${fid}"] [data-action="reply-open"]`)?.focus();
    announce(`Reply to ${field(fid).label} cancelled.`);
  }
  async function askCancelReply() {
    const fid = state.replying; if (!fid) return;
    const hasProof = (state.proof[`r-${fid}`] || []).length > 0;
    if (!(state.replyDrafts[fid] || "").trim() && !hasProof) { cancelReply(); return; }
    const ok = await confirmDialog({ title: "Discard this reply?", text: `Your reply${hasProof ? " and proof" : ""} about ${field(fid).label} will be removed.`, cancel: "Keep editing", ok: "Discard" });
    if (ok) cancelReply();
  }
  function cancelReason(id) {
    delete state.drafts[id]; delete state.draftMeta[id]; delete state.proof[id]; state.addingLink = null; state.proofErr = null;
    state.rejecting = null;
    renderReview();
    review.querySelector(`.erow[data-id="${id}"] [data-action="reject-field"]`)?.focus();
    announce(`Rejection of ${field(id).label} cancelled. Nothing was rejected.`);
  }
  function submitReason(id) {
    const text = (state.drafts[id] || "").trim();
    if (!text) return;
    const m = state.draftMeta[id] || {};
    delete state.drafts[id]; delete state.draftMeta[id];
    state.rejecting = null;
    state.pendingProof = state.proof[id] || []; delete state.proof[id]; state.addingLink = null; state.proofErr = null;
    // history records where the reason came from: sent as drafted, edited, or written by the reviewer
    state.pending = { kind: "field", id, origin: m.ai ? (text === m.generated.trim() ? "ai" : "ai-edited") : "reviewer" };
    applyComment(text);
  }
  /* DS Field + DS Menu as a select-only combobox. Values already used by another row of the
     same attribute are greyed out (DS Menu item, disabled state) and can't be picked. */
  function ddHTML(id, options, value, used, disabled, takenNote = "already in this request") {
    return `<button type="button" class="erow__input dd__trigger" id="val-${id}" role="combobox" aria-haspopup="listbox" aria-expanded="false"
         aria-controls="lb-${id}" aria-labelledby="lbl-${id} val-${id}" ${disabled ? "disabled" : ""}>
         <span class="dd__value">${value == null ? `<span class="sr-only">No value selected</span>` : esc(value)}</span><span class="dd__chev" aria-hidden="true">${icon("arrow_drop_down", 20)}</span></button>
       <ul class="dd__menu" id="lb-${id}" role="listbox" aria-labelledby="lbl-${id}" hidden>
         ${options.map((o, i) => { const taken = used.includes(o) && o !== value;
           return `<li class="dd__item${taken ? " is-disabled" : ""}" role="option" id="opt-${id}-${i}" data-value="${esc(o)}" aria-selected="${o === value}"${taken ? ' aria-disabled="true"' : ""}>${esc(o)}${taken ? `<span class="sr-only"> (${takenNote})</span>` : ""}</li>`; }).join("")}
       </ul>`;
  }
  // A value the reviewer added with "+": same attribute, empty value, light-grey row, delete instead of add
  function xrowHTML(f, x) {
    const locked = !!state.resolved;
    const xMsg = f.options ? null : shownMsg(item(x.id));
    const ctl = f.options
      ? ddHTML(x.id, f.options, x.value, usedValues(f.id, x.id), locked)
      : `<input class="erow__input" id="val-${x.id}" data-action="edit" value="${esc(x.value || "")}" aria-describedby="msg-${x.id}" ${invalidAttrs(xMsg)} ${locked ? 'readonly aria-readonly="true"' : ""}>`;
    return `
      <li class="erow erow--extra" data-id="${x.id}">
        <div class="erow__content">
          <label class="erow__label" id="lbl-${x.id}" for="val-${x.id}">${esc(f.label)}<span class="sr-only"> (another value, added by you)</span></label>
          <span class="erow__old"><span class="sr-only">Current value: </span>—</span>
          <span class="erow__arrow" aria-hidden="true">→</span>
          <span class="erow__field">${ctl}</span>
          <span class="erow__tools">
            ${locked ? "" : `<button type="button" class="icon-btn" data-action="remove-value" aria-label="Delete this added ${esc(f.label)} value">${icon("delete_outline", 20)}</button>`}
          </span>
          <span class="erow__end"><span class="tag tag--added">Added<span class="sr-only"> by you</span></span></span>
        </div>
        ${f.options ? "" : msgHTML(x.id, xMsg)}
      </li>`;
  }
  /* "Add attribute" (interaction spec R9, option b): a searchable picker. DS Menu surface with a search
     field at the top (combobox + listbox), attributes not in this request grouped by profile card, the
     match shown in bold. Arrow keys move, Enter adds, Esc closes. Real profiles have 100+ attributes. */
  function addAttrHTML() {
    const n = availableAttrs().length;
    return `<div class="add-attr-wrap" data-id="__addattr">
      <button type="button" class="add-attr" id="val-__addattr" aria-haspopup="listbox" aria-expanded="false" aria-controls="ap-pop"
        ${n ? "" : 'disabled title="Every profile attribute is already in this request"'}>${icon("add", 16)}<span class="dd__value">Add attribute</span><span class="dd__chev" aria-hidden="true">${icon("arrow_drop_down", 20)}</span></button>
      <div class="ap" id="ap-pop" hidden>
        <div class="ap__search">${icon("search", 18)}<input type="text" id="ap-q" role="combobox" aria-expanded="true" aria-controls="ap-list" aria-autocomplete="list"
          aria-label="Search profile attributes not in this request" placeholder="Search attributes" autocomplete="off"></div>
        <ul class="ap__list" id="ap-list" role="listbox" aria-label="Profile attributes not in this request"></ul>
        <p class="ap__empty" id="ap-empty" hidden></p>
      </div></div>`;
  }
  let ap = null, apTimer = null; // { opts, active }
  function apGroups(q) {
    const avail = new Set(availableAttrs().map((a) => a.label)), seen = new Set(), ql = q.trim().toLowerCase();
    return profile.columns.flat().map((c) => ({
      title: c.title,
      items: cardAttrs(c).map((a) => a[0]).filter((l) => avail.has(l) && !seen.has(l) && seen.add(l) && (!ql || l.toLowerCase().includes(ql))),
    })).filter((g) => g.items.length);
  }
  function apRender() {
    const q = $("#ap-q").value, ql = q.trim().toLowerCase();
    const hl = (l) => { if (!ql) return esc(l); const i = l.toLowerCase().indexOf(ql); return `${esc(l.slice(0, i))}<strong>${esc(l.slice(i, i + ql.length))}</strong>${esc(l.slice(i + ql.length))}`; };
    let k = 0;
    $("#ap-list").innerHTML = apGroups(q).map((g, gi) => `<li role="presentation">
        <div class="ap__group" id="ap-g-${gi}" aria-hidden="true">${esc(g.title)}</div>
        <ul class="ap__grp" role="group" aria-labelledby="ap-g-${gi}">
          ${g.items.map((l) => `<li class="dd__item ap__opt" role="option" id="ap-opt-${k++}" data-value="${esc(l)}" aria-selected="false">${hl(l)}</li>`).join("")}
        </ul></li>`).join("");
    ap.opts = [...$("#ap-list").querySelectorAll("[role=option]")];
    const empty = $("#ap-empty");
    empty.hidden = ap.opts.length > 0;
    empty.textContent = `No attributes match \u2018${q.trim()}\u2019`;
    apActive(ap.opts.length ? 0 : -1);
  }
  function apActive(i) {
    ap.active = i;
    ap.opts.forEach((o, j) => o.classList.toggle("is-active", j === i));
    const q = $("#ap-q");
    if (i < 0) { q.removeAttribute("aria-activedescendant"); return; }
    q.setAttribute("aria-activedescendant", ap.opts[i].id);
    const list = $("#ap-list"), o = ap.opts[i], head = o.closest("li[role=presentation]").querySelector(".ap__group").offsetHeight;
    if (o.offsetTop - head < list.scrollTop) list.scrollTop = o.offsetTop - head; // keep it clear of the pinned group heading
    else if (o.offsetTop + o.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = o.offsetTop + o.offsetHeight - list.clientHeight;
  }
  function apOpen() {
    ap = { opts: [], active: -1 };
    $("#ap-pop").hidden = false;
    $("#val-__addattr").setAttribute("aria-expanded", "true");
    $("#ap-q").value = "";
    apRender();
    $("#ap-q").focus();
  }
  function apClose(focusBtn) {
    if (!ap) return;
    ap = null; clearTimeout(apTimer);
    const pop = $("#ap-pop"); if (pop) pop.hidden = true;
    const btn = $("#val-__addattr");
    if (btn) { btn.setAttribute("aria-expanded", "false"); if (focusBtn) btn.focus(); }
  }
  function apPick(i) {
    const o = ap && ap.opts[i]; if (!o) return;
    const label = o.dataset.value;
    apClose(false);
    addAttribute(label);
  }
  review.addEventListener("click", (e) => {
    if (e.target.closest("#val-__addattr")) { ap ? apClose(true) : apOpen(); return; }
    const o = e.target.closest(".ap__opt"); if (o && ap) { apPick(ap.opts.indexOf(o)); return; }
    if (ap && !e.target.closest(".add-attr-wrap")) apClose(false);
  });
  review.addEventListener("mousemove", (e) => { const o = e.target.closest(".ap__opt"); if (o && ap && ap.opts.indexOf(o) !== ap.active) apActive(ap.opts.indexOf(o)); });
  review.addEventListener("input", (e) => {
    if (e.target.id !== "ap-q" || !ap) return;
    apRender();
    clearTimeout(apTimer);
    apTimer = setTimeout(() => { if (ap) announce(ap.opts.length ? `${ap.opts.length} ${ap.opts.length === 1 ? "attribute matches" : "attributes match"}.` : $("#ap-empty").textContent); }, 500);
  });
  review.addEventListener("keydown", (e) => {
    if (e.target.id === "val-__addattr" && e.key === "ArrowDown" && !ap) { e.preventDefault(); apOpen(); return; }
    if (e.target.id !== "ap-q" || !ap) return;
    const n = ap.opts.length;
    if (e.key === "ArrowDown") { e.preventDefault(); if (n) apActive(Math.min(n - 1, ap.active + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); if (n) apActive(Math.max(0, ap.active - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); if (ap.active >= 0) apPick(ap.active); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); apClose(true); } // close the picker, not the dialog
    else if (e.key === "Tab") apClose(false);
  });
  // A profile attribute the reviewer added: current profile value, editable, + and delete, no revert, light-grey row
  function arowHTML(r, i, all) {
    const locked = !!state.resolved;
    const repeat = i > 0 && all[i - 1].attr === r.attr; // label shown once per attribute group
    const aMsg = shownMsg(item(r.id));
    const tag = r.current == null ? `<span class="tag tag--added">Added<span class="sr-only"> by you</span></span>`
      : newAttrChanged(r) ? `<span class="tag tag--updated">Updated<span class="sr-only"> by you</span></span>` : "";
    return `
      <li class="erow erow--extra erow--attr" data-id="${r.id}">
        <div class="erow__content">
          <label class="erow__label" id="lbl-${r.id}" for="val-${r.id}">${repeat ? `<span class="sr-only">${esc(r.attr)}</span>` : esc(r.attr)}<span class="sr-only"> (added by you from the profile)</span></label>
          <span class="erow__old"><span class="sr-only">Current value: </span>${esc(fmt(r.current))}</span>
          <span class="erow__arrow" aria-hidden="true">→</span>
          <span class="erow__field"><input class="erow__input" id="val-${r.id}" data-action="edit" value="${esc(r.value || "")}" aria-describedby="msg-${r.id}" ${invalidAttrs(aMsg)} ${locked ? 'readonly aria-readonly="true"' : ""}></span>
          <span class="erow__tools">${locked ? "" : `
            <button type="button" class="icon-btn" data-action="add-attr-value" aria-label="Add another ${esc(r.attr)} value">${icon("add", 20)}</button>
            <button type="button" class="icon-btn" data-action="remove-attr-value" aria-label="Delete this ${esc(r.attr)} row">${icon("delete_outline", 20)}</button>`}
          </span>
          <span class="erow__end">${tag}</span>
        </div>
        ${msgHTML(r.id, aMsg)}
      </li>`;
  }
  function addAttribute(label) {
    const a = profileAttrs().find((x) => x.label === label);
    const rows = (a.values.length ? a.values : [null]).map((v) => ({ id: `attr${++state.seq}`, attr: label, current: v, value: v }));
    state.newAttrs.push(...rows);
    renderReview();
    const first = review.querySelector(`.erow[data-id="${rows[0].id}"]`);
    scrollWithin($("#review-main"), first);
    const inp = $(`#val-${rows[0].id}`);
    inp.focus({ preventScroll: true });
    inp.setSelectionRange(inp.value.length, inp.value.length); // caret at the end, ready to edit
    announce(`${label} added with ${rows.length === 1 ? "its current profile value" : `its ${rows.length} current profile values`}. You can edit ${rows.length === 1 ? "it" : "them"}.`);
  }
  // Header / panel actions. Once a field is rejected the DCR can't be rejected as a whole;
  // Approve becomes Resubmit (DS Button, Primary variant): rejected fields go back to the
  // requester with their comments, the rest are applied.
  function actionsHTML(from) {
    if (sending()) {
      const [, busy] = VERB[state.submit.kind];
      return `
      <button type="button" class="btn btn--reject" disabled>Reject</button>
      <button type="button" class="btn ${state.submit.kind === "approved" ? "btn--approve" : "btn--primary"} is-busy" aria-disabled="true" aria-busy="true"><span class="spinner" aria-hidden="true"></span>${busy}</button>`;
    }
    const n = tally().rejected;
    if (loadingNow()) {
      const tip = `Available once all ${state.loading.total} changes have loaded`;
      return `
      <button type="button" class="btn btn--reject" data-action="reject-request" data-from="${from}" aria-haspopup="dialog"${n ? " disabled" : ""}>Reject</button>
      <button type="button" class="btn ${n ? "btn--primary" : "btn--approve"} is-blocked" data-action="${n ? "resubmit" : "approve"}" title="${tip}" aria-describedby="load-hint-${from}">${n ? "Send back" : "Approve"}</button>
      <span class="sr-only" id="load-hint-${from}">${tip}.</span>`;
    }
    const c = toCheck().length;
    const blk = c ? ` is-blocked" aria-describedby="merge-hint-${from}" title="Check the ${c === 1 ? "change" : `${c} changes`} affected by the merge first.` : "";
    const mhint = c ? `<span class="sr-only" id="merge-hint-${from}">Check the ${c === 1 ? "change" : `${c} changes`} affected by the merge first.</span>` : "";
    if (!n) return `
      <button type="button" class="btn btn--reject" data-action="reject-request" data-from="${from}" aria-haspopup="dialog">Reject</button>
      <button type="button" class="btn btn--approve${blk}" data-action="approve">Approve</button>${mhint}`;
    const hint = `actions-hint-${from}`;
    return `
      <button type="button" class="btn btn--reject" disabled aria-describedby="${hint}" title="Field rejections are in progress. Send back returns them to the requester.">Reject</button>
      <button type="button" class="btn btn--primary${c ? " is-blocked" : ""}" data-action="resubmit" aria-describedby="${hint}${c ? ` merge-hint-${from}` : ""}"${c ? ` title="Check the ${c === 1 ? "change" : `${c} changes`} affected by the merge first."` : ""}>Send back</button>${mhint}
      <span class="sr-only" id="${hint}">${n} ${n === 1 ? "field is" : "fields are"} rejected. Send back returns ${n === 1 ? "it" : "them"} to the requester with your comments. The other changes are accepted and applied when the DCR is approved.</span>`;
  }
  function renderReview() {
    dd = null; ap = null;
    $("#review-title").textContent = state.viewing ? "View DCR" : "Review DCR";
    $("#comment-form").hidden = !!state.viewing;
    $("#rail-closed").hidden = !state.viewing;
    if (state.viewing) { $("#composer-attach").innerHTML = ""; renderHistory(historyFor(state.viewing)); return; }
    const view = viewMode();
    if (view !== "review") { renderOpenView(view); return; }
    const t = tally();
    const r = state.resolved;
    $("#review-actions").innerHTML = r ? "" : actionsHTML("dialog");
    $("#review-actions").classList.toggle("is-offline", offline && !r);
    $("#review-main").innerHTML = `
      ${r ? "" : submitBannerHTML()}
      ${r ? "" : draftBannerHTML()}
      <div class="org">
        <span class="avatar avatar--entity" aria-hidden="true">${esc(dcr.entityInitials)}</span>
        <span class="org__names"><span class="org__name">${esc(state.merge ? MERGE.into.name : dcr.entityName)}</span>${state.merge ? `<span class="org__prev">Previously ${esc(dcr.entityName)}</span>` : ""}</span>
        <span class="type-badge">${esc(dcr.entityType)}</span>
        <span class="org__id">Entity ID: ${esc(state.merge ? MERGE.into.id : dcr.entityId)}</span>
        <button type="button" class="icon-btn org__toggle" data-action="toggle-org" aria-expanded="${state.orgOpen}" aria-controls="req-summary" aria-label="${state.orgOpen ? "Hide" : "Show"} request summary">${icon("keyboard_arrow_up", 24)}</button>
      </div>
      <div class="req-summary" id="req-summary" ${state.orgOpen ? "" : "hidden"}>
${tallyHTML()}
      </div>
      ${state.merge && !state.resolved ? mergeBannerHTML() : ""}
      <h3 class="sc__title">Suggested Changes</h3>
      ${progressHTML()}
      ${state.resolved ? "" : addAttrHTML()}
      <div class="ai-summary">${aiSummaryInner()}</div>
      ${anyAccepted() ? `<h4 class="grp__title">Came back to you (${shownFields().filter((f) => !f.accepted).length})</h4><p class="grp__help">The requester answered these on ${esc(fmtDay(state.log.stages[state.log.stages.length - 1].at))}. Approve, or send back again.</p>` : ""}
      <ul class="edit-rows" aria-label="${anyAccepted() ? "Changes that came back" : "Suggested changes"}" aria-busy="${loadingNow()}">${state.newAttrs.filter((x) => !x.accepted).map(arowHTML).join("")}${shownFields().filter((f) => !f.accepted).map(erowHTML).join("")}${loadTailHTML()}</ul>
      ${anyAccepted() ? acceptedGroupHTML("Applied when you approve the DCR.") : ""}`;
    renderRail();
    trackDraft(); paintDraftStatus();
  }
  // ---------- Open DCRs that aren't the reviewer's turn, and the requester's Update DCR ----------
  const anyAccepted = () => state.fields.some((f) => f.accepted);
  function viewMode() {
    if (persona === "requester") return state.phase === "sentback" ? "update" : "req-wait";
    return state.phase === "sentback" ? "rev-wait" : "review";
  }
  const TAG = (f) => tagHTML(f);
  function roRowHTML(f, extra = "") {
    return `<li class="erow erow--ro" data-id="${f.id}">
        <div class="erow__content">
          <span class="erow__label">${esc(f.label)}</span>
          <span class="erow__old${f.change === "deleted" ? " erow__old--removed" : ""}"><span class="sr-only">Current value: </span>${esc(fmt(f.original))}</span>
          <span class="erow__arrow" aria-hidden="true">→</span>
          <span class="erow__ro-val"><span class="sr-only">Proposed value: </span>${esc(fmt(f.value))}</span>
          <span class="erow__tools"></span>
          <span class="erow__end">${TAG(f)}</span>
        </div>${extra}
      </li>`;
  }
  // The conversation on one field, shown under its row: the reviewer's reason (with proof and AI label) and replies
  function threadHTML(f, { lastOnly = false, requester = false } = {}) {
    let list = state.comments.filter((c) => c.fieldId === f.id && (c.kind === "rejection" || c.kind === "reply"));
    if (lastOnly) list = list.filter((c) => c.kind === "reply" && !c.stage || c.kind === "reply" && c.stage === f.cameBackStage);
    if (requester) list = list.filter((c) => c.kind === "rejection" ? c.stage === lastSentStage() : !c.stage);
    if (!list.length) return "";
    return `<ul class="thread" aria-label="Conversation on ${esc(f.label)}">${list.map((c) => `
        <li class="thread__item thread__item--${c.kind}">
          <p class="thread__who">${esc(c.by || REVIEWER)} <span class="cmt__role">${c.role || "Reviewer"}</span> <span class="thread__when">${esc(c.at)}</span></p>
          <p class="thread__text">${esc(c.text)}</p>${attachHTML(c)}${originHTML(c)}
        </li>`).join("")}</ul>`;
  }
  const lastSentStage = () => { const st = state.log.stages.filter((x) => x.label === "Sent back for changes"); return st.length ? st[st.length - 1].id : null; };
  function acceptedGroupHTML(note) {
    const acc = state.fields.filter((f) => f.accepted);
    const xs = [...state.extra.filter((x) => x.accepted).map((x) => ({ id: x.id, label: field(x.of).label, original: null, value: x.value, change: "added" })),
      ...state.newAttrs.filter((x) => x.accepted).map((x) => ({ id: x.id, label: x.attr, original: x.current, value: x.value, change: "added" }))];
    const n = acc.length + xs.length;
    return `<section class="grp grp--accepted">
        <button type="button" class="grp__toggle" data-action="acc-toggle" aria-expanded="${state.accOpen}" aria-controls="acc-rows">${icon(state.accOpen ? "arrow_up_20" : "expand_more_20", 20)}Accepted (${n})</button>
        <p class="grp__help">${esc(note)}</p>
        <ul class="edit-rows edit-rows--muted" id="acc-rows" aria-label="Accepted changes" ${state.accOpen ? "" : "hidden"}>${[...acc, ...xs].map((f) => roRowHTML(f)).join("")}</ul>
      </section>`;
  }
  function reqRowHTML(f) {
    const ans = answerOf(f), inputId = `val-${f.id}`, fMsg = shownMsg(f);
    const deleted = f.change === "deleted", kept = deleted && f.value != null;
    const ctl = deleted
      ? `<span class="erow__ro-val">${kept ? esc(fmt(f.value)) : "—"}</span>`
      : f.options ? ddHTML(f.id, f.options, f.value, [], false)
      : `<input class="erow__input" id="${inputId}" data-action="edit" value="${esc(f.value == null ? "" : f.value)}" aria-describedby="msg-${f.id}" ${invalidAttrs(fMsg)}>`;
    const status = ans === "changed" ? `<span class="ans ans--done">${icon("done", 14)}Changed</span>`
      : ans === "replied" ? `<span class="ans ans--done">${icon("done", 14)}Replied</span>` : `<span class="ans">Not answered yet</span>`;
    const replying = state.replying === f.id, rk = `r-${f.id}`;
    return `<li class="erow erow--back" data-id="${f.id}">
        <div class="erow__content">
          <label class="erow__label" id="lbl-${f.id}" for="${inputId}">${esc(f.label)}</label>
          <span class="erow__old${deleted ? " erow__old--removed" : ""}"><span class="sr-only">Current value: </span>${esc(fmt(f.original))}</span>
          <span class="erow__arrow" aria-hidden="true">→</span>
          <span class="erow__field">${ctl}</span>
          <span class="erow__tools">${f.value !== f.sentValue ? `<button type="button" class="icon-btn" data-action="req-undo" aria-label="Undo your change to ${esc(f.label)}">${icon("undo", 20)}</button>` : ""}</span>
          <span class="erow__end">${TAG(f)}${status}</span>
        </div>
        ${deleted ? `<p class="erow__keep"><button type="button" class="link-btn" data-action="req-keep">${kept ? `Remove ${esc(f.label)} as first requested` : `Keep ${esc(fmt(f.original))} instead`}</button></p>` : ""}
        ${f.options || deleted ? "" : msgHTML(f.id, fMsg)}
        ${threadHTML(f, { requester: true })}
        ${replying ? `<div class="reason reason--reply" id="reply-${f.id}">
            <label class="reason__label" for="reply-input-${f.id}">Reply to ${esc(REVIEWER)} about ${esc(f.label)}</label>
            <textarea class="reason__input" id="reply-input-${f.id}" data-reply="${f.id}" rows="2" placeholder="Explain your value, or what you changed">${esc(state.replyDrafts[f.id] || "")}</textarea>
            ${proofEditHTML(rk)}
            <div class="reason__foot"><p class="reason__hint">${REVIEWER} sees this next to the field when you resubmit.</p>
              <button type="button" class="text-btn" data-action="reply-cancel">Cancel</button>
              <button type="button" class="text-btn text-btn--primary" data-action="reply-send" ${(state.replyDrafts[f.id] || "").trim() ? "" : "disabled"}>Add reply</button></div>
          </div>` : `<p class="erow__reply-btn"><button type="button" class="link-btn" data-action="reply-open">${icon("mode_comment", 16)}Reply</button></p>`}
      </li>`;
  }
  function renderOpenView(view) {
    const back = returnedFields(), sent = state.log.stages[state.log.stages.length - 1];
    const answered = back.filter((f) => answerOf(f)).length;
    $("#review-title").textContent = view === "update" ? "Update DCR" : "Review DCR";
    $("#comment-form").hidden = false; $("#rail-closed").hidden = true;
    $("#review-actions").innerHTML = view === "update"
      ? `<button type="button" class="btn btn--primary${answered < back.length ? " is-blocked" : ""}" data-action="req-resubmit">Resubmit</button>`
      : `<span class="hist-status hist-status--${view === "rev-wait" ? "resubmitted" : "approved"}">${icon(view === "rev-wait" ? "send" : "review_dcr", 18)}${view === "rev-wait" ? `With ${esc(REQUESTER)}` : `With ${esc(REVIEWER)}`}</span>`;
    const banner = view === "update"
      ? `<section class="obanner" role="status"><p><strong>${esc(REVIEWER)}</strong> sent back ${back.length} ${back.length === 1 ? "field" : "fields"} on ${esc(fmtDay(sent.at))}. Change ${back.length === 1 ? "it" : "them"} or reply, then resubmit.</p><p class="obanner__count">${answered} of ${back.length} answered</p></section>`
      : view === "rev-wait"
        ? `<section class="obanner obanner--wait" role="status"><p>Sent back to <strong>${esc(REQUESTER)}</strong> on ${esc(fmtDay(sent.at))} · waiting for changes. You can't change this request until it's resubmitted.</p></section>`
        : `<section class="obanner obanner--wait" role="status"><p>With <strong>${esc(REVIEWER)}</strong> for review. You can comment, but you can't change it until it comes back to you.</p></section>`;
    const open = state.fields.filter((f) => !f.accepted && !f.done);
    const group = view === "update"
      ? `<h4 class="grp__title">Sent back to you (${back.length})</h4><p class="grp__help">Change the value, or reply with an explanation or proof.</p>
         <ul class="edit-rows" aria-label="Fields sent back to you">${back.map(reqRowHTML).join("")}</ul>`
      : view === "rev-wait"
        ? `<h4 class="grp__title">Sent back (${back.length})</h4><p class="grp__help">Your comments and proof, as ${esc(REQUESTER)} sees them.</p>
           <ul class="edit-rows" aria-label="Fields sent back">${back.map((f) => roRowHTML(f, threadHTML(f))).join("")}</ul>`
        : `<h4 class="grp__title">${state.log.stages.length > 1 ? "Back with the reviewer" : "Your request"} (${open.length})</h4>
           <ul class="edit-rows" aria-label="Changes in review">${open.map((f) => roRowHTML(f, f.cameBack ? threadHTML(f, { lastOnly: true }) : "")).join("")}</ul>`;
    $("#review-main").innerHTML = `
      ${banner}
      <div class="org">
        <span class="avatar avatar--entity" aria-hidden="true">${esc(dcr.entityInitials)}</span>
        <span class="org__names"><span class="org__name">${esc(dcr.entityName)}</span></span>
        <span class="type-badge">${esc(dcr.entityType)}</span>
        <span class="org__id">DCR ID: ${esc(dcr.dcrId)} · Created by ${esc(REQUESTER)}</span>
      </div>
      ${group}
      ${anyAccepted() ? acceptedGroupHTML(view === "update" ? "These were accepted. To change one, create a new request after this one is approved." : "Applied when the DCR is approved.") : ""}`;
    renderRail();
  }
  const originHTML = (c) => c.origin === "ai" ? `<p class="cmt__origin">${icon("ai", 12)}AI draft · sent as is</p>`
    : c.origin === "ai-edited" ? `<p class="cmt__origin">${icon("ai", 12)}AI draft · edited by the reviewer</p>` : "";
  function renderRail() {
    $("#rail-title").textContent = `Comments (${state.comments.length})`;
    const multi = state.log.stages.length > 1;
    $("#rail-list").innerHTML = state.comments.map((c) => {
      const f = c.fieldId && field(c.fieldId);
      const cls = c.kind === "rejection" || c.kind === "request" ? " cmt--rejection" : c.kind === "reply" ? " cmt--reply" : "";
      const what = c.kind === "reply" ? "Reply" : c.kind === "rejection" ? (multi ? "Sent back" : "Rejected") : "Note";
      const link = f
        ? `<button type="button" class="cmt__field" data-action="goto-row" data-field="${f.id}">${what} · ${esc(f.label)}</button>`
        : c.kind === "request" ? `<p class="cmt__field">Rejected the request</p>` : "";
      return `
        <li class="cmt${cls}" id="cmt-${c.id}" ${f ? `data-field="${f.id}"` : ""} tabindex="-1">
          <span class="cmt__avatar"><span>${icon("person", 14)}</span></span>
          <div class="cmt__body">
            <p class="cmt__who">${esc(c.by || REVIEWER)} <span class="cmt__role">${c.role || "Reviewer"}</span></p>
            <p class="cmt__when">${esc(c.at)}</p>
            ${link}
            <p class="cmt__text">${esc(c.text)}</p>${attachHTML(c)}${originHTML(c)}
            ${c.resolvedIn ? `<p class="cmt__resolved">${icon("done", 14)}Resolved · the value changed</p>` : ""}
          </div>
        </li>`;
    }).join("");
    $("#composer-attach").innerHTML = $("#comment-form").hidden ? "" : composerHTML();
    syncComposer();
  }
  let reviewOpener = null, reviewOpenerSel = null;
  function openReview(fallbackSel) {
    if (state.resolved && !state.viewing) state.viewing = dcr.dcrId; // only a closed DCR opens as View DCR
    reviewOpener = document.activeElement;
    reviewOpenerSel = typeof fallbackSel === "string" ? fallbackSel
      : reviewOpener && reviewOpener.dataset && reviewOpener.dataset.action ? `[data-action="${reviewOpener.dataset.action}"]` : null;
    const ch = draftChanges().length;
    state.draftBanner = !state.viewing && !state.resolved && viewMode() === "review" && state.log.stages.length === 1 && ch && state.draft.savedAt ? { n: ch, at: state.draft.savedAt } : null;
    renderReview();
    review.showModal();
    paintDraftStatus();
    $("#close-review").focus();
    if (state.draftBanner) announce(`Draft restored, ${ch} ${ch === 1 ? "decision" : "decisions"} from ${draftWhen(state.draft.savedAt)}.`);
  }
  function closeReview() {
    if (review.open) review.close();
  }
  review.addEventListener("close", () => {
    trackDraft(); flushDraft();
    state.viewing = null; state.histOpen = new Set(); state.rejecting = null; state.draftBanner = null; paintDraftStatus();
    $("#review-title").textContent = "Review DCR"; $("#comment-form").hidden = false; $("#rail-closed").hidden = true;
    renderPanel(); renderInbox(); renderWorkflow();
    // Return focus to whatever opened the dialog (re-rendered buttons are found again by selector)
    const back = reviewOpener && document.contains(reviewOpener) && !reviewOpener.closest("[hidden]") ? reviewOpener
      : reviewOpenerSel ? document.querySelector(`.view:not([hidden]) ${reviewOpenerSel}`) : null;
    reviewOpener = reviewOpenerSel = null;
    if (back) back.focus();
  });


  // ---------- View DCR: history of a decided DCR ----------
  // Same overlay as Review DCR, read-only. Shows original → final values; each field expands to the
  // rounds it went through (who, when, what value) with the comments of that round in the right rail.
  const STEP = {
    proposed:    { label: "Proposed",            cls: "info" },
    rejected:    { label: "Sent back",           cls: "error" },
    updated:     { label: "Updated by reviewer", cls: "warning" },
    resubmitted: { label: "Resubmitted",         cls: "info" },
    approved:    { label: "Approved",            cls: "success" },
    returned:    { label: "Returned to requester", cls: "error" },
    accepted:    { label: "Accepted",            cls: "success" },
    notapplied:  { label: "Not applied",         cls: "error" },
    added:       { label: "Added by reviewer",   cls: "warning" },
  };
  const OUTCOME = { approved: "Approved", resubmitted: "Sent back", rejected: "Rejected" };
  // History of the DCR reviewed in this prototype, built from what the reviewer did
  function ownHistory() {
    const r = state.resolved, stages = state.log.stages, lastSid = stages[stages.length - 1].id;
    const cm = state.comments.map((c) => ({ id: `o${c.id}`, stage: c.stage || lastSid, field: c.fieldId, by: c.by || REVIEWER, role: c.role || "Reviewer", at: c.at,
      kind: c.kind === "rejection" || c.kind === "request" ? "rejection" : c.kind === "reply" ? "reply" : "note", text: c.text, origin: c.origin, attachments: c.attachments, resolvedIn: c.resolvedIn }));
    const fields = state.fields.filter((f) => !f.done).map((f) => {
      const steps = [{ stage: "s1", kind: "proposed", value: f.proposed }, ...(state.log.steps[f.id] || [])];
      const notApplied = r.kind === "rejected";
      return { id: f.id, label: f.label, change: f.change, original: f.original, final: notApplied ? f.original : f.value,
        result: notApplied ? "notapplied" : "applied", reviewerUpdated: steps.some((x) => x.kind === "updated"), override: f.override || false, steps };
    });
    const added = [
      ...state.extra.filter((x) => x.value).map((x) => ({ id: x.id, label: field(x.of).label, value: x.value, original: null })),
      ...state.newAttrs.filter(newAttrChanged).map((x) => ({ id: x.id, label: x.attr, value: x.value, original: x.current })),
    ].map((x) => ({ id: x.id, label: x.label, change: "reviewer", original: x.original, final: r.kind === "rejected" ? x.original : x.value,
      result: r.kind === "rejected" ? "notapplied" : "applied", reviewerUpdated: true, steps: [{ stage: "s2", kind: r.kind === "rejected" ? "notapplied" : "added", value: x.value }] }));
    if (!fields.length && !added.length) return null;
    return { dcrId: dcr.dcrId, entity: { name: dcr.entityName, initials: dcr.entityInitials, type: dcr.entityType, id: dcr.entityId },
      createdBy: dcr.createdBy, createdOn: dcr.createdOn, outcome: r.kind,
      stages: stages.map((x) => ({ ...x })), fields: [...fields, ...added], comments: cm };
  }
  function historyFor(id) {
    if (id === dcr.dcrId) return ownHistory();
    const h = window.DEMO.history[id];
    return { dcrId: id, entity: { name: profile.entityName, initials: dcr.entityInitials, type: dcr.entityType, id: profile.entityId }, ...h };
  }
  const stageOf = (h, sid) => h.stages.find((x) => x.id === sid);
  // Steps are shown by what happened, not by number
  const stageIcon = (label) => /approved/i.test(label) ? "done" : /reject/i.test(label) ? "close_24" : /back|resubmission/i.test(label) ? "undo" : "send";
  const stageShort = (label) => /sent back|resubmission/i.test(label) ? "Sent back" : label;
  function cmtBtn(ids, label) {
    if (!ids || !ids.length) return "";
    return `<button type="button" class="hist-cmt" data-action="hist-cmt" data-ids="${ids.join(",")}" aria-label="${ids.length} ${ids.length === 1 ? "comment" : "comments"} ${esc(label)}. Show in Comments">${icon("mode_comment", 16)}<span>${ids.length}</span></button>`;
  }
  function renderHistory(h) {
    // Rejected = turned down in its first review: no rounds to show, only what was asked for and why
    if (h.outcome === "rejected") return renderRejected(h);
    const decided = h.stages[h.stages.length - 1];
    const applied = h.fields.filter((f) => f.result === "applied").length;
    const byReviewer = h.fields.filter((f) => f.reviewerUpdated).length;
    const sentBack = h.fields.filter((f) => f.steps.some((x) => x.kind === "rejected" || x.kind === "returned")).length;
    $("#review-actions").innerHTML = `<span class="hist-status hist-status--${h.outcome}">${icon(h.outcome === "approved" ? "done" : h.outcome === "rejected" ? "close_24" : "send", 18)}${OUTCOME[h.outcome]}</span>`;
    const tagFor = (f) => f.result === "returned" ? `<span class="tag tag--deleted">Returned</span>`
      : f.result === "notapplied" ? `<span class="tag tag--deleted">Not applied</span>`
      : f.change === "reviewer" ? `<span class="tag tag--updated">Added by reviewer</span>`
      : f.reviewerUpdated ? `<span class="tag tag--updated">Updated</span>` : `<span class="tag tag--${f.change}">${CHANGE_LABEL[f.change]}</span>`;
    const rows = h.fields.map((f) => {
      const open = state.histOpen.has(f.id);
      const ids = f.steps.flatMap((x) => x.comments || []);
      return `
      <li class="hrow${open ? " is-open" : ""}" data-hfield="${f.id}">
        <div class="hrow__grid">
          <span class="erow__label" id="hlbl-${f.id}">${esc(f.label)}</span>
          <span class="erow__old"><span class="sr-only">Original value: </span>${esc(fmt(f.original))}</span>
          <span class="erow__arrow" aria-hidden="true">→</span>
          <span class="hrow__final"><span class="sr-only">Final value: </span>${esc(fmt(f.final))}</span>
          <span class="hrow__tag">${tagFor(f)}</span>
          <span class="hrow__cmts">${cmtBtn(ids, `on ${f.label}`)}</span>
          <button type="button" class="hist-toggle" data-action="hist-toggle" aria-expanded="${open}" aria-controls="hist-${f.id}">
            <span class="sr-only">History of ${esc(f.label)}: </span><span>${f.steps.length} ${f.steps.length === 1 ? "step" : "steps"}</span>${icon(open ? "arrow_up_20" : "expand_more_20", 20)}</button>
        </div>
        ${f.override ? `<p class="hrow__note">${icon("error_outline", 16)}<span>${h.outcome === "approved" ? "Approved" : "Applied"}${f.override === "warned" ? " after warning" : ""} · signal was Needs review</span></p>` : ""}
        <ol class="hist" id="hist-${f.id}" aria-label="${esc(f.label)} history" ${open ? "" : "hidden"}>
          ${f.steps.map((x, si) => { const st = stageOf(h, x.stage), k = STEP[x.kind];
            const prev = si > 0 ? f.steps[si - 1].value : null;
            const val = prev != null && prev !== x.value
              ? `<span class="hist__prev"><span class="sr-only">changed from </span>${esc(fmt(prev))}</span><span class="hist__arrow" aria-hidden="true">→</span><span class="sr-only"> to </span>${esc(fmt(x.value))}`
              : esc(fmt(x.value));
            return `<li class="hist__step hist__step--${k.cls}" id="hstep-${f.id}-${x.stage}">
              <span class="hist__dot" aria-hidden="true"></span>
              <div class="hist__body">
                <p class="hist__head"><span class="hist__action">${k.label}</span><span class="hist__who">${esc(st.by)} · ${st.role}</span><span class="hist__when">${esc(st.at)}</span></p>
                <p class="hist__value"><span class="sr-only">Value: </span>${val}</p>
                ${x.signal ? `<p class="hist__signal">Signal at decision: ${CONF[x.signal].label}${x.override ? ` · ${st.label === "Sent back for changes" ? "accepted" : "applied"} by the reviewer${x.override === "warned" ? " after a warning" : ""}` : ""}</p>` : ""}
              </div>
              ${cmtBtn(x.comments, `on ${f.label}, ${k.label.toLowerCase()} ${st.at}`)}
            </li>`; }).join("")}
        </ol>
      </li>`; }).join("");
    $("#review-main").innerHTML = `
      <div class="org">
        <span class="avatar avatar--entity" aria-hidden="true">${esc(h.entity.initials)}</span>
        <span class="org__name">${esc(h.entity.name)}</span>
        <span class="type-badge">${esc(h.entity.type)}</span>
        <span class="org__id">Entity ID: ${esc(h.entity.id)}</span>
        <button type="button" class="icon-btn org__toggle" data-action="toggle-org" aria-expanded="${state.orgOpen}" aria-controls="req-summary" aria-label="${state.orgOpen ? "Hide" : "Show"} request summary">${icon("keyboard_arrow_up", 24)}</button>
      </div>
      <div class="req-summary" id="req-summary" ${state.orgOpen ? "" : "hidden"}>
        <p class="req-summary__id"><strong>DCR ID: ${esc(h.dcrId)}</strong><span>Created by ${esc(h.createdBy)}  ·  ${esc(h.createdOn)}  ·  ${OUTCOME[h.outcome]} by ${esc(decided.by)} on ${esc(decided.at)}</span></p>
        <p class="tally tally--added"><span class="tally__n">${applied}</span><span class="tally__l">Applied</span></p>
        <p class="tally tally--updated"><span class="tally__n">${byReviewer}</span><span class="tally__l">By reviewer</span></p>
        <p class="tally tally--deleted"><span class="tally__n">${sentBack}</span><span class="tally__l">Sent back</span></p>
        <p class="tally tally--rejected"><span class="tally__n">${h.comments.length}</span><span class="tally__l">Comments</span></p>
      </div>
      <h3 class="sc__title">Steps</h3>
      <ol class="hstages" aria-label="Steps of this DCR, in order">
        ${h.stages.map((st, i) => { const ids = h.comments.filter((c) => c.stage === st.id).map((c) => c.id);
          return `<li class="hstage hstage--${/approved/i.test(st.label) ? "success" : /back|reject|resubmission/i.test(st.label) && st.role === "Reviewer" ? "error" : "info"}">
            <span class="hstage__n" aria-hidden="true">${icon(stageIcon(st.label), 14)}</span>
            <div class="hstage__body"><p class="hstage__label">${esc(st.label)}</p><p class="hstage__meta">${esc(st.by)}</p><p class="hstage__meta">${st.role} · ${esc(st.at)}</p>
              ${cmtBtn(ids, `at ${st.label.toLowerCase()}, ${st.at}`)}</div>
          </li>`; }).join("")}
      </ol>
      <div class="hist-head">
        <h3 class="sc__title">Final changes</h3>
        <button type="button" class="link-btn" data-action="hist-all" aria-controls="hist-rows">${state.histOpen.size === h.fields.length ? "Collapse all" : "Expand all"}</button>
      </div>
      <div class="ai-summary hist-cols" aria-hidden="true"><span>Attribute</span><span>Original</span><span></span><span>Final value</span><span>Change</span><span>Comments</span><span>History</span></div>
      <ul class="edit-rows hist-rows" id="hist-rows" aria-label="Final changes">${rows}</ul>`;
    // Comments rail: every round's comments, linked back to the field and round
    $("#rail-title").textContent = `Comments (${h.comments.length})`;
    $("#rail-list").innerHTML = h.comments.map((c) => {
      const f = c.field && h.fields.find((x) => x.id === c.field), st = stageOf(h, c.stage);
      const cls = c.kind === "rejection" ? " cmt--rejection" : c.kind === "approval" ? " cmt--approval" : "";
      return `
        <li class="cmt${cls}" id="cmt-${c.id}" tabindex="-1" data-stage="${c.stage}">
          <span class="cmt__avatar"><span>${icon("person", 14)}</span></span>
          <div class="cmt__body">
            <p class="cmt__who">${esc(c.by)} <span class="cmt__role">${c.role || st.role}</span></p>
            <p class="cmt__when">${esc(c.at)}</p>
            ${f ? `<button type="button" class="cmt__field cmt__field--hist" data-action="hist-goto" data-field="${f.id}" data-stage="${c.stage}">${esc(stageShort(st.label))} · ${esc(f.label)}</button>`
                : `<p class="cmt__field cmt__field--hist">${esc(st.label)}</p>`}
            <p class="cmt__text">${esc(c.text)}</p>${attachHTML(c)}${originHTML(c)}
            ${c.resolvedIn ? `<p class="cmt__resolved">${icon("done", 14)}Resolved · the value changed</p>` : ""}
          </div>
        </li>`;
    }).join("");
  }
  function renderRejected(h) {
    const decided = h.stages[h.stages.length - 1];
    $("#review-actions").innerHTML = `<span class="hist-status hist-status--rejected">${icon("close_24", 18)}Rejected</span>`;
    const rows = h.fields.map((f) => {
      const ids = f.steps.flatMap((x) => x.comments || []);
      const requested = f.steps[0].value;
      return `
      <li class="hrow" data-hfield="${f.id}">
        <div class="hrow__grid hrow__grid--simple">
          <span class="erow__label">${esc(f.label)}</span>
          <span class="erow__old"><span class="sr-only">Original value: </span>${esc(fmt(f.original))}</span>
          <span class="erow__arrow" aria-hidden="true">→</span>
          <span class="hrow__final hrow__final--rejected"><span class="sr-only">Requested value, not applied: </span>${esc(fmt(requested))}</span>
          <span class="hrow__tag"><span class="tag tag--deleted">Not applied</span></span>
          <span class="hrow__cmts">${cmtBtn(ids, `on ${f.label}`)}</span>
        </div>
      </li>`; }).join("");
    $("#review-main").innerHTML = `
      <div class="org">
        <span class="avatar avatar--entity" aria-hidden="true">${esc(h.entity.initials)}</span>
        <span class="org__name">${esc(h.entity.name)}</span>
        <span class="type-badge">${esc(h.entity.type)}</span>
        <span class="org__id">Entity ID: ${esc(h.entity.id)}</span>
        <button type="button" class="icon-btn org__toggle" data-action="toggle-org" aria-expanded="${state.orgOpen}" aria-controls="req-summary" aria-label="${state.orgOpen ? "Hide" : "Show"} request summary">${icon("keyboard_arrow_up", 24)}</button>
      </div>
      <div class="req-summary" id="req-summary" ${state.orgOpen ? "" : "hidden"}>
        <p class="req-summary__id"><strong>DCR ID: ${esc(h.dcrId)}</strong><span>Created by ${esc(h.createdBy)}  ·  ${esc(h.createdOn)}  ·  Rejected by ${esc(decided.by)} on ${esc(decided.at)}</span></p>
        <p class="tally tally--edited"><span class="tally__n">${h.fields.length}</span><span class="tally__l">Requested</span></p>
        <p class="tally tally--deleted"><span class="tally__n">${h.fields.length}</span><span class="tally__l">Not applied</span></p>
        <p class="tally tally--rejected"><span class="tally__n">${h.comments.length}</span><span class="tally__l">Comments</span></p>
      </div>
      <h3 class="sc__title">Requested changes</h3>
      <div class="ai-summary hist-cols hist-cols--simple" aria-hidden="true"><span>Attribute</span><span>Original</span><span></span><span>Requested value</span><span>Change</span><span>Comments</span></div>
      <ul class="edit-rows hist-rows" id="hist-rows" aria-label="Requested changes, none applied">${rows}</ul>
      <p class="hist-note">${icon("error_outline", 16)}<span>Nothing in this request was applied. The profile keeps the original values.</span></p>`;
    $("#rail-title").textContent = `Comments (${h.comments.length})`;
    $("#rail-list").innerHTML = h.comments.map((c) => {
      const st = stageOf(h, c.stage), f = c.field && h.fields.find((x) => x.id === c.field);
      return `
        <li class="cmt cmt--rejection" id="cmt-${c.id}" tabindex="-1">
          <span class="cmt__avatar"><span>${icon("person", 14)}</span></span>
          <div class="cmt__body">
            <p class="cmt__who">${esc(c.by)} <span class="cmt__role">${c.role || st.role}</span></p>
            <p class="cmt__when">${esc(c.at)}</p>
            <p class="cmt__field">${f ? `Rejected · ${esc(f.label)}` : "Rejected the request"}</p>
            <p class="cmt__text">${esc(c.text)}</p>${attachHTML(c)}${originHTML(c)}
            ${c.resolvedIn ? `<p class="cmt__resolved">${icon("done", 14)}Resolved · the value changed</p>` : ""}
          </div>
        </li>`;
    }).join("");
  }
  function showComments(ids) {
    const els = ids.map((id) => $(`#cmt-${id}`)).filter(Boolean);
    $("#rail-list").querySelectorAll(".cmt.is-current").forEach((x) => x.classList.remove("is-current"));
    els.forEach((el) => { el.classList.add("is-current"); flash(el); });
    if (els[0]) { scrollWithin($("#rail-list"), els[0]); els[0].focus({ preventScroll: true }); }
    announce(`${els.length} ${els.length === 1 ? "comment" : "comments"} highlighted in Comments.`);
  }

  // ---------- Mandatory comment dialog ----------
  const cdlg = $("#comment-dialog");
  const cinput = $("#comment-dlg-input");
  function askComment(pending, context) {
    state.pending = pending;
    cinput.value = "";
    $("#comment-dlg-done").disabled = true;
    $("#comment-dlg-context").textContent = context;
    cdlg.showModal();
    cinput.focus();
  }
  cinput.addEventListener("input", () => { $("#comment-dlg-done").disabled = !cinput.value.trim(); });
  $("#comment-dlg-cancel").addEventListener("click", () => cdlg.close("cancel"));
  $("#comment-dlg-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = cinput.value.trim();
    if (!text) return;
    cdlg.close("done");
    applyComment(text);
  });
  cdlg.addEventListener("close", () => {
    if (cdlg.returnValue !== "done") {
      const p = state.pending; state.pending = null;
      if (p && p.kind === "field") review.querySelector(`.erow[data-id="${p.id}"] [data-action="reject-field"]`)?.focus();
    }
    cdlg.returnValue = "";
  });

  function applyComment(text) {
    const p = state.pending; state.pending = null;
    if (!p) return;
    if (p.kind === "field") {
      const f = field(p.id);
      f.status = "rejected";
      const attachments = state.pendingProof || []; state.pendingProof = null;
      state.comments.push({ id: ++state.seq, fieldId: f.id, kind: "rejection", text, at: now(), origin: p.origin || "reviewer", attachments });
      renderReview();
      const row = review.querySelector(`.erow[data-id="${f.id}"]`);
      const card = $(`#cmt-${state.seq}`);
      scrollWithin($("#rail-list"), card); flash(row); flash(card);
      row.querySelector('[data-action="unreject"]')?.focus({ preventScroll: true });
      announce(`${f.label} rejected. Your comment is in the Comments panel. ${tally().rejected} rejected.${tally().rejected === 1 ? " Approve is now Resubmit, and Reject is unavailable." : ""}`);
    } else {
      state.comments.push({ id: ++state.seq, fieldId: null, kind: "request", text, at: now() });
      resolve("rejected");
    }
  }

  // ---------- Confirm undo rejection ----------
  // Removing a rejection also deletes its comment, so the reviewer confirms first.
  const udlg = $("#unreject-dialog");
  let unrejectId = null;
  document.querySelectorAll(".confirm-dlg__icon").forEach((el) => (el.innerHTML = icon("error_outline", 24)));

  // ---------- Generic confirm (P6 Discard, I4 Delete) ----------
  const xdlg = $("#confirm-dialog");
  let xResolve = null, xReturn = null, xLastValue = "";
  function confirmDialog({ title, text, ok, cancel, list }) {
    $("#confirm-title").textContent = title;
    $("#confirm-desc").textContent = text;
    $("#confirm-list").innerHTML = (list || []).map((li) => `<li>${li}</li>`).join("");
    $("#confirm-list").hidden = !(list && list.length);
    $("#confirm-ok").textContent = ok;
    $("#confirm-cancel").textContent = cancel;
    xReturn = document.activeElement;
    xdlg.returnValue = "";
    xdlg.showModal();
    $("#confirm-cancel").focus(); // safe default
    return new Promise((resolve) => { xResolve = resolve; });
  }
  $("#confirm-cancel").addEventListener("click", () => xdlg.close("cancel"));
  $("#confirm-form").addEventListener("submit", (e) => { e.preventDefault(); xdlg.close("ok"); });
  xdlg.addEventListener("close", () => {
    const ok = xdlg.returnValue === "ok", done = xResolve, back = xReturn;
    xLastValue = xdlg.returnValue;
    xResolve = xReturn = null;
    if (!ok && back && document.contains(back)) back.focus();
    if (done) done(ok);
  });
  function askUnreject(id) {
    const f = field(id);
    const cs = state.comments.filter((c) => c.fieldId === id && c.kind === "rejection");
    unrejectId = id;
    $("#unreject-title").textContent = `Remove rejection of ${f.label}?`;
    $("#unreject-desc").textContent = cs.length
      ? `${f.label} has a rejection comment. Removing the rejection also deletes ${cs.length === 1 ? "this comment" : `these ${cs.length} comments`} from the Comments panel.`
      : `${f.label} will go back to pending.`;
    $("#unreject-quote").innerHTML = cs.map((c) => `<p>${esc(c.text)}</p>`).join("");
    $(".confirm-dlg__quote").hidden = !cs.length;
    $("#unreject-quote-label").textContent = cs.length === 1 ? "Comment that will be deleted" : "Comments that will be deleted";
    udlg.returnValue = "";
    udlg.showModal();
    $("#unreject-cancel").focus(); // safe default: Enter / Esc keep the rejection
    linkRow(id, true);
  }
  $("#unreject-cancel").addEventListener("click", () => udlg.close("cancel"));
  $("#unreject-form").addEventListener("submit", (e) => { e.preventDefault(); udlg.close("confirm"); });
  udlg.addEventListener("close", () => {
    const id = unrejectId; unrejectId = null;
    if (!id) return;
    linkRow(id, false);
    const f = field(id);
    if (udlg.returnValue !== "confirm") {
      review.querySelector(`.erow[data-id="${id}"] [data-action="unreject"]`)?.focus();
      return;
    }
    const before = state.comments.length;
    f.status = "pending";
    state.comments = state.comments.filter((c) => !(c.fieldId === id && c.kind === "rejection"));
    const removed = before - state.comments.length;
    renderReview();
    review.querySelector(`.erow[data-id="${id}"] [data-action="reject-field"]`)?.focus();
    announce(`${f.label} rejection removed${removed ? ` and ${removed === 1 ? "its comment was" : `${removed} comments were`} deleted` : ""}. ${tally().rejected} rejected.${tally().rejected ? "" : " Reject and Approve are available again."}`);
  });

  // ---------- Resolve ----------
  // ---------- Two-way flow: stages, send back, resubmit ----------
  // Nothing is applied until the DCR is approved. A send-back accepts the fields that weren't rejected;
  // they wait, locked, and are applied with everything else at the final Approve (approval is at DCR level).
  function closeStage(label, role, by) {
    const id = `s${state.log.stages.length + 1}`;
    state.log.stages.push({ id, label, by, role, at: now() });
    state.comments.forEach((c) => { if (!c.stage) c.stage = id; });
    return id;
  }
  const pushStep = (f, step) => (state.log.steps[f.id] = state.log.steps[f.id] || []).push(step);
  const lastValue = (f) => { const st = state.log.steps[f.id]; return st && st.length ? st[st.length - 1].value : f.proposed; };
  const stepComments = (fid, sid) => state.comments.filter((c) => c.fieldId === fid && c.stage === sid).map((c) => `o${c.id}`);
  function overrideList() {
    return state.fields.filter((f) => !f.done && !f.accepted && f.status !== "rejected" && f.confidence === "review").map((f) => f.id);
  }
  function sendBack() {
    const ov = overrideList(), warned = !!state.warned && ov.length > 0;
    clearTimeout(saveTimer); saveTimer = null; store.clear(); state.draft = { savedAt: null, sig: "", status: "idle" };
    const sid = closeStage("Sent back for changes", "Reviewer", REVIEWER);
    let back = 0, acc = 0;
    state.fields.forEach((f) => {
      if (f.done || f.accepted) return;
      if (f.status === "rejected") {
        back++; Object.assign(f, { returned: true, sentValue: f.value, cameBack: null });
        pushStep(f, { stage: sid, kind: "rejected", value: f.value, comments: stepComments(f.id, sid), signal: f.confidence });
      } else {
        acc++;
        const o = ov.includes(f.id) ? (warned ? "warned" : true) : false;
        pushStep(f, { stage: sid, kind: f.value !== lastValue(f) ? "updated" : "accepted", value: f.value, comments: stepComments(f.id, sid), signal: f.confidence, override: o });
        Object.assign(f, { accepted: true, cameBack: null }); if (o) f.override = o;
      }
    });
    state.extra.forEach((x) => { if (x.value) x.accepted = true; });
    state.newAttrs.forEach((x) => { if (newAttrChanged(x)) x.accepted = true; });
    Object.assign(state, { phase: "sentback", warned: false, rejecting: null, drafts: {}, draftMeta: {}, dcrInInbox: false, flagAt: null });
    state.selected.delete(0);
    reviewOpener = reviewOpenerSel = null;
    closeReview(); closePanel({ focus: false }); renderInbox(); renderWorkflow();
    const fl = (n) => `${n} ${n === 1 ? "field" : "fields"}`;
    flashToast("DCR sent back", `${dcr.entityName} · ${fl(back)} sent back to ${REQUESTER} with your comments · ${acc} accepted`, "resubmitted");
  }
  const answerOf = (f) => f.value !== f.sentValue ? "changed"
    : state.comments.some((c) => c.fieldId === f.id && !c.stage && c.kind === "reply") ? "replied" : null;
  const returnedFields = () => state.fields.filter((f) => f.returned);
  function resubmitAsRequester(btn) {
    const open = returnedFields().filter((f) => !answerOf(f));
    if (open.length) { showActionsNote(btn, `Answer ${open.length === 1 ? `${open[0].label}` : `${open.length} more fields`} first: change the value or reply.`); return; }
    const sid = closeStage("Resubmitted", "Requester", REQUESTER);
    returnedFields().forEach((f) => {
      pushStep(f, { stage: sid, kind: "resubmitted", value: f.value, comments: stepComments(f.id, sid) });
      Object.assign(f, { cameBack: f.value !== f.sentValue ? "changed" : "replied", cameBackStage: sid, resubValue: f.value, returned: false, status: "pending", whyOpen: false });
      recheck(f, { immediate: true }); // checked again: an earlier High never carries over
    });
    // a comment on a field whose value then changed is resolved in that round
    state.comments.forEach((c) => {
      const f = c.fieldId && field(c.fieldId);
      if (f && c.kind === "rejection" && !c.resolvedIn && f.cameBackStage === sid && f.cameBack === "changed") c.resolvedIn = sid;
    });
    Object.assign(state, { phase: "review", replying: null, replyDrafts: {}, dcrInInbox: true });
    reviewOpener = reviewOpenerSel = null;
    closeReview(); renderInbox(); renderWorkflow();
    flashToast("DCR resubmitted", `Resubmitted to ${REVIEWER}`, "approved");
  }
  function flashToast(title, text, kind) {
    $("#toast-title").textContent = title; $("#toast-text").textContent = text;
    toast.className = `toast toast--${kind}`; $("#toast-view").hidden = true; toast.hidden = false;
    announce(`${title}. ${text}`);
  }
  function resolve(kind) {
    if (kind === "resubmitted") { sendBack(); return; }
    const t = tally();
    const added = state.extra.filter((x) => x.value).length + state.newAttrs.filter(newAttrChanged).length; // the reviewer's own additions
    clearTimeout(saveTimer); saveTimer = null; store.clear(); state.draft = { savedAt: null, sig: "", status: "idle" };
    state.fields.forEach((f) => { f.signalAtDecision = f.confidence; });
    const overrides = kind === "rejected" ? [] : overrideList();
    const warned = !!state.warned && overrides.length > 0;
    const sid = closeStage(OUTCOME[kind], "Reviewer", REVIEWER);
    state.fields.forEach((f) => {
      if (f.done) return;
      const o = overrides.includes(f.id) ? (warned ? "warned" : true) : false; if (o) f.override = o;
      pushStep(f, kind === "rejected"
        ? { stage: sid, kind: "notapplied", value: f.value, comments: stepComments(f.id, sid) }
        : { stage: sid, kind: f.value !== lastValue(f) ? "updated" : "approved", value: f.value, comments: stepComments(f.id, sid), signal: f.accepted ? undefined : f.confidence, override: o });
    });
    state.resolved = { kind, applied: state.fields.filter((f) => !f.done).length - t.rejected + added, rejected: t.rejected, at: now(), overrides, warned };
    reviewOpener = reviewOpenerSel = null; // focus goes to the snack bar, not back to the opener
    state.dcrInInbox = false;
    state.selected.delete(0);
    closeReview();
    closePanel({ focus: false });
    renderInbox();
    renderWorkflow();
    $("#wf-list").scrollTop = 0; // the decided card (now shorter) stays in view
    showToast();
  }
  const toast = $("#toast");
  function showToast() {
    const r = state.resolved;
    const ch = (n) => `${n} ${n === 1 ? "change" : "changes"}`;
    const f = (n) => `${n} ${n === 1 ? "field" : "fields"}`;
    $("#toast-title").textContent = { approved: "DCR approved", resubmitted: "DCR sent for resubmission", rejected: "DCR rejected" }[r.kind];
    const ov = r.overrides && r.overrides.length ? ` · ${r.overrides.length} applied despite Needs review` : "";
    $("#toast-text").textContent = r.kind === "approved"
      ? `${state.merge ? MERGE.into.name : dcr.entityName} · ${ch(r.applied)} applied${ov}`
      : r.kind === "resubmitted"
        ? `${state.merge ? MERGE.into.name : dcr.entityName} · ${f(r.rejected)} returned to ${dcr.createdBy} with your comments, ${ch(r.applied)} applied${ov}`
        : `${state.merge ? MERGE.into.name : dcr.entityName} · returned to ${dcr.createdBy} with your comment`;
    toast.className = `toast toast--${r.kind}`;
    $("#toast-view").hidden = false;
    toast.hidden = false;
    announce(`${$("#toast-title").textContent}. ${$("#toast-text").textContent}`);
    $("#toast-view").focus();
  }

  // ---------- Comment ⇄ row linking ----------
  function scrollWithin(box, el) {
    if (!box || !el) return;
    const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.top < b.top) box.scrollTop -= b.top - r.top + 8;
    else if (r.bottom > b.bottom) box.scrollTop += r.bottom - b.bottom + 8;
  }
  function flash(el) {
    if (!el) return;
    el.classList.remove("is-flash"); void el.offsetWidth; el.classList.add("is-flash");
    setTimeout(() => el.classList.remove("is-flash"), 1600);
  }
  function linkRow(fid, on) {
    review.querySelectorAll(`.erow[data-id="${fid}"], .cmt[data-field="${fid}"]`).forEach((el) => el.classList.toggle("is-linked", on));
  }
  review.addEventListener("mouseover", (e) => {
    const card = e.target.closest(".cmt[data-field]"); if (card) linkRow(card.dataset.field, true);
    const pin = e.target.closest(".comment-pin"); if (pin) linkRow(pin.closest("[data-id]").dataset.id, true);
  });
  review.addEventListener("mouseout", (e) => {
    const card = e.target.closest(".cmt[data-field]"); if (card && !card.contains(e.relatedTarget)) linkRow(card.dataset.field, false);
    const pin = e.target.closest(".comment-pin"); if (pin && !pin.contains(e.relatedTarget)) linkRow(pin.closest("[data-id]").dataset.id, false);
  });
  review.addEventListener("focusin", (e) => { const c = e.target.closest(".cmt[data-field]"); if (c) linkRow(c.dataset.field, true); });
  review.addEventListener("focusout", (e) => { const c = e.target.closest(".cmt[data-field]"); if (c && !c.contains(e.relatedTarget)) linkRow(c.dataset.field, false); });

  // ---------- Dropdown (DS Field + DS Menu), select-only combobox ----------
  let dd = null; // { id, trigger, menu, opts, active }
  const CHEV = (up) => icon(up ? "arrow_drop_up" : "arrow_drop_down", 20);
  function ddOpen(trigger) {
    ddClose();
    const id = trigger.closest("[data-id]").dataset.id;
    const menu = $(`#lb-${id}`);
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    trigger.querySelector(".dd__chev").innerHTML = CHEV(true);
    const opts = [...menu.querySelectorAll("[role=option]")];
    dd = { id, trigger, menu, opts, active: -1 };
    const sel = opts.findIndex((o) => o.getAttribute("aria-selected") === "true");
    ddActive(sel >= 0 ? sel : Math.max(0, opts.findIndex((o) => o.getAttribute("aria-disabled") !== "true")));
    if ($("#wf-panel").contains(trigger)) scrollWithin($("#wf-list"), menu); // keep the whole menu in view inside the panel
  }
  function ddActive(i) {
    if (!dd) return;
    i = Math.max(0, Math.min(dd.opts.length - 1, i));
    dd.opts.forEach((o, j) => o.classList.toggle("is-active", j === i));
    dd.active = i;
    dd.trigger.setAttribute("aria-activedescendant", dd.opts[i].id);
    // keep the active option visible inside the menu only (never scroll the page)
    const o = dd.opts[i], m = dd.menu;
    if (o.offsetTop < m.scrollTop) m.scrollTop = o.offsetTop;
    else if (o.offsetTop + o.offsetHeight > m.scrollTop + m.clientHeight) m.scrollTop = o.offsetTop + o.offsetHeight - m.clientHeight;
  }
  function ddClose(focus) {
    if (!dd) return;
    const t = dd.trigger;
    dd.menu.hidden = true;
    t.setAttribute("aria-expanded", "false");
    t.removeAttribute("aria-activedescendant");
    t.querySelector(".dd__chev").innerHTML = CHEV(false);
    dd = null;
    if (focus) t.focus();
  }
  function ddPick(i) {
    const { id, opts } = dd;
    if (opts[i].getAttribute("aria-disabled") === "true") {
      announce(id === "mode" ? `${opts[i].dataset.label} isn't part of this prototype.`
        : id.startsWith("wff-") ? `There are no ${opts[i].dataset.label} workflows on this profile yet.`
        : id.startsWith("sg-") ? `${opts[i].dataset.value} is already a value of this attribute.`
        : `${opts[i].dataset.value} is already in this request.`);
      return;
    }
    const v = opts[i].dataset.value;
    ddClose();
    if (id === "mode") { requestMode(v); return; }
    if (id.startsWith("sg-")) {
      const r = sgRow(id.slice(3));
      if (r && v !== r.value) { r.value = v; renderGrid(); announce(`${r.label} set to ${v}.`); }
      $(`#val-${id}`).focus();
      return;
    }
    if (id === "__addattr") { addAttribute(v); return; }
    if (id.startsWith("wff-")) {
      state.wfDraft[id.slice(4)] = v; renderFilterForm();
      $(`#val-${id}`).focus();
      return;
    }
    if (id === "wf-priority" || id === "wf-assignee") {
      const k = id === "wf-priority" ? "priority" : "assignedTo";
      if (v !== state.wfForm[k]) { state.wfForm[k] = v; renderWorkflow(); announce(k === "priority" ? `Priority set to ${v}.` : `Assigned to ${v}.`); }
      $(`#val-${id}`).focus();
      return;
    }
    const it = item(id), target = it.isExtra ? it.ref : it;
    if (v !== target.value) { target.value = v; if (!it.isExtra) recheck(target); renderReview(); announce(`${it.label} set to ${v}.${target.checking ? " Checking the signal again." : ""}`); }
    $(`#val-${id}`).focus();
  }
  const ddRoots = [review, $("#wf-panel"), $("#profile-main")];
  // Clicking a menu item must not take focus away from its combobox (keeps Esc / arrows working)
  document.addEventListener("mousedown", (e) => { if (e.target.closest(".dd__item")) e.preventDefault(); });
  document.addEventListener("click", (e) => { if (dd && !dd.trigger.contains(e.target) && !dd.menu.contains(e.target)) ddClose(); });
  ddRoots.forEach((root) => root.addEventListener("click", (e) => {
    const trig = e.target.closest(".dd__trigger");
    const item = e.target.closest(".dd__item");
    if (item && dd) { ddPick(dd.opts.indexOf(item)); return; }
    if (trig) { dd && dd.trigger === trig ? ddClose(true) : ddOpen(trig); return; }
    if (dd && !e.target.closest(".dd__menu")) ddClose();
  }));
  ddRoots.forEach((root) => root.addEventListener("mousemove", (e) => {
    const item = e.target.closest(".dd__item");
    if (item && dd) { dd.menu.classList.remove("is-kbd"); if (dd.opts.indexOf(item) !== dd.active) ddActive(dd.opts.indexOf(item)); }
  }));
  ddRoots.forEach((root) => root.addEventListener("keydown", (e) => {
    const trig = e.target.closest(".dd__trigger");
    if (!trig) return;
    const open = dd && dd.trigger === trig;
    const k = e.key;
    if (open) dd.menu.classList.add("is-kbd");
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(k)) { e.preventDefault(); ddOpen(trig); dd.menu.classList.add("is-kbd"); }
      return;
    }
    if (k === "ArrowDown") { e.preventDefault(); ddActive(dd.active + 1); }
    else if (k === "ArrowUp") { e.preventDefault(); ddActive(dd.active - 1); }
    else if (k === "Home" || k === "PageUp") { e.preventDefault(); ddActive(0); }
    else if (k === "End" || k === "PageDown") { e.preventDefault(); ddActive(dd.opts.length - 1); }
    else if (k === "Enter" || k === " ") { e.preventDefault(); ddPick(dd.active); }
    else if (k === "Escape") { e.preventDefault(); e.stopPropagation(); ddClose(true); } // close the menu, not the dialog
    else if (k === "Tab") ddClose();
    else if (k.length === 1 && /\S/.test(k)) {
      const start = dd.active + 1, n = dd.opts.length;
      for (let j = 0; j < n; j++) { const o = dd.opts[(start + j) % n]; if (o.textContent.trim().toLowerCase().startsWith(k.toLowerCase())) { ddActive((start + j) % n); break; } }
    }
  }));



  // ---------- Date picker (Workflow "Due date") ----------
  // Build DS has no date picker, so it is composed from DS parts: Field (trigger), Menu surface
  // (popover), icon buttons (month nav) and Menu item states (days). Keyboard follows the
  // WAI-ARIA date picker dialog pattern: arrows move by day/week, PageUp/PageDown by month
  // (Shift = year), Home/End to the week's start/end, Enter/Space picks, Esc closes.
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const DOW = [["Mo", "Monday"], ["Tu", "Tuesday"], ["We", "Wednesday"], ["Th", "Thursday"], ["Fr", "Friday"], ["Sa", "Saturday"], ["Su", "Sunday"]];
  const parseDMY = (t) => { const [d, m, y] = t.split("/").map(Number); return new Date(y, m - 1, d); };
  const fmtDMY = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const sameDay = (a, b) => a && b && iso(a) === iso(b);
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const addMonths = (d, n) => { const t = new Date(d.getFullYear(), d.getMonth() + n, 1); const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate(); return new Date(t.getFullYear(), t.getMonth(), Math.min(d.getDate(), last)); };
  const longDate = (d) => `${DOW[(d.getDay() + 6) % 7][1]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  let dp = null; // { pop, trigger, focus: Date }
  const wfEl = $("#wf-panel");
  function dpRender() {
    const sel = dp.sel || parseDMY(state.wfForm.dueDate), today = new Date(), f = dp.focus;
    const first = new Date(f.getFullYear(), f.getMonth(), 1);
    const start = addDays(first, -((first.getDay() + 6) % 7));
    let rows = "";
    for (let w = 0; w < 6; w++) {
      rows += "<tr>";
      for (let i = 0; i < 7; i++) {
        const d = addDays(start, w * 7 + i), out = d.getMonth() !== f.getMonth();
        rows += `<td role="gridcell" class="dp__day${out ? " is-out" : ""}${sameDay(d, today) ? " is-today" : ""}" data-date="${iso(d)}"
          tabindex="${sameDay(d, f) ? 0 : -1}" aria-selected="${sameDay(d, sel)}" ${sameDay(d, today) ? 'aria-current="date"' : ""} aria-label="${longDate(d)}">${d.getDate()}</td>`;
      }
      rows += "</tr>";
    }
    dp.pop.innerHTML = `
      <div class="dp__head">
        <button type="button" class="icon-btn" data-dp="prev" aria-label="Previous month">${icon("keyboard_arrow_left", 20)}</button>
        <h4 class="dp__title" id="dp-title" aria-live="polite">${MONTHS[f.getMonth()]} ${f.getFullYear()}</h4>
        <button type="button" class="icon-btn" data-dp="next" aria-label="Next month">${icon("keyboard_arrow_right", 20)}</button>
      </div>
      <table class="dp__grid" role="grid" aria-labelledby="dp-title">
        <thead><tr>${DOW.map(([a, l]) => `<th scope="col" abbr="${l}">${a}</th>`).join("")}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="dp__hint">Selected: ${longDate(sel)}</p>`;
  }
  function dpOpen(trigger) {
    ddClose();
    const pop = $("#dp-wf-due");
    const typed = parseTyped($("#val-wf-due").value);
    dp = { pop, trigger, focus: typed || parseDMY(state.wfForm.dueDate), sel: typed };
    dpRender();
    pop.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    scrollWithin($("#wf-list"), pop);
    pop.querySelector('.dp__day[tabindex="0"]').focus({ preventScroll: true });
  }
  function dpClose(focus) {
    if (!dp) return;
    const t = dp.trigger;
    dp.pop.hidden = true; dp.pop.innerHTML = "";
    t.setAttribute("aria-expanded", "false");
    dp = null;
    if (focus) t.focus();
  }
  function dpMove(d) {
    dp.focus = d; dpRender();
    dp.pop.querySelector('.dp__day[tabindex="0"]').focus();
  }
  function dpPick(d) {
    const v = fmtDMY(d);
    dpClose();
    state.dueMsg = d < TODAY ? { level: "warning", text: "This date is in the past." } : null;
    if (v !== state.wfForm.dueDate) state.wfForm.dueDate = v;
    renderWorkflow(); announce(`Due date set to ${longDate(d)}.${state.dueMsg ? " This date is in the past." : ""}`);
    $("#val-wf-due").focus();
  }
  wfEl.addEventListener("click", (e) => {
    const trig = e.target.closest(".dp__trigger");
    if (trig) { dp ? dpClose(true) : dpOpen(trig); return; }
    if (!dp) return;
    const nav = e.target.closest("[data-dp]");
    if (nav) { e.stopPropagation(); /* the re-render detaches the button; don't let "click outside" close the picker */ dp.focus = addMonths(dp.focus, nav.dataset.dp === "next" ? 1 : -1); dpRender(); dp.pop.querySelector(`[data-dp="${nav.dataset.dp}"]`).focus(); return; }
    const day = e.target.closest(".dp__day");
    if (day) dpPick(new Date(day.dataset.date + "T00:00"));
  });
  wfEl.addEventListener("keydown", (e) => {
    if (!dp) return;
    if (e.key === "Escape") { // first Esc only closes the calendar (from the typed field too)
      e.preventDefault(); e.stopImmediatePropagation();
      dpClose(!e.target.matches(".dp__input")); return;
    }
    if (!e.target.closest(".dp__day")) return;
    const f = dp.focus;
    const moves = {
      ArrowRight: () => addDays(f, 1), ArrowLeft: () => addDays(f, -1), ArrowDown: () => addDays(f, 7), ArrowUp: () => addDays(f, -7),
      PageDown: () => addMonths(f, e.shiftKey ? 12 : 1), PageUp: () => addMonths(f, e.shiftKey ? -12 : -1),
      Home: () => addDays(f, -((f.getDay() + 6) % 7)), End: () => addDays(f, 6 - ((f.getDay() + 6) % 7)),
    };
    if (moves[e.key]) { e.preventDefault(); dpMove(moves[e.key]()); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); dpPick(f); }
  });
  // Close when focus or a click leaves the date picker
  document.addEventListener("click", (e) => { if (dp && !dp.pop.contains(e.target) && !dp.trigger.contains(e.target) && !e.target.closest(".dp__input")) dpClose(); });
  wfEl.addEventListener("focusout", (e) => { if (dp && e.relatedTarget && !dp.pop.contains(e.relatedTarget) && e.relatedTarget !== dp.trigger && !e.relatedTarget.matches(".dp__input")) dpClose(); });

  /* P9 (interaction spec, option c): the due date can be typed as well as picked.
     Field and calendar stay in sync: the calendar highlight only moves on a complete, real date (so it doesn't
     jump on "1" or "12/0"); a date in another month turns the calendar to that month. The typed date saves on
     Enter or when focus leaves the field. A date that doesn't exist is an error; a past date is a warning. */
  function parseTyped(t) {
    const m = String(t || "").trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (!m) return null;
    const d = new Date(+m[3], +m[2] - 1, +m[1]);
    return d.getDate() === +m[1] && d.getMonth() === +m[2] - 1 ? d : null;
  }
  function dueMsgHTML() {
    const r = state.dueMsg;
    return `<p class="erow__msg dp__msg erow__msg--${r ? r.level : "none"}" id="msg-wf-due" ${r ? "" : "hidden"}>${r ? `${icon("error_outline", 16)}<span><span class="sr-only">${r.level === "error" ? "Error: " : "Note: "}</span>${esc(r.text)}</span>` : ""}</p>`;
  }
  function showDueMsg() {
    const old = $("#msg-wf-due"); if (old) old.outerHTML = dueMsgHTML();
    const inp = $("#val-wf-due");
    if (inp) state.dueMsg && state.dueMsg.level === "error" ? inp.setAttribute("aria-invalid", "true") : inp.removeAttribute("aria-invalid");
  }
  function commitDue(inp) {
    const raw = inp.value.trim(), d = parseTyped(raw);
    if (!d) {
      state.dueMsg = { level: "error", text: raw ? "Enter a real date as DD/MM/YYYY, e.g. 05/02/2026." : "Enter a due date as DD/MM/YYYY." };
      showDueMsg();
      return;
    }
    const v = fmtDMY(d);
    inp.value = v;
    state.dueMsg = d < TODAY ? { level: "warning", text: "This date is in the past." } : null;
    showDueMsg();
    if (v !== state.wfForm.dueDate) {
      state.wfForm.dueDate = v;
      const flag = $("#req-due-text"); if (flag) flag.innerHTML = `<span class="sr-only">Due </span>${esc(v)}`;
      announce(`Due date set to ${longDate(d)}.${state.dueMsg ? " This date is in the past." : ""}`);
    }
    if (dp) { dp.sel = null; dp.focus = d; dpRender(); }
  }
  wfEl.addEventListener("input", (e) => {
    if (!e.target.matches(".dp__input")) return;
    const d = parseTyped(e.target.value);
    if (d && state.dueMsg && state.dueMsg.level === "error") { state.dueMsg = null; showDueMsg(); } // clears as soon as it's valid
    if (d && dp) { dp.sel = d; dp.focus = d; dpRender(); } // sync only on a complete, real date
  });
  wfEl.addEventListener("change", (e) => { if (e.target.matches(".dp__input")) commitDue(e.target); });
  wfEl.addEventListener("keydown", (e) => {
    if (!e.target.matches(".dp__input")) return;
    if (e.key === "Enter") { e.preventDefault(); commitDue(e.target); }
    else if (e.key === "Escape" && !dp && (e.target.value !== state.wfForm.dueDate || state.dueMsg)) { // back to the saved date (a second Esc closes the panel)
      e.preventDefault(); e.stopPropagation();
      e.target.value = state.wfForm.dueDate;
      state.dueMsg = null; showDueMsg();
    }
  });


  // ---------- Inbox panel: Additional details (profile context) ----------
  // Same data as the profile page, so the reviewer doesn't have to leave the Inbox.
  const CARDS = profile.columns.flat();
  const cardBy = (t) => CARDS.find((c) => c.title === t);
  function renderDetails() {
    const groups = CARDS.filter((c) => c.attrs).map((c) => ({ title: c.title, attrs: withVals(c).filter(([l]) => !profile.inDcr[l]) })).filter((g) => g.attrs.length);
    const nAttrs = groups.reduce((n, g) => n + g.attrs.length, 0);
    const dnb = cardBy("D&B Hierarchy"), seg = cardBy("Segments").table;
    const sec = (id, title, count, body) => {
      const open = !state.pdClosed.has(id);
      return `<section class="pd" aria-labelledby="pd-${id}-h">
        <h3 class="pd__h" id="pd-${id}-h"><button type="button" class="pd__toggle" data-pd="${id}" aria-expanded="${open}" aria-controls="pd-${id}">
          <span>${title}</span>${count != null ? `<span class="pd__n">${count}</span>` : ""}${icon("arrow_drop_down", 20)}</button></h3>
        <div class="pd__body" id="pd-${id}" ${open ? "" : "hidden"}>${body}</div></section>`;
    };
    const attrsHTML = `<p class="pd__note">On the profile and not changed by this DCR.</p>` + groups.map((g) => `
      <h4 class="pd__group">${esc(g.title)}</h4>
      <dl class="pd__attrs">${g.attrs.map(([l, cnt, vals]) => `<div class="pd__attr"><dt>${esc(l)}${cnt ? ` <span class="counter"><span aria-hidden="true">+${cnt}</span><span class="sr-only">${cnt} more</span></span>` : ""}</dt>
        ${vals.length ? vals.map((v) => `<dd>${esc(v)}</dd>`).join("") : `<dd class="pd__empty">No value</dd>`}</div>`).join("")}</dl>`).join("");
    const relHTML = `
      <h4 class="pd__group">D&amp;B Hierarchy</h4>
      <ul class="tree pd__tree">${dnb.tree.map(([name, cnt, kids]) => `<li><span class="tree__node"><span class="tree__icon" aria-hidden="true"></span>${esc(name)}<span class="pd__tag">This profile</span></span>
        <ul>${kids.map((k) => `<li><span class="tree__node"><span class="tree__icon" aria-hidden="true"></span>${esc(k)}<span class="pd__tag">Child</span></span></li>`).join("")}</ul></li>`).join("")}</ul>
      <h4 class="pd__group">Associated organizations</h4><p class="pd__empty">${esc(cardBy("Associated Organization Details").empty)}</p>
      <h4 class="pd__group">Organisation hierarchy</h4><p class="pd__empty">No hierarchy for the current effective date</p>`;
    const segHTML = `<table class="ptable pd__table"><thead><tr>${seg.head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead>
      <tbody>${seg.rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const dqHTML = `<dl class="pd__attrs">
      <div class="pd__attr"><dt>Potential matches</dt><dd>${esc(cardBy("Potential Matches").empty)}</dd></div>
      <div class="pd__attr"><dt>Data validation warnings</dt><dd>${esc(cardBy("Data Validation Warnings").empty)}</dd></div></dl>`;
    $("#ptab-details").innerHTML = `
      ${sec("attrs", "Other attributes", nAttrs, attrsHTML)}
      ${sec("rel", "Relationships &amp; hierarchy", 1, relHTML)}
      ${sec("seg", "Segments", seg.rows.length, segHTML)}
      ${sec("dq", "Data quality", null, dqHTML)}
      <p class="pd__foot"><a href="#profile" class="link-btn" id="pd-open-profile">${icon("open_in_new", 16)}Open full profile</a></p>`;
  }
  function setPanelTab(tab, focus) {
    state.panelTab = tab;
    const info = tab === "info";
    $("#ptab-info").hidden = !info; $("#ptab-details").hidden = info;
    [["ptab-info-tab", info], ["ptab-details-tab", !info]].forEach(([id, on]) => {
      const t = $(`#${id}`); t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1; t.classList.toggle("is-active", on);
    });
    if (!info) renderDetails();
    if (focus) $(info ? "#ptab-info-tab" : "#ptab-details-tab").focus();
  }
  $("#panel-tabs").addEventListener("click", (e) => { const t = e.target.closest("[role=tab]"); if (t) setPanelTab(t.id === "ptab-info-tab" ? "info" : "details"); });
  $("#panel-tabs").addEventListener("keydown", (e) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next = e.key === "Home" ? "info" : e.key === "End" ? "details" : state.panelTab === "info" ? "details" : "info";
    setPanelTab(next, true);
  });
  $("#ptab-details").addEventListener("click", (e) => {
    const t = e.target.closest("[data-pd]");
    if (t) { const id = t.dataset.pd; state.pdClosed.has(id) ? state.pdClosed.delete(id) : state.pdClosed.add(id); renderDetails(); $(`[data-pd="${id}"]`).focus(); return; }
    if (e.target.closest("#pd-open-profile")) { e.preventDefault(); history.pushState(null, "", "#profile"); showView("profile"); $("#profile-main").focus(); }
  });

  // ---------- Views: Profile (start) and Inbox ----------
  const views = { profile: $("#view-profile"), inbox: $("#view-inbox") };
  let view = "profile";
  function showView(v) {
    view = v === "inbox" ? "inbox" : "profile";
    views.profile.hidden = view !== "profile";
    views.inbox.hidden = view !== "inbox";
    $("#skip-link").setAttribute("href", view === "inbox" ? "#task-table" : "#profile-main");
    $("#skip-link").textContent = view === "inbox" ? "Skip to tasks" : "Skip to profile";
    const sw = $("#switch-view");
    sw.textContent = view === "inbox" ? "Open Profile" : "Open Inbox";
    sw.setAttribute("href", view === "inbox" ? "#profile" : "#inbox");
    document.title = view === "inbox" ? "Inbox — Review DCR prototype" : `${profile.entityName} · Profile — Review DCR prototype`;
    if (view === "inbox") renderInbox(); else renderWorkflow();
  }
  window.addEventListener("hashchange", () => showView(location.hash.slice(1)));

  // ---------- Profile page (Figma 1752:18350) ----------
  function renderProfileStatic() {
    $("#ent-avatar").textContent = dcr.entityInitials;
    $("#ent-name").textContent = profile.entityName;
    $("#ent-type").textContent = dcr.entityType;
    $("#ent-id").textContent = `Entity ID: ${profile.entityId}`;
    $("#ent-results").textContent = profile.searchResults;
    $("#profile-user-avatar").textContent = user.initials;
    $("#entity-tabs").innerHTML = profile.tabs.map((t, i) => i === 0
      ? `<button type="button" class="tab" role="tab" id="tab-${i}" aria-selected="true" tabindex="0">${esc(t)}</button>`
      : `<button type="button" class="tab" role="tab" id="tab-${i}" aria-selected="false" aria-disabled="true" tabindex="-1" title="Not part of this prototype">${esc(t)}</button>`).join("");
    hydrateIcons($("#view-profile"));
    renderMode();
    renderGrid();
  }

  // ---------- Profile mode: Viewing / Suggesting / Editing ----------
  // Figma: mode menu "Profile Page 02 — Select suggesting" (1856:35664); editable profile
  // "Profile Page 04 — Suggest Mode" (830:22529). The mode button is a DS Button/Outline acting as
  // a select-only combobox over a DS Menu (same controller as the Review DCR dropdowns).
  const MODES = profile.modes;
  const attrKey = (card, label) => `${card}|${label}`;
  const optionsFor = (label) => (SEED.find((f) => f.label === label && f.options) || {}).options;
  const editable = () => state.mode !== "viewing";
  const MODE_COPY = {
    suggesting: { send: "Suggest", count: "to suggest", title: "Suggestion sent", done: (n) => `${n} ${n === 1 ? "change" : "changes"} sent for review as a data change request`,
      enter: "Suggesting. Organization Attributes, Identifiers and Associated Organization Details are now editable. Suggest sends your changes for review.", discard: "Suggestion discarded." },
    editing: { send: "Save", count: "to save", title: "Profile saved", done: (n) => `${n} ${n === 1 ? "change" : "changes"} saved to the profile`,
      enter: "Editing. Organization Attributes, Identifiers and Associated Organization Details are now editable. Save applies your changes to the profile.", discard: "Changes discarded." },
  };
  function renderMode() {
    if (dd && dd.id === "mode") dd = null;
    const m = MODES.find((x) => x.id === state.mode);
    $("#mode").innerHTML = `
      <span class="sr-only" id="lbl-mode">Profile mode</span>
      <button type="button" class="btn btn--outline dd__trigger mode__btn" id="val-mode" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="lb-mode" aria-labelledby="lbl-mode val-mode">
        ${icon(m.icon, 20)}<span class="dd__value">${esc(m.label)}</span><span class="dd__chev" aria-hidden="true">${icon("arrow_drop_down", 20)}</span></button>
      <ul class="dd__menu mode__menu" id="lb-mode" role="listbox" aria-labelledby="lbl-mode" hidden>
        ${MODES.map((o, i) => `<li class="dd__item mode__item" role="option" id="opt-mode-${i}" data-value="${o.id}" data-label="${esc(o.label)}" aria-selected="${o.id === state.mode}">
          ${icon(o.icon, 20)}<span>${esc(o.label)}</span></li>`).join("")}
      </ul>`;
    const on = editable();
    $("#suggest-actions").hidden = !on;
    if (on) { $("#suggest-send").textContent = MODE_COPY[state.mode].send; updateSuggestBtn(); }
  }
  function initDraft() {
    const rows = {}; let rid = 0;
    profile.columns.flat().filter((c) => c.suggest && c.attrs).forEach((c) => cardAttrs(c).forEach((a) => {
      rows[attrKey(c.title, a[0])] = valsOf(c, a).map((v) => ({ rid: String(++rid), label: a[0], orig: v, value: v, del: false, added: false }));
    }));
    return { rows, next: rid };
  }
  const sgRows = () => Object.values(state.sug ? state.sug.rows : {}).flat();
  const sgRow = (rid) => sgRows().find((r) => r.rid === rid);
  const sgKeyOf = (rid) => Object.keys(state.sug.rows).find((k) => state.sug.rows[k].some((r) => r.rid === rid));
  const filled = (v) => v != null && String(v).trim() !== "";
  function sgChanges() {
    return sgRows().filter((r) => r.added ? !r.del && filled(r.value) : r.del || String(r.value ?? "").trim() !== r.orig).length;
  }
  function updateSuggestBtn() {
    if (!editable()) return;
    const n = sgChanges();
    $("#suggest-send").disabled = n === 0;
    $("#suggest-n").textContent = n ? `${n} ${n === 1 ? "change" : "changes"} ${MODE_COPY[state.mode].count}` : "No changes yet";
  }
  function setMode(m, focusSel = "#val-mode") {
    if (m === state.mode) { $(focusSel).focus(); return; }
    const was = state.mode, discarded = state.sug ? sgChanges() : 0;
    state.mode = m;
    state.sug = m === "viewing" ? null : initDraft();
    renderMode(); renderGrid();
    $(focusSel).focus();
    const pre = discarded ? `${MODE_COPY[was].discard} ` : "";
    announce(m === "viewing" ? `${pre}Back to viewing.` : `${pre}${MODE_COPY[m].enter}`);
  }

  /* P6 (interaction spec, option b): leaving Suggesting / Editing with unsent changes asks first.
     With no changes it leaves at once. Keep editing is the default, so Enter / Esc never discard. */
  function requestMode(m, focusSel) {
    const n = state.sug && m !== state.mode ? sgChanges() : 0;
    if (!n) { setMode(m, focusSel); return; }
    const editing = state.mode === "editing", word = n === 1 ? "change" : "changes";
    const labels = [...new Set(sgRows().filter((r) => r.added ? !r.del && filled(r.value) : r.del || String(r.value ?? "").trim() !== r.orig).map((r) => r.label))];
    const list = labels.length > 5 ? `${labels.slice(0, 5).join(", ")} and ${labels.length - 5} more` : labels.join(", ");
    confirmDialog({
      title: editing ? `Discard ${n} unsaved ${word}?` : `Discard ${n} ${word}?`,
      text: `${editing ? "Your changes haven't been saved to the profile." : `Your suggestion for ${profile.entityName} hasn't been sent.`} Changed: ${list}.`,
      ok: "Discard", cancel: "Keep editing",
    }).then((ok) => { if (ok) setMode(m, focusSel); });
  }
  window.addEventListener("beforeunload", (e) => { if (state.sug && sgChanges()) { e.preventDefault(); e.returnValue = ""; } });

  function renderGrid() {
    if (dd && $("#profile-grid").contains(dd.trigger)) dd = null;
    const sug = editable();
    let n = 0;
    const attrHTML = ([label, count, values, stacked]) => {
      const dt = `<dt class="attr__label">${esc(label)}<span data-icon="help_outline" data-size="11" aria-hidden="true"></span>${count ? `<span class="counter"><span aria-hidden="true">+${count}</span><span class="sr-only">${count} more ${count === 1 ? "value" : "values"}</span></span>` : ""}</dt>`;
      const dd = (v) => `<dd class="attr__value">${stacked ? `<span data-icon="arrow_forward_ios" data-size="8" aria-hidden="true"></span>` : ""}<span>${esc(v)}</span></dd>`;
      return `<div class="attr${stacked ? " attr--stack" : ""}">${dt}${values.map(dd).join("")}</div>`;
    };
    const labelHTML = (label, count, id) => `<span class="attr__label"${id ? ` id="${id}"` : ""}>${esc(label)}<span data-icon="help_outline" data-size="11" aria-hidden="true"></span>${count ? `<span class="counter"><span aria-hidden="true">+${count}</span><span class="sr-only">${count} more ${count === 1 ? "value" : "values"}</span></span>` : ""}</span>`;
    // Suggesting / Editing: inline values become DS Fields (Company Type a DS dropdown) with + and delete;
    // stacked (nested) values keep their text with delete only, as in Figma 830:22529.
    const srowHTML = (r, i, rows, stacked, opts) => {
      const id = `sg-${r.rid}`, nth = rows.filter((x) => !x.added).length > 1 || r.added ? `, value ${i + 1}` : "";
      const lbl = `<span hidden id="lbl-${id}">${esc(r.label)}${nth}${r.added ? " (added by you)" : ""}</span>`;
      if (r.del) return `<div class="srow is-deleted" data-id="${id}">${lbl}
          <span class="srow__ctl srow__text"><span class="sr-only">${esc(r.label)}${nth}, deleted: </span><s>${esc(r.orig)}</s></span>
          <span class="tag tag--deleted">Deleted</span>
          <span class="srow__tools"><span class="srow__gap" aria-hidden="true"></span><button type="button" class="icon-btn" data-action="sg-restore" data-rid="${r.rid}" aria-label="Restore ${esc(r.label)}${nth}">${icon("undo", 18)}</button></span></div>`;
      const used = rows.filter((x) => !x.del && x !== r).map((x) => x.value);
      const ctl = stacked
        ? `<span class="srow__ctl srow__text attr__value"><span data-icon="arrow_forward_ios" data-size="8" aria-hidden="true"></span><span>${esc(r.value)}</span></span>`
        : `<span class="srow__ctl">${opts
          ? ddHTML(id, opts, r.value, used, false, "already a value of this attribute")
          : `<input class="erow__input" id="val-${id}" data-rid="${r.rid}" value="${esc(r.value || "")}" aria-labelledby="lbl-${id}" autocomplete="off">`}</span>`;
      const add = stacked || r.added ? `<span class="srow__gap" aria-hidden="true"></span>` : `<button type="button" class="icon-btn" data-action="sg-add" data-rid="${r.rid}" aria-label="Add another ${esc(r.label)} value">${icon("add", 18)}</button>`;
      const del = `<button type="button" class="icon-btn" data-action="sg-del" data-rid="${r.rid}" aria-label="Delete ${esc(r.label)}${nth}${stacked ? `: ${esc(r.value)}` : ""}">${icon("delete_outline", 18)}</button>`;
      return `<div class="srow${r.added ? " srow--added" : ""}" data-id="${id}">${lbl}${ctl}<span class="srow__tools">${add}${del}</span></div>`;
    };
    const sattrHTML = (c) => ([label, count, , stacked]) => {
      const rows = state.sug.rows[attrKey(c.title, label)];
      return `<div class="sattr">${labelHTML(label, count)}${rows.length ? "" : `<span class="srow__none">No value</span>`}${rows.map((r, i) => srowHTML(r, i, rows, stacked, stacked ? null : optionsFor(label))).join("")}</div>`;
    };
    const moreAttrs = `<button type="button" class="more-attrs" aria-disabled="true" title="Not part of this prototype">${icon("add", 16)}More attributes</button>`;
    // "Show more" reveals the card's other attributes (c.more), in every mode
    const shown = (c) => [...(c.attrs || []), ...(c.more && state.moreOpen.has(c.title) ? c.more : [])].map((a) => [a[0], a[1], valsOf(c, a), a[3], a[4]]);
    const moreBtn = (c, id) => {
      if (!c.more) return "";
      const open = state.moreOpen.has(c.title), k = c.more.length;
      return `<button type="button" class="show-more" data-action="show-more" data-card="${esc(c.title)}" aria-expanded="${open}" aria-controls="${id}-body">
        <span class="show-more__chev${open ? " is-open" : ""}" aria-hidden="true">⌄</span> ${open ? "Show less" : "Show more"}<span class="sr-only"> attributes${open ? "" : ` (${k} more)`}</span></button>`;
    };
    const cardHTML = (c) => {
      const id = `pcard-${++n}`;
      let body = "";
      if (sug && c.suggest) body = `<div class="pcard__body pcard__body--suggest" id="${id}-body">${moreAttrs}${shown(c).map(sattrHTML(c)).join("")}${moreBtn(c, id)}</div>`;
      else if (c.attrs) body = `<div class="pcard__body" id="${id}-body"><dl class="pcard__list">${shown(c).map(attrHTML).join("")}</dl>${moreBtn(c, id)}</div>`;
      else if (c.table) {
        const tb = c.table;
        body = `<table class="ptable"><colgroup><col style="width:32%"><col style="width:43%"><col style="width:25%"></colgroup>
          <thead><tr>${tb.head.map((h) => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead>
          <tbody>${tb.rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>
          <div class="ptable__pager"><span>${esc(tb.range)}</span><span aria-hidden="true">‹&nbsp;&nbsp;&nbsp;&nbsp;›</span></div>`;
      } else if (c.empty) body = `<p class="pcard__empty">${esc(c.empty)}</p>`;
      if (c.dateField || c.tree) {
        body = `<div class="pcard__body">
          ${c.dateField ? `<div class="pfield" title="Not part of this prototype"><span>Effective date</span><span data-icon="help_outline" data-size="20" aria-hidden="true"></span></div>` : ""}
          ${c.tree ? `<ul class="tree">${c.tree.map(([name, cnt, kids]) => `<li><span class="tree__node"><span class="tree__icon" aria-hidden="true"></span>${esc(name)}<span class="tree__n"><span class="sr-only">, children: </span>${cnt}</span></span>
              <ul>${kids.map((k) => `<li><span class="tree__node"><span class="tree__icon" aria-hidden="true"></span>${esc(k)}</span></li>`).join("")}</ul></li>`).join("")}</ul>` : ""}
        </div>`;
      }
      return `<section class="pcard" aria-labelledby="${id}">
        <div class="pcard__head"><h2 class="pcard__title" id="${id}">${esc(c.title)}</h2>${c.action ? `<span data-icon="select_all" data-size="15" aria-hidden="true"></span>` : ""}</div>
        ${body}</section>`;
    };
    $("#profile-grid").innerHTML = profile.columns.map((col) => `<div class="pcol">${col.map(cardHTML).join("")}</div>`).join("");
    hydrateIcons($("#profile-grid"));
    updateSuggestBtn();
  }
  const grid = $("#profile-grid");
  grid.addEventListener("input", (e) => {
    const r = e.target.dataset.rid && sgRow(e.target.dataset.rid);
    if (r) { r.value = e.target.value; updateSuggestBtn(); }
  });
  grid.addEventListener("click", (e) => {
    const more = e.target.closest('[data-action="show-more"]');
    if (more) {
      const t = more.dataset.card, open = !state.moreOpen.has(t);
      open ? state.moreOpen.add(t) : state.moreOpen.delete(t);
      renderGrid();
      $(`[data-action="show-more"][data-card="${CSS.escape(t)}"]`, grid).focus();
      const k = cardBy(t).more.length;
      announce(open ? `Showing ${k} more attributes.` : "Showing fewer attributes.");
      return;
    }
    const b = e.target.closest("[data-action^='sg-']");
    if (!b || !state.sug) return;
    const rid = b.dataset.rid, key = sgKeyOf(rid), rows = state.sug.rows[key], r = sgRow(rid);
    let focus;
    if (b.dataset.action === "sg-add") {
      const nr = { rid: String(++state.sug.next), label: r.label, orig: null, value: optionsFor(r.label) ? null : "", del: false, added: true };
      rows.push(nr);
      focus = `#val-sg-${nr.rid}`;
      announce(`Added another ${r.label} value.`);
    } else if (b.dataset.action === "sg-del") {
      const i = rows.indexOf(r);
      if (r.added) { rows.splice(i, 1); const prev = rows[Math.max(0, i - 1)]; focus = prev && (prev.del ? `[data-action="sg-restore"][data-rid="${prev.rid}"]` : `[data-action="sg-del"][data-rid="${prev.rid}"]`); }
      else { r.del = true; r.value = r.orig; focus = `[data-action="sg-restore"][data-rid="${rid}"]`; }
      announce(`${r.label} value deleted${r.added ? "" : ". Restore brings it back"}.`);
    } else if (b.dataset.action === "sg-restore") {
      r.del = false;
      focus = `[data-action="sg-del"][data-rid="${rid}"]`;
      announce(`${r.label} value restored.`);
    }
    renderGrid();
    const f = focus && $(focus, grid); if (f) f.focus();
  });
  $("#suggest-cancel").addEventListener("click", () => requestMode("viewing"));
  $("#suggest-send").addEventListener("click", () => {
    const n = sgChanges(), mode = state.mode, copy = MODE_COPY[mode];
    if (!n) return;
    if (mode === "editing") { // apply the draft to the profile
      Object.entries(state.sug.rows).forEach(([key, rows]) => {
        const vals = rows.filter((r) => !r.del && filled(r.value)).map((r) => String(r.value).trim());
        const before = rows.filter((r) => !r.added).map((r) => r.orig);
        if (vals.join("\u0000") !== before.join("\u0000")) state.saved[key] = vals;
      });
    }
    state.sug = null; // so setMode doesn't report it as discarded
    setMode("viewing");
    $("#toast-title").textContent = copy.title;
    $("#toast-text").textContent = `${profile.entityName} · ${copy.done(n)}`;
    $("#toast-view").hidden = true;
    toast.className = "toast toast--suggested";
    toast.hidden = false;
    announce(`${copy.title}. ${$("#toast-text").textContent}`);
  });

  // Workflow panel: the DCR waiting for this reviewer, then requests already reviewed
  const wf = $("#wf-panel");
  const RESOLVED_LABEL = { approved: "Approved", resubmitted: "Sent back", rejected: "Rejected" };
  function reqAttrs(id, by, on, step, waiting) {
    return `<p class="req__attrs">
      <span><span class="req__k">DCR ID:</span>${esc(id)}</span>
      <span><span class="req__k">Created by:</span>${esc(by)} <span class="req__k">on</span>${esc(on)}</span>
      <span><span class="req__k">Step:</span>${esc(step)}</span>${waiting ? `
      <span class="req__waiting"><span class="req__k">Waiting on:</span>${esc(waiting)}</span>` : ""}</p>`;
  }
  // Status of an open DCR: one word (In review / Sent back / Resubmitted), shown as text like Approved and Rejected.
  // Who acts next goes in the "Waiting on" line, not in the status.
  function openStatus() {
    if (state.phase === "sentback") return { kind: "sentback", label: "Sent back", icon: "undo" };
    return state.log.stages.length > 1 ? { kind: "resubmitted", label: "Resubmitted", icon: "send" } : { kind: "inreview", label: "In review", icon: "review_dcr" };
  }
  function waitingOn() {
    const back = returnedFields().length;
    if (state.phase === "sentback") return persona === "requester" ? `you · ${back} ${back === 1 ? "field" : "fields"} to answer` : REQUESTER;
    return persona === "requester" ? REVIEWER : "you";
  }
  const statusHTML = (st) => `<span class="req__status req__status--${st.kind}" role="status"><span class="sr-only">Status: </span><span data-icon="${st.icon}" data-size="18" aria-hidden="true"></span>${st.label}</span>`;
  function wfOpenActions() {
    const st = statusHTML(openStatus());
    if (persona === "requester" && state.phase === "sentback") return `${st}
      <button type="button" class="btn btn--text" data-action="wf-review" aria-haspopup="dialog"><span data-icon="review_dcr" data-size="18"></span>Update DCR</button>`;
    if (persona === "requester") return `${st}
      <button type="button" class="btn btn--text" data-action="wf-review" aria-haspopup="dialog"><span data-icon="visibility" data-size="18"></span>Open DCR</button>`;
    return `${st}
      <button type="button" class="btn btn--text" data-action="wf-review" aria-haspopup="dialog"><span data-icon="review_dcr" data-size="18"></span>Review DCR</button>`;
  }
  function renderWorkflow() {
    if (dp) dpClose();
    if (dd && wf.contains(dd.trigger)) dd = null;
    const w = profile.workflow, o = w.open, r = state.resolved, f = state.wfForm;
    const expanded = state.wfExpanded && !r;
    wf.hidden = !state.wfOpen;
    $("#wf-toggle").setAttribute("aria-expanded", String(state.wfOpen));
    const items = wfItems(), F = state.wfFilter;
    const pass = new Map(items.map((it) => [it.id, wfMatch(it, F)]));
    const shown = items.filter((it) => pass.get(it.id)).length;
    $("#wf-count").textContent = activeFilters(F).length ? `${shown} of ${items.length} items` : `${items.length} items`;
    renderChips();
    const matchLine = (id) => { const m = pass.get(id); return m && m.matchedAttr ? `<p class="req__match">Matches attribute: <strong>${esc(m.matchedAttr)}</strong></p>` : ""; };
    const dcrCard = `
      <li class="req${r ? "" : ` req--${f.priority.toLowerCase()}`}" id="req-dcr">
        <span class="req__bar" aria-hidden="true"></span>
        <div class="req__content">
          <div class="req__top">
            ${window.ICON_TASK_DCR}
            <div class="req__main">
              <h3 class="req__title">Data Change Request Review${r ? "" : `<span class="sr-only"> · waiting for your review, ${f.priority.toLowerCase()} priority</span>`}</h3>
              ${reqAttrs(dcr.dcrId, o.createdBy, o.createdOn, o.step, r ? null : waitingOn())}
              ${matchLine(dcr.dcrId)}
            </div>
            <div class="req__meta">
              <span data-icon="flag" data-size="14" aria-hidden="true"></span><span id="req-due-text"><span class="sr-only">Due </span>${esc(f.dueDate)}</span>
              ${r ? "" : `<button type="button" class="icon-btn req__toggle" data-action="wf-expand" aria-expanded="${expanded}" aria-controls="req-dcr-form" aria-label="${expanded ? "Hide" : "Show"} due date, priority and assignee">
                <span data-icon="${expanded ? "arrow_up_20" : "expand_more_20"}" data-size="20"></span></button>`}
            </div>
          </div>
          <div class="req__actions">
            ${!r && (state.phase === "sentback" || persona === "requester") ? wfOpenActions()
              : r
              ? `<span class="req__status req__status--${r.kind}"><span data-icon="${r.kind === "approved" ? "done" : r.kind === "rejected" ? "close_24" : "send"}" data-size="18" aria-hidden="true"></span>${RESOLVED_LABEL[r.kind]}</span>
                 <button type="button" class="btn btn--text" data-action="wf-view" aria-haspopup="dialog"><span data-icon="visibility" data-size="18"></span>View DCR</button>`
              : `${statusHTML(openStatus())}
                 <a href="#inbox" class="btn btn--text" data-action="wf-inbox"><span data-icon="open_in_new" data-size="18"></span>Open in Inbox<span class="sr-only">: DCR ${esc(dcr.dcrId)}</span></a>
                 ${state.draft.savedAt ? `<span class="draft-tag">Draft · ${draftChanges().length} ${draftChanges().length === 1 ? "decision" : "decisions"}</span>` : ""}
                 <button type="button" class="btn btn--text" data-action="wf-review" aria-haspopup="dialog"><span data-icon="review_dcr" data-size="18"></span>Review DCR</button>`}
          </div>
          ${expanded ? `
          <div class="req__form" id="req-dcr-form">
            <div class="req__row">
              <div class="dropdown" data-id="wf-due"><label class="field__label" id="lbl-wf-due" for="val-wf-due">Due date</label>
                <div class="dp">
                  <div class="dp__field">
                    <input class="erow__input dp__input" id="val-wf-due" value="${esc(f.dueDate)}" placeholder="DD/MM/YYYY" inputmode="numeric" autocomplete="off" maxlength="10"
                      aria-describedby="hint-wf-due msg-wf-due" ${state.dueMsg && state.dueMsg.level === "error" ? 'aria-invalid="true"' : ""}>
                    <button type="button" class="icon-btn dp__trigger" aria-label="Choose due date from a calendar" aria-haspopup="dialog" aria-expanded="false" aria-controls="dp-wf-due">
                      <span class="dp__icon" data-icon="date_range" data-size="20" aria-hidden="true"></span></button>
                  </div>
                  <span class="sr-only" id="hint-wf-due">Format DD/MM/YYYY</span>
                  ${dueMsgHTML()}
                  <div class="dp__pop" id="dp-wf-due" role="dialog" aria-modal="false" aria-labelledby="dp-title" hidden></div>
                </div></div>
              <div class="dropdown" data-id="wf-priority"><span class="field__label" id="lbl-wf-priority">Priority</span>
                <div class="erow__field">${ddHTML("wf-priority", w.priorities, f.priority, [], false)}</div></div>
            </div>
            <div class="dropdown" data-id="wf-assignee"><span class="field__label" id="lbl-wf-assignee">Assigned to</span>
              <div class="erow__field">${ddHTML("wf-assignee", w.users, f.assignedTo, [], false)}</div></div>
          </div>` : ""}
        </div>
      </li>`;
    const doneCards = w.reviewed.filter((x) => pass.get(x.id)).map(({ id, by, on, step, due, outcome }) => `
      <li class="req">
        <span class="req__bar" aria-hidden="true"></span>
        <div class="req__content">
          <div class="req__top">
            ${window.ICON_TASK_DCR}
            <div class="req__main"><h3 class="req__title">Data Change Request Review</h3>${reqAttrs(id, by, on, step)}${matchLine(id)}</div>
            <div class="req__meta"><span data-icon="flag" data-size="14" aria-hidden="true"></span><span><span class="sr-only">Due </span>${esc(due)}</span>
              <button type="button" class="icon-btn req__toggle" aria-disabled="true" aria-label="Show details (not part of this prototype)"><span data-icon="expand_more_20" data-size="20"></span></button></div>
          </div>
          <div class="req__actions">
            <span class="req__status req__status--${outcome}"><span data-icon="${outcome === "approved" ? "done" : "close_24"}" data-size="18" aria-hidden="true"></span>${STATUS_LABEL[outcome]}</span>
            ${window.DEMO.history[id]
              ? `<button type="button" class="btn btn--text" data-action="wf-history" data-dcr="${esc(id)}" aria-haspopup="dialog"><span data-icon="visibility" data-size="18"></span>View DCR<span class="sr-only"> ${esc(id)}</span></button>`
              : `<button type="button" class="btn btn--text" aria-disabled="true" title="In this prototype, View DCR shows the history of 8kqTMD12"><span data-icon="visibility" data-size="18"></span>View DCR<span class="sr-only"> ${esc(id)} (not part of this prototype)</span></button>`}
          </div>
        </div>
      </li>`).join("");
    $("#wf-list").innerHTML = (pass.get(dcr.dcrId) ? dcrCard : "") + doneCards + (shown ? "" : `
      <li class="wf__empty"><p>No workflows on this profile match these filters.</p><button type="button" class="btn btn--text" data-action="wf-clear">Clear filters</button></li>`);
    hydrateIcons(wf);
  }

  // ---------- Workflow filters (profile page) ----------
  const W = profile.workflow;
  const TODAY = (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); })();
  const STATUS_LABEL = { open: "Open", approved: "Approved", rejected: "Rejected", resubmitted: "Sent for resubmission" };
  const WF_OPTIONS = {
    type: [{ v: "all", l: "All types" }, ...W.types.map((t) => ({ v: t.id, l: t.label, disabled: !t.enabled }))],
    status: [{ v: "all", l: "All statuses" }, { v: "open", l: "Open" }, { v: "closed", l: "Closed (any outcome)" }, { v: "approved", l: "Approved" }, { v: "rejected", l: "Rejected" }, { v: "resubmitted", l: "Sent for resubmission" }],
    priority: [{ v: "all", l: "Any priority" }, ...W.priorities.slice().reverse().map((p) => ({ v: p, l: p }))],
    assignee: [{ v: "all", l: "Anyone" }, ...W.users.map((u) => ({ v: u, l: u === user.reviewer ? `${u} (me)` : u }))],
    due: [{ v: "all", l: "Any due date" }, { v: "overdue", l: "Overdue" }, { v: "7", l: "Due in the next 7 days" }, { v: "30", l: "Due in the next 30 days" }],
    created: [{ v: "all", l: "Any time" }, ...[TODAY.getFullYear(), TODAY.getFullYear() - 1, TODAY.getFullYear() - 2].map((y) => ({ v: String(y), l: String(y) })), { v: "older", l: `${TODAY.getFullYear() - 3} or earlier` }],
  };
  const WF_FIELDS = [["type", "Workflow type"], ["status", "Status"], ["priority", "Priority"], ["assignee", "Assigned to"], ["due", "Due date"], ["created", "Created"]];
  const optLabel = (k, v) => (WF_OPTIONS[k].find((o) => o.v === v) || {}).l || v;
  // Every request on this profile as one searchable record
  function wfItems() {
    const r = state.resolved, f = state.wfForm, o = W.open;
    const own = {
      id: dcr.dcrId, type: "dcr", status: r ? r.kind : "open", priority: f.priority, assignee: f.assignedTo, due: f.dueDate,
      on: o.createdOn, by: o.createdBy, step: o.step, mine: true,
      attrs: [...state.fields.flatMap((x) => [x.label, x.value, x.original]), ...state.newAttrs.map((x) => x.attr)].filter(Boolean),
    };
    return [own, ...W.reviewed.map((x) => ({ ...x, type: "dcr", status: x.outcome }))];
  }
  // Returns null if hidden, or { matchedAttr } when it passes
  function wfMatch(it, F) {
    if (F.type !== "all" && it.type !== F.type) return null;
    if (F.status === "closed" ? it.status === "open" : F.status !== "all" && it.status !== F.status) return null;
    if (F.priority !== "all" && it.priority !== F.priority) return null;
    if (F.assignee !== "all" && it.assignee !== F.assignee) return null;
    if (F.due !== "all") {
      const due = parseDMY(it.due), days = Math.round((due - TODAY) / 864e5);
      if (F.due === "overdue" ? !(it.status === "open" && days < 0) : !(days >= 0 && days <= +F.due)) return null;
    }
    if (F.created !== "all") {
      const y = parseDMY(it.on).getFullYear();
      if (F.created === "older" ? y > TODAY.getFullYear() - 3 : String(y) !== F.created) return null;
    }
    const q = F.q.trim().toLowerCase();
    if (!q) return {};
    const typeLabel = W.types.find((t) => t.id === it.type).label;
    const visible = [it.id, it.by, it.step, it.assignee, it.on, it.due, typeLabel, "dcr", STATUS_LABEL[it.status], it.priority].join(" ").toLowerCase();
    if (visible.includes(q)) return {};
    const attr = it.attrs.find((a) => String(a).toLowerCase().includes(q));
    if (!attr) return null;
    const label = it.mine ? (state.fields.find((x) => [x.label, x.value, x.original].includes(attr)) || {}).label || attr : attr;
    return { matchedAttr: label === attr ? attr : `${label} (${attr})` };
  }
  const activeFilters = (F) => [...(F.q.trim() ? [["q", `“${F.q.trim()}”`]] : []), ...WF_FIELDS.filter(([k]) => F[k] !== "all").map(([k, l]) => [k, `${l}: ${optLabel(k, F[k])}`])];
  function selHTML(key) {
    const id = `wff-${key}`, v = state.wfDraft[key];
    return `<button type="button" class="erow__input dd__trigger" id="val-${id}" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="lb-${id}" aria-labelledby="lbl-${id} val-${id}">
        <span class="dd__value">${esc(optLabel(key, v))}</span><span class="dd__chev" aria-hidden="true">${icon("arrow_drop_down", 20)}</span></button>
      <ul class="dd__menu" id="lb-${id}" role="listbox" aria-labelledby="lbl-${id}" hidden>
        ${WF_OPTIONS[key].map((o, i) => `<li class="dd__item${o.disabled ? " is-disabled" : ""}" role="option" id="opt-${id}-${i}" data-value="${esc(o.v)}" data-label="${esc(o.l)}" aria-selected="${o.v === v}"${o.disabled ? ' aria-disabled="true"' : ""}>${esc(o.l)}${o.disabled ? `<span class="dd__note">None on this profile</span>` : ""}</li>`).join("")}
      </ul>`;
  }
  function renderFilterForm() {
    const form = $("#wf-filters");
    if (dd && form.contains(dd.trigger)) dd = null;
    form.hidden = !state.wfFiltersOpen;
    $("#wf-filter-btn").setAttribute("aria-expanded", String(state.wfFiltersOpen));
    if (!state.wfFiltersOpen) { form.innerHTML = ""; return; }
    form.innerHTML = `
      <div class="dropdown wf-filters__search">
        <label class="field__label" for="wff-q">Search</label>
        <div class="field wf-search">${icon("search", 20)}<input type="search" id="wff-q" value="${esc(state.wfDraft.q)}" placeholder="DCR ID, attribute, value, person or step" aria-describedby="wff-q-hint" autocomplete="off"></div>
        <p class="wf-filters__hint" id="wff-q-hint">For example 3nfvPH35, Company Type, Green Corporation, anita.raghavan</p>
      </div>
      <div class="wf-filters__grid">
        ${WF_FIELDS.map(([k, l]) => `<div class="dropdown" data-id="wff-${k}"><span class="field__label" id="lbl-wff-${k}">${l}</span><div class="erow__field">${selHTML(k)}</div></div>`).join("")}
      </div>
      <div class="wf-filters__actions">
        <button type="button" class="btn btn--text" data-action="wf-clear">Clear all</button>
        <button type="submit" class="btn btn--primary">Apply</button>
      </div>`;
  }
  function renderChips() {
    const box = $("#wf-chips"), act = activeFilters(state.wfFilter), n = act.length;
    const badge = $("#wf-filter-n");
    badge.hidden = !n; badge.textContent = n;
    $("#wf-filter-btn").setAttribute("aria-label", n ? `Filter, ${n} active` : "Filter");
    box.hidden = !n;
    box.innerHTML = n ? `<span class="sr-only">Active filters:</span>${act.map(([k, l]) => `<span class="wf-chip">${esc(l)}<button type="button" class="wf-chip__x" data-action="wf-unfilter" data-key="${k}" aria-label="Remove filter ${esc(l)}">${icon("clear", 14)}</button></span>`).join("")}
      <button type="button" class="link-btn wf-chips__clear" data-action="wf-clear">Clear all</button>` : "";
  }
  function applyFilters(F, msgFocus) {
    state.wfFilter = { ...F }; state.wfDraft = { ...F };
    state.wfFiltersOpen = false;
    renderFilterForm();
    renderWorkflow();
    const shown = $("#wf-list").querySelectorAll(".req").length;
    announce(activeFilters(F).length ? `Showing ${shown} of ${wfItems().length} workflows.` : `Filters cleared. Showing all ${shown} workflows.`);
    (msgFocus || $("#wf-filter-btn")).focus();
  }
  $("#wf-filter-btn").addEventListener("click", () => {
    state.wfFiltersOpen = !state.wfFiltersOpen;
    state.wfDraft = { ...state.wfFilter };
    renderFilterForm();
    if (state.wfFiltersOpen) $("#wff-q").focus();
  });
  $("#wf-filters").addEventListener("submit", (e) => { e.preventDefault(); applyFilters({ ...state.wfDraft, q: $("#wff-q").value }); });
  $("#wf-filters").addEventListener("input", (e) => { if (e.target.id === "wff-q") state.wfDraft.q = e.target.value; });
  $("#wf-filters").addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !dd) { e.preventDefault(); e.stopPropagation(); state.wfFiltersOpen = false; renderFilterForm(); $("#wf-filter-btn").focus(); }
  });

  function setWorkflow(open) {
    state.wfOpen = open;
    renderWorkflow();
    (open ? $("#wf-title") : $("#wf-toggle")).focus();
  }
  $("#wf-toggle").addEventListener("click", () => setWorkflow(!state.wfOpen));
  $("#wf-close").addEventListener("click", () => setWorkflow(false));
  wf.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn || btn.getAttribute("aria-disabled") === "true") return;
    switch (btn.dataset.action) {
      case "wf-review": case "wf-view": openReview(); break;
      case "wf-inbox": {
        // Same task, opened from the Inbox: switch views and open its review panel
        e.preventDefault();
        history.pushState(null, "", "#inbox");
        showView("inbox");
        openPanel();
        announce(`Inbox. Data Change Request Review ${dcr.dcrId} is open in the review panel.`);
        break;
      }
      case "wf-history": state.viewing = btn.dataset.dcr; openReview(`[data-dcr="${btn.dataset.dcr}"]`); break;
      case "wf-clear": applyFilters({ ...WF_DEFAULT }); break;
      case "wf-unfilter": {
        const k = btn.dataset.key, F = { ...state.wfFilter, [k]: WF_DEFAULT[k] };
        const keys = activeFilters(state.wfFilter).map(([x]) => x), i = keys.indexOf(k);
        applyFilters(F);
        const chips = $("#wf-chips").querySelectorAll(".wf-chip__x");
        (chips[Math.min(i, chips.length - 1)] || $("#wf-filter-btn")).focus();
        break;
      }
      case "wf-expand":
        state.wfExpanded = !state.wfExpanded; renderWorkflow();
        $('#wf-list [data-action="wf-expand"]').focus();
        break;
    }
  });
  // Entity tabs: DS Tab Bar with roving focus (only Profile is part of the prototype)
  $("#entity-tabs").addEventListener("keydown", (e) => {
    const tabs = [...e.currentTarget.querySelectorAll("[role=tab]")];
    const i = tabs.indexOf(document.activeElement); if (i < 0) return;
    const k = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    let j = k ? (i + k + tabs.length) % tabs.length : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
    if (j < 0) return;
    e.preventDefault(); tabs.forEach((t, x) => (t.tabIndex = x === j ? 0 : -1)); tabs[j].focus();
  });

  // ---------- Events ----------
  $("#task-rows").addEventListener("click", (e) => { if (e.target.closest("#open-dcr")) openPanel(); });
  $("#task-rows").addEventListener("change", (e) => {
    const cb = e.target.closest("input[data-row]"); if (!cb) return;
    const i = +cb.dataset.row;
    cb.checked ? state.selected.add(i) : state.selected.delete(i);
    cb.closest("tr").classList.toggle("is-checked", cb.checked);
    renderSelection();
  });
  $("#select-all").addEventListener("change", (e) => {
    state.selected = e.target.checked ? new Set(visibleTasks().map(({ i }) => i)) : new Set();
    renderInbox();
  });
  $("#close-panel").addEventListener("click", () => closePanel());
  $("#open-review").addEventListener("click", openReview);
  $("#more-info-toggle").addEventListener("click", (e) => {
    const b = e.currentTarget; const open = b.getAttribute("aria-expanded") !== "true";
    b.setAttribute("aria-expanded", open); $("#more-info-body").hidden = !open;
  });

  function onAction(e) {
    const btn = e.target.closest("[data-action]");
    if (!btn || btn.getAttribute("aria-disabled") === "true" || btn.tagName === "INPUT" || btn.tagName === "SELECT") return;
    const id = btn.closest("[data-id]")?.dataset.id;
    const inDialog = !!btn.closest("#review-dialog");
    switch (btn.dataset.action) {
      case "why": {
        const f = field(id); f.whyOpen = !f.whyOpen;
        inDialog ? renderReview() : renderPanel();
        (inDialog ? review : panel).querySelector(`[data-id="${id}"] [data-action="why"]`)?.focus();
        break;
      }
      case "reject-field": openReason(id); break;
      case "reason-cancel": askCancelReason(id); break;
      case "reason-submit": submitReason(id); break;
      case "acc-toggle": state.accOpen = !state.accOpen; renderReview(); review.querySelector('[data-action="acc-toggle"]')?.focus(); break;
      case "req-resubmit": resubmitAsRequester(btn); break;
      case "reply-open": state.replying = id; renderReview(); $(`#reply-input-${id}`)?.focus(); break;
      case "reply-cancel": askCancelReply(); break;
      case "reply-send": {
        const fid = state.replying, text = (state.replyDrafts[fid] || "").trim(); if (!text) break;
        state.comments.push({ id: ++state.seq, fieldId: fid, kind: "reply", text, at: now(), by: REQUESTER, role: "Requester", attachments: state.proof[`r-${fid}`] || [] });
        delete state.proof[`r-${fid}`]; delete state.replyDrafts[fid]; state.replying = null; renderReview();
        review.querySelector(`.erow[data-id="${fid}"] [data-action="reply-open"]`)?.focus();
        announce(`Reply added to ${field(fid).label}. ${returnedFields().filter((f) => answerOf(f)).length} of ${returnedFields().length} answered.`); break;
      }
      case "req-keep": { const f = field(id); f.value = f.value == null ? f.original : null; renderReview(); review.querySelector(`.erow[data-id="${id}"] [data-action="req-keep"]`)?.focus(); break; }
      case "req-undo": { const f = field(id); f.value = f.sentValue; recheck(f, { immediate: true }); renderReview(); $(`#val-${id}`)?.focus(); break; }
      case "proof-file": $(`#proof-file-${proofKey(btn)}`)?.click(); break;
      case "proof-link": { const k = proofKey(btn); state.addingLink = state.addingLink === k ? null : k; state.linkDraft = ""; state.proofErr = null; renderReview();
        (state.addingLink ? $(`#proof-url-${k}`) : proofBtn(k, "proof-link"))?.focus(); break; }
      case "proof-link-cancel": { const k = proofKey(btn); state.addingLink = null; state.proofErr = null; renderReview(); proofBtn(k, "proof-link")?.focus(); break; }
      case "proof-link-add": addProofLink(proofKey(btn)); break;
      case "proof-remove": {
        const k = proofKey(btn), list = state.proof[k] || [], [gone] = list.splice(+btn.dataset.i, 1);
        renderReview(); proofBtn(k, "proof-file")?.focus();
        announce(`${gone.name} removed.`); break;
      }
      case "reason-chip": case "reason-regen": case "reason-clear": {
        const act = btn.dataset.action, f = field(state.rejecting); if (!f) break;
        const m = state.draftMeta[f.id] || (state.draftMeta[f.id] = { ai: false, chip: null });
        if (act === "reason-clear") { state.drafts[f.id] = ""; m.ai = false; m.chip = null; }
        else {
          if (act === "reason-chip") m.chip = btn.dataset.chip;
          else if (!m.chip && evidenceOf(f)) m.chip = evidenceOf(f).kind; // restoring after Clear brings back the evidence's chip
          const text = draftReason(f, m.chip);
          state.drafts[f.id] = text;
          // A draft built on evidence is the AI's; a chip on a High confidence field is the reviewer's own pick
          m.ai = !!evidenceOf(f); m.generated = text;
        }
        renderReview();
        const ta = $(`#reason-input-${f.id}`); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
        announce(act === "reason-clear" ? "Reason cleared." : act === "reason-regen" ? `AI draft restored: ${state.drafts[f.id]}` : `${m.ai ? "AI draft" : "Reason"} updated: ${state.drafts[f.id]}`);
        break;
      }
      case "unreject": askUnreject(id); break;
      case "add-value": {
        const f = field(id);
        const x = { id: `${f.id}-x${++state.seq}`, of: f.id, value: null };
        state.extra.push(x);
        renderReview();
        const row = review.querySelector(`.erow[data-id="${x.id}"]`);
        scrollWithin($("#review-main"), row);
        $(`#val-${x.id}`).focus({ preventScroll: true });
        announce(`New ${f.label} row added below. Choose a value.`);
        break;
      }
      case "add-attr-value": {
        const r = state.newAttrs.find((e) => e.id === id);
        const n = { id: `attr${++state.seq}`, attr: r.attr, current: null, value: null };
        state.newAttrs.splice(state.newAttrs.indexOf(r) + 1, 0, n);
        renderReview();
        $(`#val-${n.id}`).focus();
        announce(`New ${r.attr} row added below.`);
        break;
      }
      case "remove-attr-value": {
        const r = state.newAttrs.find((e) => e.id === id), i = state.newAttrs.indexOf(r);
        state.newAttrs.splice(i, 1);
        renderReview();
        const next = state.newAttrs.filter((e) => e.attr === r.attr)[0];
        (next ? $(`#val-${next.id}`) : $("#val-__addattr")).focus();
        announce(next ? `${r.attr} row deleted.` : `${r.attr} removed from this request. It is back in Add attribute.`);
        break;
      }
      case "remove-value": {
        const x = state.extra.find((e) => e.id === id), f = field(x.of);
        state.extra = state.extra.filter((e) => e.id !== id);
        renderReview();
        review.querySelector(`.erow[data-id="${f.id}"] [data-action="add-value"]`)?.focus();
        announce(`Added ${f.label} value deleted.`);
        break;
      }
      case "revert": {
        const f = field(id); f.value = baseOf(f); recheck(f); renderReview();
        $(`#val-${id}`)?.focus(); announce(`${f.label} reverted to the requester's value.`);
        break;
      }
      case "show-comments": {
        const c = state.comments.filter((x) => x.fieldId === id).pop();
        if (c) { const el = $(`#cmt-${c.id}`); scrollWithin($("#rail-list"), el); flash(el); flash(review.querySelector(`.erow[data-id="${id}"]`)); el.focus({ preventScroll: true }); }
        break;
      }
      case "goto-row": {
        const fid = btn.dataset.field;
        const row = review.querySelector(`.erow[data-id="${fid}"]`);
        scrollWithin($("#review-main"), row); flash(row); flash(btn.closest(".cmt"));
        (row.querySelector('[data-action="unreject"], [data-action="reject-field"]') || row).focus({ preventScroll: true });
        break;
      }
      case "hist-toggle": {
        const fid = btn.closest("[data-hfield]").dataset.hfield;
        state.histOpen.has(fid) ? state.histOpen.delete(fid) : state.histOpen.add(fid);
        renderReview();
        review.querySelector(`[data-hfield="${fid}"] [data-action="hist-toggle"]`).focus();
        break;
      }
      case "hist-all": {
        const h = historyFor(state.viewing), all = state.histOpen.size === h.fields.length;
        state.histOpen = all ? new Set() : new Set(h.fields.map((f) => f.id));
        renderReview(); review.querySelector('[data-action="hist-all"]').focus();
        announce(all ? "All histories collapsed." : "All histories expanded.");
        break;
      }
      case "hist-cmt": showComments(btn.dataset.ids.split(",")); break;
      case "hist-goto": {
        const fid = btn.dataset.field, step = `hstep-${fid}-${btn.dataset.stage}`;
        state.histOpen.add(fid); renderReview();
        const el = $(`#${step}`);
        scrollWithin($("#review-main"), el); flash(el);
        (el.querySelector(".hist-cmt") || review.querySelector(`[data-hfield="${fid}"] [data-action="hist-toggle"]`)).focus({ preventScroll: true });
        break;
      }
      case "toggle-org": state.orgOpen = !state.orgOpen; renderReview(); review.querySelector("[data-action='toggle-org']").focus(); break;
      case "reject-request": askComment({ kind: "request", from: btn.dataset.from }, "Rejecting the whole request. It goes back to the requester."); break;
      case "merge-next": focusNextToCheck(); break;
      case "retry-submit": submitDecision(state.submit.kind); break;
      case "draft-discard": discardDraft(); break;
      case "load-retry": retryLoad(); break;
      case "draft-show": {
        const first = draftChanges()[0];
        const row = first && review.querySelector(`.erow[data-id="${first.id}"]`);
        if (!row) break;
        review.querySelectorAll(".draft-dot").forEach((d) => { d.classList.remove("is-pulse"); void d.offsetWidth; d.classList.add("is-pulse"); });
        row.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
        (row.querySelector('[data-action="unreject"], .erow__input:not([readonly]), .dd__trigger') || row).focus({ preventScroll: true });
        announce(`${draftChanges().length === 1 ? "1 row" : `${draftChanges().length} rows`} in your draft: ${draftChanges().map((c) => c.label).join(", ")}.`);
        break;
      }
      case "merge-keep": {
        state.merge.checked.add(id);
        renderReview();
        const left = toCheck().length;
        focusNextToCheck(`${field(id).label} kept. ${left ? `${left} ${left === 1 ? "change" : "changes"} left to check.` : "All changes affected by the merge are checked."}`);
        break;
      }
      case "approve": case "resubmit": {
        if (loadingNow()) { showActionsNote(btn, `Available once all ${state.loading.total} changes have loaded.`); break; }
        if (checkingAny()) { showActionsNote(btn, `Checking the signal for ${checkingAny().label}. One moment.`); break; }
        const c = toCheck().length;
        if (c) { blockedByMerge(btn, `Check the ${c === 1 ? "change" : `${c} changes`} affected by the merge first.`); break; }
        const bad = blockingRows();
        if (bad.length) {
          bad.forEach((it) => state.touched.add(it.id));
          renderReview();
          const first = $(`#val-${bad[0].id}`);
          scrollWithin($("#review-main"), first.closest(".erow")); first.focus({ preventScroll: true });
          announce(`Fix ${bad.length === 1 ? "1 field" : `${bad.length} fields`} before you ${btn.dataset.action}.`);
          break;
        }
        const kind = btn.dataset.action === "approve" ? "approved" : "resubmitted";
        const risky = state.fields.filter((f) => !f.done && !f.accepted && f.status !== "rejected" && f.confidence === "review");
        if (!risky.length) { submitDecision(kind); break; }
        confirmOverride(risky, kind, btn);
        break;
      }
      case "next-flag": {
        const list = flaggedFields(); if (!list.length) break;
        goToFlag(list[(list.findIndex((f) => f.id === state.flagAt) + 1) % list.length]);
        break;
      }
    }
  }
  // Stage 1: applying a change whose signal says Needs review asks once, naming the field and its reason.
  // Only Needs review triggers it (No signal has no evidence against the change), so it stays rare.
  async function confirmOverride(risky, kind, btn) {
    const one = risky.length === 1, verb = kind === "approved" ? "Approve" : "Send back";
    const ok = await confirmDialog({
      title: one ? `${risky[0].label} still needs review` : `${risky.length} changes still need review`,
      text: kind === "approved"
        ? `Approving applies ${one ? "it as it is" : "them as they are"}. Check ${one ? "it" : "them"} first, or approve anyway.`
        : `Sending back accepts ${one ? "it as it is" : "them as they are"}; accepted changes are applied when the DCR is approved. Check ${one ? "it" : "them"} first, or send back anyway.`,
      list: risky.map((f) => `<strong>${esc(f.label)}</strong> · ${f.value == null ? "Removed" : esc(f.value)}: ${esc((f.reasons.find((r) => r.kind === "against") || f.reasons[0]).text)}`),
      cancel: `Go to ${risky[0].label}`, ok: `${verb} anyway`,
    });
    if (ok) { state.warned = true; submitDecision(kind); return; }
    if (xLastValue !== "cancel") return; // Esc: back to the button
    if (!btn.closest("#review-dialog")) { openReview(); }
    goToFlag(risky[0]);
  }
  panel.addEventListener("click", onAction);
  review.addEventListener("click", onAction);
  review.addEventListener("change", (e) => {
    const el = e.target.closest("input.erow__input"); if (!el) return;
    if (el.readOnly) return;
    const it = item(el.closest("[data-id]").dataset.id);
    state.touched.add(it.id);
    if (it.isExtra || it.isNew) it.ref.value = el.value.trim() || null;
    else it.value = el.value.trim() === "—" ? null : el.value;
    if (!it.isExtra && !it.isNew) recheck(it);
    // "change" fires as focus leaves the box: re-render after focus has moved, then put focus (and any
    // half-typed text in the next box) back where the reviewer went, not on the box they just left.
    setTimeout(() => renderReviewKeepFocus(it.id), 0);
  });
  function renderReviewKeepFocus(fallbackId) {
    const a = document.activeElement;
      const key = !a || !review.contains(a) ? null
        : a.id ? `#${CSS.escape(a.id)}`
        : a.dataset.action && a.closest("[data-id]") ? `[data-id="${a.closest("[data-id]").dataset.id}"] [data-action="${a.dataset.action}"]` : null;
      const typed = a && a.matches("input.erow__input") ? { v: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
      renderReview();
      const back = key ? review.querySelector(key) : null;
      if (back) {
        if (typed && back.value !== typed.v) { back.value = typed.v; back.dispatchEvent(new Event("input", { bubbles: true })); }
        back.focus({ preventScroll: true });
        if (typed) try { back.setSelectionRange(typed.s, typed.e); } catch (_) {}
      } else if (!a || !review.contains(a) || a === document.body) $(`#val-${fallbackId}`)?.focus();
  }
  review.addEventListener("input", (e) => {
    const el = e.target.closest("input.erow__input"); if (!el || el.readOnly) return;
    const li = el.closest("[data-id]"), it = item(li.dataset.id);
    const r = shownMsg(it, el.value);
    const old = $(`#msg-${it.id}`);
    if (old) old.outerHTML = msgHTML(it.id, r);
    r && r.level === "error" ? el.setAttribute("aria-invalid", "true") : el.removeAttribute("aria-invalid");
  });
  const proofKey = (el) => el.closest("[data-proof-for]")?.dataset.proofFor;
  // The main box's controls live in the + menu, so focus goes back to its text instead
  const proofBtn = (k, act) => k === "main" ? $("#comment-input") : review.querySelector(`[data-proof-for="${k}"] [data-action="${act}"]`);
  function addProofLink(fid) {
    const el = $(`#proof-url-${fid}`), raw = (el?.value || "").trim();
    let ok = false; try { const u = new URL(raw); ok = /^https?:$/.test(u.protocol) && u.hostname.includes("."); } catch (e) { ok = false; }
    if (!ok) { state.linkDraft = raw; state.proofErr = { id: fid, text: "Enter a full link, starting with https://" }; renderReview(); $(`#proof-url-${fid}`)?.focus(); return; }
    (state.proof[fid] = state.proof[fid] || []).push({ kind: "link", name: hostOf(raw), url: raw });
    state.addingLink = null; state.linkDraft = ""; state.proofErr = null; renderReview();
    proofBtn(fid, "proof-link")?.focus();
    announce(`Link to ${hostOf(raw)} added.`);
  }
  review.addEventListener("change", (e) => {
    const inp = e.target.closest && e.target.closest("input[data-proof-file]"); if (!inp) return;
    const fid = inp.dataset.proofFile, file = inp.files && inp.files[0]; inp.value = "";
    if (!file) return;
    if (!PROOF_TYPES.test(file.name)) {
      state.proofErr = { id: fid, text: `${file.name} can't be attached. Use a PDF, PNG, JPG or DOCX.` };
    } else if (file.size > PROOF_MAX) {
      state.proofErr = { id: fid, text: `${file.name} is ${fileSize(file.size)}. Files must be 10 MB or less.` };
    } else {
      (state.proof[fid] = state.proof[fid] || []).push({ kind: "file", name: file.name, size: file.size, url: URL.createObjectURL(file) });
      state.proofErr = null; announce(`${file.name} attached.`);
    }
    renderReview(); proofBtn(fid, "proof-file")?.focus();
  });
  review.addEventListener("input", (e) => {
    const t = e.target.closest && e.target.closest("textarea[data-reply]"); if (!t) return;
    state.replyDrafts[t.dataset.reply] = t.value;
    const b = review.querySelector('[data-action="reply-send"]'); if (b) b.disabled = !t.value.trim();
  });
  review.addEventListener("keydown", (e) => {
    const u = e.target.closest && e.target.closest(".proof-edit__url"); if (!u) return;
    const k = proofKey(u);
    if (e.key === "Enter") { e.preventDefault(); addProofLink(k); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); state.addingLink = null; state.proofErr = null; renderReview(); proofBtn(k, "proof-link")?.focus(); }
  });
  // R14: inline rejection reason box
  review.addEventListener("input", (e) => {
    const ta = e.target.closest("textarea[data-reason]"); if (!ta) return;
    const box = ta.closest(".reason"), n = ta.value.length;
    state.drafts[ta.dataset.reason] = ta.value;
    box.querySelector('[data-action="reason-submit"]').disabled = !ta.value.trim();
    box.querySelector('[data-action="reason-clear"]').disabled = !ta.value;
    const m = state.draftMeta[ta.dataset.reason], top = box.querySelector(".reason__top");
    if (m && m.ai) {
      top.querySelector(".reason__tag")?.remove();
      if (ta.value === m.generated) top.insertAdjacentHTML("beforeend", `<span class="reason__tag">${icon("ai", 12)}AI draft</span>`);
      else if (ta.value.trim()) top.insertAdjacentHTML("beforeend", `<span class="reason__tag reason__tag--edited">Edited</span>`);
    }
    const rb = box.querySelector('[data-action="reason-regen"]'); if (rb) rb.hidden = ta.value === aiDraftOf(field(ta.dataset.reason));
    const c = box.querySelector(".reason__count"); c.hidden = n < 900; c.textContent = `${n} / 1,000`;
  });
  review.addEventListener("keydown", (e) => {
    const ta = e.target.closest && e.target.closest("textarea[data-reason]"); if (!ta) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); askCancelReason(ta.dataset.reason); }
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submitReason(ta.dataset.reason); }
  });
  // Esc anywhere else in an open reason box (Attach file, Add link, chips, buttons) cancels the reason, not the whole dialog
  review.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || !e.target.closest) return;
    if (state.rejecting && e.target.closest(`#reason-${state.rejecting}`)) { e.preventDefault(); e.stopPropagation(); askCancelReason(state.rejecting); }
    else if (state.replying && e.target.closest(`#reply-${state.replying}`)) { e.preventDefault(); e.stopPropagation(); askCancelReply(); }
  });
  // Esc with focus outside the box while a reason or reply is open: keep the dialog, cancel the box
  review.addEventListener("cancel", (e) => {
    if (state.resolved) return;
    if (state.rejecting) { e.preventDefault(); askCancelReason(state.rejecting); }
    else if (state.replying) { e.preventDefault(); askCancelReply(); }
  });
  $("#close-review").addEventListener("click", closeReview);
  // + menu in the main comment box: Attach file / Add link
  const cMenu = $("#composer-menu"), cPlus = $("#composer-plus");
  const cItems = () => [...cMenu.querySelectorAll(".composer__item")];
  function composerMenu(open, focusPlus) {
    cMenu.hidden = !open; cPlus.setAttribute("aria-expanded", String(open));
    if (open) cItems()[0].focus(); else if (focusPlus) cPlus.focus();
  }
  cPlus.addEventListener("click", () => composerMenu(cMenu.hidden));
  cMenu.addEventListener("click", (e) => { if (e.target.closest(".composer__item")) composerMenu(false); });
  cMenu.addEventListener("keydown", (e) => {
    const items = cItems(), i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus(); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); items[e.key === "Home" ? 0 : items.length - 1].focus(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); composerMenu(false, true); }
    else if (e.key === "Tab") composerMenu(false);
  });
  document.addEventListener("click", (e) => { if (!cMenu.hidden && !e.target.closest(".composer__add")) composerMenu(false); });
  $("#comment-input").addEventListener("input", syncComposer);
  $("#comment-input").addEventListener("keydown", (e) => { // Enter sends, Shift+Enter adds a line
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (e.target.value.trim()) $("#comment-form").requestSubmit(); }
  });
  $("#comment-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("#comment-input").value.trim(); if (!text) return;
    const attachments = state.proof.main || []; delete state.proof.main; state.addingLink = null; state.proofErr = null;
    state.comments.push({ id: ++state.seq, fieldId: null, kind: "note", text, at: now(), by: me(), role: myRole(), attachments });
    $("#comment-input").value = ""; renderRail(); announce("Comment posted.");
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (document.querySelector("dialog[open]")) return; // dialogs handle their own Esc
    if (view === "inbox" && !panel.hidden) closePanel();
    else if (view === "profile" && state.wfOpen && wf.contains(document.activeElement)) setWorkflow(false);
  });
  $("#toast-view").addEventListener("click", () => {
    toast.hidden = true;
    if (view === "profile") openReview('[data-action="wf-view"]'); // read-only Review DCR
    else openPanel();
  });
  $("#toast-close").addEventListener("click", () => {
    toast.hidden = true;
    (view === "inbox" ? $("#task-table") : toast.classList.contains("toast--suggested") ? $("#val-mode") : ($('#wf-list [data-action="wf-view"]') || $("#profile-main"))).focus();
  });
  document.querySelectorAll(".nav-item").forEach((a) => a.addEventListener("click", (e) => e.preventDefault()));
  function resetDemo() {
    unrejectId = null;
    loadTimers.forEach(clearTimeout); loadTimers = [];
    clearTimeout(saveTimer); saveTimer = null;
    Object.values(checkTimers).forEach(clearTimeout);
    [xdlg, udlg, cdlg, review].forEach((d) => { if (d.open) d.close(); });
    state = freshState(); store.clear();
    panel.hidden = true; toast.hidden = true;
    renderInbox(); renderFilterForm(); renderWorkflow(); renderMode(); renderGrid();
  }
  const reviewTrigger = () => (view === "profile" ? '#wf-list [data-action="wf-review"]' : "#open-dcr");
  $("#reset-demo").addEventListener("click", () => { resetDemo(); $(reviewTrigger()).focus(); });
  // Prototype control: replay a not-happy path from the interaction spec, the same way every time
  const SIMULATE = {
    merged: () => { applyMerge(); $(reviewTrigger()).focus(); openReview(reviewTrigger()); },
    submitFails: () => { state.simFail = 2; $(reviewTrigger()).focus(); openReview(reviewTrigger()); },
    large: () => { $(reviewTrigger()).focus(); startLoading(); openReview(reviewTrigger()); },
    largeFails: () => { $(reviewTrigger()).focus(); startLoading({ failAt: 200 }); openReview(reviewTrigger()); },
    // A draft left yesterday afternoon: Tax ID rejected with a reason, Website and Company Type changed
    draft: () => {
      const y = new Date(); y.setDate(y.getDate() - 1); y.setHours(16, 12, 0, 0);
      field("taxId").status = "rejected";
      state.comments.push({ id: ++state.seq, fieldId: "taxId", kind: "rejection", text: "Keep the Tax ID: it's still needed for filings.",
        at: `${String(y.getDate()).padStart(2, "0")}/${String(y.getMonth() + 1).padStart(2, "0")}/${y.getFullYear()} 04:09 PM` });
      field("website").value = "grotonfalcons.com";
      field("companyType").value = "Public Limited Company (PLC)";
      ["website", "companyType"].forEach((id) => recheck(field(id), { immediate: true })); // the restored values carry their own signal
      store.set({ ...draftData(), savedAt: y.getTime() });
      state.draft = { savedAt: y.getTime(), sig: JSON.stringify(draftData()), status: "saved" };
      renderInbox(); renderWorkflow();
      $(reviewTrigger()).focus(); openReview(reviewTrigger());
    },
  };
  $("#persona").addEventListener("change", (e) => {
    persona = e.target.value;
    if (review.open) closeReview();
    renderWorkflow(); renderInbox();
    announce(persona === "requester" ? `Viewing as the requester, ${REQUESTER}.` : `Viewing as the reviewer, ${REVIEWER}.`);
  });
  $("#compare").addEventListener("change", (e) => {
    display = e.target.value;
    if (review.open && !state.viewing) renderReview();
    if (!panel.hidden) renderPanel();
    announce(display === "score" ? "Showing Iteration 1: confidence as a score. Numbers are demo data." : "Showing Iteration 2: confidence label with reasons.");
  });
  $("#simulate").addEventListener("change", (e) => {
    const run = SIMULATE[e.target.value];
    e.target.value = "";
    if (!run) return;
    resetDemo();
    run();
  });

  // ---------- Boot ----------
  review.addEventListener("input", () => setTimeout(trackDraft, 0)); // typed edits save too, without a re-render
  { const d = store.get(); if (d && d.fields) loadDraft(d); }
  $("#user-avatar").textContent = user.initials;
  hydrateIcons();
  renderProfileStatic();
  renderInbox();
  showView(location.hash.slice(1));
})();
