# Deep functional QA, lane B: "the same action should work the same everywhere"

Build under test: repo at /home/user/kestrel-marketing-cloud (static app, served on 127.0.0.1:8962). Playwright/Chromium, desktop 1440x900 and phone 390x844 (isMobile, hasTouch). No repo file was changed, no git command was run.
Scripts and screenshots: /tmp/claude-0/qa-b/ (scripts `t1*.js` decisions, `t2*.js` campaign control, `t3*.js` keyboard, `tb*.js` builders, `t6*.js` numbers/charts, `t7*.js` deep links, `t8*.js` phone). Raw builder results: `bt-*.json`, `bt2-*.json`; keyboard: `kbd.json`, `enter.json`, `tab.json`; numbers: `numbers.json`; deep links: `dl.out`.

Console errors: **none**. `pageerror` and console `error` were captured on every run (about 90 page sessions) and were empty each time.

## Assumptions
- Seed state as booted (Fernway Outfitters, engine paused with `MC.engine.setSpeed('pause')` so the world does not move under a test). A fresh page was used per scenario so each starts from the same state; "restores prior state" compares `MC.store.getState()` slices.
- Agents are "rules" only: no Claude key, so replies end "Written by rules". Where a reply says "already as short as it can be" that is the rules engine on the seed text, not a bug by itself. I only count a difference when the same words give different behaviour in different places.
- "Toast Undo" is only visible 6 s (kit.js TOAST_MS) unless hovered; I clicked it within that window.
- Typed commands in agent panels/palette routing were left to the lead (brief). Palette is used here only for campaign verbs (item 2) and for the Ctrl+K key itself (item 3).
- 11 builders = SMS, push, email, social, search ad, display ad, form, web pop-up, in-app, landing page, site page. Each was opened through Content > New (form via the Forms tab template, site page via Content > Sites > page > Edit page).

---------------------------------------------------------------------------------------------------

## Ranked findings (most harmful first)

### F1. Inside every builder the keyboard is dead: Ctrl+K opens an invisible/inert palette, then Escape, `?`, `n` and `g`-chords all stop working
- Steps: Content > New > SMS > "Offer" template (also tried email and the form builder). Click the canvas. Press Ctrl+K. Type "pause". Press Escape. Press `?`, `n`, then `g` `h`.
- Happened: `uiStore.drawer` becomes `'search'`, the palette renders (dimmed behind the builder) but `document.activeElement` is the builder's DIV, typing goes nowhere (input value stays ""), Escape does nothing (even after clicking the input), and because `drawer` is stuck on `'search'` every other global key (`?`, `n`, `g`+letter, `/`) is ignored too (palette.js `if (d) return;`). Same on SMS, email and form (all three tested); the cause applies to every `MC.studio.open` builder.
- Should: palette focuses and closes on Escape as on every other route; or Ctrl+K should be ignored while a builder owns the screen.
- Works correctly on: all 13 other contexts (home, goals, plan, inbox, data, campaigns, audiences, content, results, agents, settings, goal page, campaign detail, planner): Ctrl+K opens and focuses `#app-search-input`, Escape closes it.
- Screenshot: /tmp/claude-0/qa-b/builder-ctrlk.png (palette drawn over the dimmed builder, nothing focused). Script: t3b.js, t3c.js.
- Likely cause: `js/studio/editor.js:535` (and `js/studio/b-form.js:521`) set `#app` to `inert` while a builder is open; the palette layer lives inside `#app`, so it cannot take focus or key events. palette.js `usePaletteKeys` (line ~268) still sets `drawer:'search'`.

### F2. Answering a goal question promises Undo but offers none, on all five surfaces
- Steps: Home ("Wave 1 stops on Dec 17..." > "Extend to Dec 29"), Inbox item, Inbox > Decisions, goal page, Home brief pane (also goal pane). Check toast, then check state.
- Happened: the question is answered (`missions.m-lhw.asks[0].status = answered`, campaign end moves to Dec 29) and the toast has **no action**. Three of the five toasts say "Undo restores the previous end date in the campaign", the "Why, and how to undo" panel says "To undo, press Undo", while `MC.catalog.inverse(mission/answer)` is `[]`. The Inbox-item toast says only "Answered: Extend to Dec 29." (different wording from the other four).
- Should: an Undo (the UX standard rule 4 says reversibility is stated and offered) or no promise of one; one wording.
- Works correctly on: approving a proposal from Home/Inbox/Decisions tab (toast with Undo).
- Screenshot: /tmp/claude-0/qa-b/ask-home_AskRow_answer.png, ask-inbox_item_answer.png. Script: t1b.js, t1q.js.
- Code: `js/views/home.js:175-181` (confirmToast with no proposalId), `js/views/inbox.js:413,419` (`toastUndo(label)` with no ids), `js/views/mission.js:768`, `js/app.js:803`; reversibility text from `MC.catalog.askReversibility` (catalog.js ~2578).

### F3. "Approve all low-risk" says it approved N but approves fewer, undoes fewer, and the two places that offer it differ
- Steps A (Inbox): `#inbox-approve-batch` ("Approve all 9 low-risk suggestions") > sheet > "Approve 9". Steps B (Inbox > Decisions): `#approvals-bulk` "Approve all low-risk (11)" > Approve.
- Happened A: message and toast "Approved 9 low-risk." State: 8 applied; `scout-872-3` (New segment "Likely to buy soon") stays pending because the guardrail blocks it ("Blocked by guardrail: Minimum sample", the same block shown if you approve that one alone). Then toast Undo: 7 undone, 1 stays applied, no message (the lifecycle drafts fail `proposal/undo` with "This change can't be made by Lifecycle Manager"). Net: counts in the message are wrong twice.
- Happened B: "Approved 11 low-risk changes. Each can be undone from Applied or History." State: 10 applied, same blocked one pending. No toast, no batch Undo (Inbox gives one). Count is 11 here, 9 in the Inbox because B also approves the two conflicting drafts (`planner-898-1` and `lifecycle-871-0`) that the Inbox holds back as a decision ("would message the same 5,245 people", over the frequency cap). So the same button name approves both halves of a conflict on one tab and refuses to on the other.
- Should: report the real counts ("Approved 8 of 9; 1 held: Minimum sample"), skip or warn on conflicting drafts everywhere, and offer the same batch Undo, reporting partial undo.
- Screenshots: /tmp/claude-0/qa-b/bulk-inbox_batch.png, bulk-decisions_batch.png. Scripts: t1j.js, t1i.js.
- Code: `js/core/catalog.js:2205-2232` (`ctx.info = {approved, skipped}` is computed and thrown away), `js/views/inbox.js:516-520` (`approveBatch` uses `ids.length`), `js/app.js:713-720` and `js/views/console.js:888-892` (approveLow, no toast/Undo), `batchOf` in inbox.js (excludes card members; app.js does not).

### F4. Campaign pause/resume has Undo from the palette and the list, but none from the campaign page or the board card menu; archive/restore/duplicate differ again
| Where | Pause / Resume | Undo offered | Restores exactly |
|---|---|---|---|
| Campaign page `#cmp-pause` / `#cmp-resume` | works | **none** (no toast, no inline) | n/a |
| Board card menu "Pause" / "Resume" | works | **none** | n/a |
| List: select row > bulk bar Pause | works | toast "Paused 1 campaign." + inline Undo | yes (only `ver`/`updatedTick` change) |
| Palette `pause Welcome series` (Enter) | works, also navigates to the campaign | toast Undo | yes (ver/updatedTick only) |
| Goal page | **no control** (only the chip "Pause until Monday" which pauses the goal via a plan change you must Accept) | n/a | n/a |
- Archive: list bulk (toast + inline Undo, restores exact state) and palette `archive Fall Trail` (toast **without Undo**: `actions: []`, although its row says "Undo any time"). Not offered on the campaign page, board card, or goal page. Restore: list bulk "Restore" and palette `restore X` only (palette Undo also missing).
- Duplicate: board menu and campaign page (completed campaigns only) say "Duplicate brief" and just open the planner pre-filled (nothing is created, no Undo needed). The Set-up tab's "Clone with changes" creates a draft and shows "Cloned as a draft." with Undo. Palette has no duplicate/clone/copy verb ("duplicate Welcome series" falls through to "Give to the Planner").
- Should: one verb set (pause, resume, archive, restore, duplicate) with one Undo behaviour on every surface.
- Screenshots: /tmp/claude-0/qa-b/camp-A-pause.png (campaign page, paused, no toast), camp-B-after.png (board), camp-C-pause.png (list, toast+Undo), camp-D-after.png (palette), camp-D-archive-toast.png (palette archive, no Undo). Scripts t2a-t2f.
- Code: `js/views/campaigns.js:311-318` (`runMenu`: dispatch, no toast) and `:1075` (`status()` in DetailHeader: dispatch, no toast); `js/core/commands.js:464-468` (archive/restore dispatch `bulk/apply`, which has `inverse: []`, bulk.js:173, so `K.run` finds no undo); `js/core/commands.js:427,438,445` (pause/resume get Undo from `catalog.inverse`).

### F5. Decision-card Undo can silently undo only half, and shows no error
- Steps: Inbox (or Home brief pane) decision card "Standard shipping cutoff... and Abandoned checkout..." > "Both". Click toast Undo.
- Happened: toast "Decided: Both. Both proposals are settled." with Undo. After Undo: `planner-898-1` undone, `lifecycle-871-0` still applied; the draft campaign it created remains. No error toast. For "Send shipping cutoff first": Undo undoes the approved one, but the other stays `rejected` ("held"), not back to pending, though the toast promised "settled" not "gone".
- Should: undo all or say what could not be undone.
- Works correctly on: the single Approve toast on Home (kind `undo`) reports "Couldn't undo: ..." on failure.
- Code: `js/ui/kit.js:968-972` (`kind:'run'`: the return value of `a.run()` is ignored), while `kind:'dispatch'` and `kind:'undo'` show "Couldn't undo"; `js/views/inbox.js:272-274` (`toastUndo` returns `{ok:false,error}` that nobody reads). Same silent failure for F3's batch Undo.
- Screenshot: /tmp/claude-0/qa-b/both-undo.png. Scripts: t1e.js, t1f.js, t1g.js.

### F6. Two different agents behind "the builder's agent input" in six of the eleven builders, with different vocabularies; landing page and site page have none of the second
- Steps: open each builder, type the eight phrases (table below). In email, web pop-up, in-app, landing page, form and site page the top "Ask the agent" bar (`#st-ask`) is a layout-rules agent ("I did not understand that yet. Try: Make the hero shorter; Move the offer above the products...") and the separate "Agent" pane (`#cp-toggle-builder`, `#cp-in-builder`) is the copy agent. In SMS, push, social, search ad and display ad the Ask bar hands over to the pane (one agent).
- Happened: "make it shorter", "warmer", "make three versions", "check this", "undo" all return "I did not understand that yet" from the bar in the six canvas builders, but get real answers from the pane in the same builder. Landing page and site page have no Agent pane at all (`#cp-toggle-builder` absent), so copy commands cannot work there; the form builder's bar is a "Draft" box that rewrites the form from the sentence you type (see table row form: "make it shorter" and "add their first name" and "translate to Spanish" each changed the form).
- Should: the same phrase reaches the same agent in every builder (or the bar says "layout only, ask the Agent for words").
- Screenshots: /tmp/claude-0/qa-b/bt2-email-bar-make_it_shorter.png (bar says not understood), email-pane.png (pane answers). Scripts: tb.js, tb2.js, p17.js.
- Code: `js/studio/agent.js:180-191` (layout rules, `EXAMPLES` line 15) vs `js/core/threads.js:439+` (`b-shorten`, `b-warm`, `b-variants` skills with `inB(ctx)`), `js/ui/companion.js:405`.

### F7. In builders, typed "undo", "add a link", "translate to Spanish" and "add their first name" go nowhere useful, with different symptoms per builder
- "undo": never undoes (all 11); the pane answers with the help blurb ("I can shorten it, make it warmer..."), the layout bar says "did not understand". The builder does have Undo (`#st-undo`, Ctrl+Z) and it works.
- "add a link": the generic help blurb everywhere; SMS has a dedicated "Add link" button (`#bld-add-link`) that works, so the typed phrase and the button disagree.
- "translate to Spanish": answers "Which campaign should I translate?" with the campaign list, in a builder where a design is open (SMS, push, social, ads, email pane, web, in-app, form).
- "add their first name": answers with an audit of "6 live blocks use a merge field with no fallback" (library-wide), not about the open design, on all pane builders; in the form builder bar it adds a question (see table).
- Should: act on the open design, or say plainly what it cannot do here.
- Evidence: table below; JSON in bt2-*.json.

### F8. Content tabs and Library filters are not in the address; a copied link or reload loses them (other pages do keep them)
- Steps: Content > click Brand (or Assets, Insights); copy `location.href`; open it in a new page. Same for Library > SMS type chip, "List" layout, "Parts" view.
- Happened: `location.hash` stays `#content` after clicking Brand/Assets/Insights and after changing type/layout/view; reload shows Library. Scripted over 52 views: only `content` tabs 1-3 (and the Library filters) fail to restore.
- Should: `#content?tab=brand` etc. (the address does carry `tab` when you arrive with it: `MC.nav.go('content',{tab:'library'})` writes `#content?tab=library`).
- Works correctly on: Audiences tabs, Results tabs (reports, dashboards, funnels, cohorts, alerts, experiments), Agents tabs, Data tabs, Settings sections, campaign detail tabs and modes, goal page, goal page with pane, audience row (`?segmentId=`).
- Script: t7.js, t7c.js, t7d.js (output dl.out).
- Code: `js/views/content.js:859` (`setTab` writes only `memo.tab` and local state, never `setFocus`).

### F9. Dismiss / "Not now" / Create differ by surface; some give no feedback at all
- Inbox proposal "Not now" (inside "Why, cost and undo"): proposal becomes `rejected`, toast "Dismissed for now. The agent will wait a day...", **no Undo**.
- Inbox question "Not now": different meaning (defer, stays in inbox).
- Inbox > Decisions card "Dismiss" menu: ProposalCard path.
- Audiences > Scout suggestions: "Dismiss" rejects silently (no toast, no Undo, card just vanishes); "Create segment" gives no confirmation either (on guardrail block it shows an inline "Blocked by guardrail: Minimum sample" only).
- Home suggestion rows (`PropRow`): Approve and Details only, no decline.
- Content message compose: "Approve" shows "Approved. The agent applies it now." (message only, no Undo); Forms builder shows its own Approve/Run it as a test.
- Should: one verb pair with the same feedback and Undo (or no Undo for rejects, stated the same everywhere).
- Code: `js/views/audiences.js:871-886` (`approve`/`dismiss` dispatch only), `js/views/inbox.js:56`, `js/views/home.js:199-205` (PropRow), `js/views/content.js:591`.
- Screenshots: /tmp/claude-0/qa-b/dec2-audiences_scout_Dismiss.png, decl-inbox_Not_now_on_proposal.png.

### F10. Agent-panel decisions go stale: the Home brief keeps live buttons for something already decided elsewhere
- Steps: Inbox > answer "Extend to Dec 29". Home > open the brief pane (`#cp-toggle-home`).
- Happened: the brief still lists "Wave 1 stops on Dec 17..." with enabled "Extend to Dec 29 / Leave the end date" buttons. Clicking "Leave the end date" is refused with a toast "That question has already been answered." (state unchanged). The decision card in the same pane, by contrast, switches to "Decided. Both proposals are settled." (`cardIsOpen` check in inbox.js `DecisionCard`).
- Should: the ask part checks open state like the card does and shows "Answered".
- Screenshots: /tmp/claude-0/qa-b/brief-stale.png, brief-stale-click.png. Scripts t1c.js, t1d.js.

### F11. "How did you get this?" and "View as table": always open with content, but not keyboard-closable
- All 22 figure buttons tested (home 5, goal 1, campaign overview 2 and results 2, audiences 10, results 2) open the page pane with a real turn. None closes with Escape: focus stays on the figure (`activeElement` = `.fig`), and the pane only closes on Escape when focus is inside it (companion.js `onKeyDown` on the aside). After closing, focus lands on `cp-strip-on`, not on the figure.
- "View as table": 15 toggles tested; each shows a real `<table>` (e.g. Home revenue: 32 rows with caption). It is an `aria-pressed` toggle, so Escape does nothing; the label flips to "View as chart".
- Should: move focus into the pane on open (and back to the figure on close), or let Escape close it from the figure.
- Scripts: t6.js, t6b.js; data numbers.json.

### F12. Undo returns the suggestion to "undone", not to "pending", and its sentence overpromises on old items
- After approve + Undo from any surface the proposal is `undone` (not re-decidable, gone from Inbox/Decisions "Needs you"); `inverse` diff shows status, decidedTick, appliedTick, created ids etc. changed. Consistent across surfaces, but not "exact prior state". World slices (campaign list, segments) do return to prior.
- The brief says "Older than 3 days, so these can't be undone here" (decisions.js:219) for two 17-day-old guard actions while `MC.catalog.reversibility` says "Can be undone. Undo lets 52 people be messaged again." and Applied list shows a disabled Undo with title "Permanent since 07:00. The undo window has ended." (`proposal/undo` also refuses). Three different statements for one item.
- Script: t1n.js, t1o.js, t1p.js.

### F13. Goal pause/resume: Inbox "On the loop" gives no Undo; palette gives Undo; goal page and Goals list have no pause control
- Inbox > Pause on the loop row: toast "Paused. Reply to steer, or resume it." (no action). Resume: "Back on." The palette's "Pause the goal" has Undo. Goal page: only the chip "Pause until Monday" (becomes a plan change you accept, "paused until Dec 21").
- Code: `js/views/inbox.js:464` (toast with `[]`), `js/core/commands.js:660-661`.
- Script: t2e.js.

### F14. Landing page and site page builders autosave; every other builder uses Save + a "not saved" prompt; Save gives no confirmation anywhere; Escape never closes a builder
- Landing page and site page: Save button already reads "Saved", closing never prompts. All others: "Save", closing shows "You have changes that are not saved. Save and close / Discard / Keep editing" (form: "Save and leave"). Save itself changes the label to "Saved" only; no toast in any of the 11 (`MC.uiStore.getState().toasts` empty).
- Escape does nothing in any builder (the "Close" button and `#st-close` are the only ways out).
- Code/Script: tb3.js (output printed per type).

### F15. New-goal box: Enter inserts a newline; every other agent input sends on Enter
- Press `n` > type a goal > Enter: textarea gets "\n". Needs Ctrl+Enter (documented in K.SHORTCUTS "goal-submit"). Enter sends in all 13 page/goal/home panes, builder Ask bar and pane, inbox Reply and Steer.
- Script: t3d.js, t3e.js.

### F16. Stale focus leaks in the address and history
- Open a goal, then Campaigns > list: `#campaigns?id=c-lhw&mode=list` (an `id` from a previous detail view stays in the URL for list/calendar/always-on/experiments/offers/rules).
- `uiStore.missionFocus` stays `m-lhw` after leaving the goal page (`route campaigns/m-lhw`).
- Open Help (`?`), press browser Back: the previous entries each show `?help=screen` in the address (help drawer stays open across history steps).
- Tab changes inside a page and the help drawer are not history entries (Back skips them); route and campaign-detail changes are. Forward replays correctly.
- Script: t7b.js (STEP/BACK/FWD log), dl.out.

### F17. Phone: email builder top bar overlaps; otherwise parity
- 390x844 email builder: the Save button sits on top of the Desktop/Tablet/Phone switcher (cut off). Screenshot /tmp/claude-0/qa-b/bt2-email-m-bar-make_it_shorter.png.
- Palette on phone is reached by More > Search, which is the last item of a long sheet that starts with the New list; once open it works (pause > toast Undo > restores).
- Parity confirmed on phone for: Home approve (toast Undo, 51x51 px target), answer ask (no Undo, as desktop), Inbox approve and batch, campaign page pause/resume, board menu, list bulk archive (Undo), SMS and email builders (same table as desktop). No horizontal overflow (scrollWidth 390).

---------------------------------------------------------------------------------------------------

## Tables

### Surface x action: decisions and suggestions (item 1) and Undo (item 4)
| Surface | Approve proposal | Decline | Answer goal question | Approve all low-risk | Undo offered |
|---|---|---|---|---|---|
| Inbox, All/Questions/Reviews | toast "Approved: title" + Undo (kind run) | "Not now" in Details: rejected, toast, no Undo | toast, **no Undo**, text differs | sheet + toast Undo; claims 9, does 8 | toast only |
| Inbox decision card | pick option: toast + Undo (partial on "Both") | "Hold both" | n/a | n/a | toast, partial |
| Inbox > Decisions tab | toast "Approved: title" + Undo (kind dispatch) | "Dismiss" menu | button, toast no Undo | inline sentence only; claims 11, does 10; approves conflicting drafts | toast for single; none for batch |
| Home list | toast + Undo (kind undo) | **none** | toast, no Undo | n/a | toast |
| Home brief pane | decision card only | hold both | buttons go stale after resolving elsewhere | n/a | toast (card) |
| Goal page / goal pane | n/a | n/a | toast, no Undo | n/a | none |
| Campaign page | "Review in the inbox" link only | n/a | n/a | n/a | n/a |
| Audiences scout card | "Create segment"/"Approve": no feedback | "Dismiss": silent | n/a | n/a | none |
| Content compose | "Approve": message text only | n/a | n/a | n/a | none |
| Agents page | hints "N suggestions to approve" (text only, no approve in place) | | | | |
After approve then Undo on every surface the proposal is `undone` and campaign/segment slices return to prior (campaign list, segment count); it never returns to pending. "Sign off" (high risk, two people) not exercised: see "could not test".

### Campaign control x surface (item 2) is the table in F4.

### Keyboard x route (item 3). Every cell identical except the builder column
Keys: Ctrl+K and Meta+K open palette; Escape closes it; `/` opens palette; `?` opens help; `n` opens New goal; Escape closes each; chords `g` + `h g p a d c u o r e s` (= MC.commands.GOTO).
| Context | Ctrl/Meta+K | Esc closes palette | `/` | `?` + Esc | `n` + Esc | g+h/g/p/a/d/c/u/o/r/e/s |
|---|---|---|---|---|---|---|
| home, goals, plan, inbox, data, campaigns, audiences, content, results, agents, settings | ok | ok | ok | ok | ok | all 11 ok (`g p` lands on `#goals/budget`, route name `missions`) |
| goal page m-lhw | ok | ok | ok | ok | ok | ok |
| campaign detail c-lhw | ok | ok | ok | ok | ok | ok |
| campaign planner | ok | ok | ok | ok | ok | ok |
| **builder (SMS, email, form tested)** | opens, **not focusable** | **no** | **drawer stuck** | **dead** | **dead** | **dead** (F1) |
Other keyboard checks: Tab order is identical on all 13 routes (skip link, then 15 rail stops, then main; every stop had a visible ring; no hidden stops; script t3f.js). Enter sends in every agent input (13 panes, builder Ask bar and pane, inbox Reply, Steer), except the New-goal box (F15). The campaign planner has no agent pane entry (`#cp-toggle-*` absent).

### Builder x command (item 5), typed into the builder agent input (Enter), reply and whether a change shows on the preview
Legend: P = pane/copy agent reply, B = layout bar reply. "lands" = a pending change appears and Keep changes the preview. "help" = the generic "I can shorten it, make it warmer... Which?" blurb. "NU" = "I did not understand that yet. Try: Make the hero shorter..." (layout bar).
| Builder | make it shorter | warmer | make three versions | check this | add a link | add their first name | translate to Spanish | undo |
|---|---|---|---|---|---|---|---|---|
| SMS | lands (95>84 chars, Keep/Drop) | lands (84>94) | 2 variants, pick > lands | review, nothing to fix | help | audit of 6 blocks | "Which campaign?" | help |
| Push | "already as short as it can be" | "already reads the way you asked" | 2 variants | review | help | audit of 6 blocks | "Which campaign?" | help |
| Social | "already as short" | "already reads" | 1 variant | review | help | audit | "Which campaign?" | help |
| Search ad | "already as short" | "already reads" | "not enough in the headline 1 to make versions" | review | help | audit | "Which campaign?" | help |
| Display ad | "already as short" | "already reads" | 1 variant | review | help | audit | "Which campaign?" | help |
| Email: Ask bar | NU | NU | NU | NU | NU | NU | NU | NU |
| Email: Agent pane | "already as short" (subject empty) | "already reads" | "not enough in the subject line" | review pinned on frame (image width) | help | audit | "Which campaign?" | help |
| Web pop-up: bar | NU | NU | NU | NU | NU | NU | NU | NU |
| Web pop-up: pane | "already as short" | "already reads" | 3-way headline versions | review | help | audit | "Which campaign?" | help |
| In-app: bar | NU (all 8) | | | | | | | |
| In-app: pane | same as web pop-up | | | | | | | |
| Landing page: bar | NU (all 8) | | | | | | | |
| Landing page: pane | **no pane exists** | | | | | | | |
| Form: bar ("Draft") | rewrites form from the sentence (1 question + permission line) | same | same | same | same | **changes the form** (2 questions) | **changes the form** | no reply |
| Form: pane | "already as short" | "already reads" | "not enough in the question 1" | review | help | audit | "Which campaign?" | help |
| Site page: bar | NU (all 8) | | | | | | | |
| Site page: pane | **no pane exists** | | | | | | | |
Other actions (pane builders: SMS, push, social, search ad, display ad, email, web pop-up, in-app, form; "Do it for me" and Keep/Drop all not available where there is no pane):
| Action | SMS | push | social | ad (both) | email | web | in-app | form | landing | site |
|---|---|---|---|---|---|---|---|---|---|---|
| Keep (single) lands on preview | yes | n/a (no pending) | n/a | n/a | n/a | n/a | n/a | n/a | no pane | no pane |
| Drop (single) restores | yes | n/a | n/a | n/a | n/a | n/a | n/a | n/a | no pane | no pane |
| "Do it for me" (`#cp-delegate`) | yes: 1 part | yes: 2 parts | yes | yes | yes: 6 parts | yes: 2 parts | yes | yes (no Keep all bar) | **absent** | **absent** |
| Keep all lands / Drop all restores | yes / yes | yes / yes | yes / yes | yes / yes | yes / yes | yes / yes | yes / yes | not shown | n/a | n/a |
| Save | button >"Saved", no toast | same | same | same | same | same | same | same | already "Saved" (autosave) | same |
| Discard prompt on close | yes | yes | yes | yes | yes | yes | yes | yes ("Save and leave") | no prompt | no prompt |
"n/a" = the rules agent returned "already as short as it can be", so there was no pending change to Keep or Drop in that builder with the seed text; Keep/Drop/Keep all/Drop all were still exercised through "Do it for me" in sms, push, web and email (script tb4.js: delegate changed the preview, Drop all restored it exactly). Phone (390x844): SMS and email (bar and pane) give the same results as desktop.

### Numbers and charts (item 6)
- "How did you get this?" (`button.fig`): 22/22 open with content on home, goal page, campaign overview/results, audiences, results. 0/22 close with Escape from the figure (F11).
- "View as table": 15 toggles on home, campaign detail (overview/results/budget), results (overview, channels, reports, experiments), plan. All render a table; none "closes" with Escape (toggle semantics).
- Charts without a toggle in the places checked: content page images are pictures, not charts; data-model diagram has its own table below; Agents sparklines (decorative).

### Deep links (item 7)
Checked 52 views by reload of the copied URL (route, tab, focus, selected tab): 46 identical, 6 flagged, of which 4 are real (Content tabs Brand, Assets, Insights and Library filters, F8) and 2 are default-value noise. Goal page `#goals/m-lhw`, campaign detail with tab (`#campaigns?id=c-lhw&mode=detail&tab=budget`), audience (`?segmentId=`), settings (`#settings/people`), Inbox tabs, `?help=screen` all reload to the same view. Browser Back/Forward: see F16.

---------------------------------------------------------------------------------------------------

## What I could not test, and why
- **High-risk "Sign off" (two approvers)**: needs a named persona and a pending high-risk proposal; the seed has none (all pending are low/medium). Read only: Inbox shows "Sign off" with toast "Signed off... needs a second approver" and no Undo (inbox.js:424); the Decisions tab (`app.js:648-650`) shows "Approved:" with an Undo for the first sign-off of a high-risk item, which is not an approval. Unverified at runtime.
- **Content compose "Approve" on a message-level suggestion** (content.js:591) and **Forms "Approve"** (`#fm-prop-approve`): no matching pending proposal in the seed message to click; behaviour above is from code.
- **Agent panels other than Home, goal, page-agent panes and builder pane**: the campaign planner has no pane; Ask panel (`MC.ui.openAsk`) not driven beyond the palette's "Give to the Planner" (typed routing is the lead's lane).
- **Real Claude responses**: no key/network; all replies are rules output, so "polish" differences were not observable.
- **Time-based behaviour**: engine was paused; I did not test what happens when proposals expire or the undo window closes during a session beyond the 17-day-old items.
- **Platform-specific keys**: Cmd on macOS was simulated with Playwright `Meta+k` only (works); the on-screen iOS keyboard (keyboard.js) not exercised.
- **Palette Tab-verbs (Tab on an object row)**: exists in the code (commands.js:K.verbs) and offers Pause/Resume only for campaigns; not exercised through the UI.
- **Inbox tab state in the address**: `#inbox` is the same address for Inbox/Decisions/Rules, and in a second browser profile Decisions was shown selected after opening it, so I could not tell whether that tab is chosen by a default or by stored state. Not ranked.
