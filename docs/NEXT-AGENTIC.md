# Next round: from passive to active agents (handoff plan, Dec 7)

The user asked for this round on Dec 7: "Right now everything feels so passive." The aim is more active agentic engagement
for the marketer, inside each app and as overarching guidance across the product. This file is the brief for the next
session. Read it after CLAUDE.md, docs/AGENTIC.md and docs/AGENTS-V2.md.

## 1. Where we are (build 2026.12.07-3, main)
- **Agents exist and do real work.**
  - There is a team of 11 roles (docs/AGENTS-V2.md).
  - Goals: missions, a plan and a route (js/core/missions.js, js/ui/route.js).
  - Asks and approvals (js/views/inbox.js, ApprovalsPage).
  - The autonomy dial (js/core/autonomy.js).
  - On-request skills from anywhere (`MC.ask.skill`, js/core/ask.js).
  - Command palette (js/core/commands.js).
  - Claude fleet with a rules fallback (js/ai/*, docs/AI-FLEET.md).
- **Every content type has a visual builder.**
  - Email, SMS, push, social, search ad, display ad, forms, web pop-up and in-app.
  - All share one shell: js/studio/builder.js plus b-*.js.
  - Each has a one-shot "Ask the agent" bar.
- **Nothing reaches a customer.** No sending provider is connected; the data is the Fernway sample world plus real form
  submissions.

## 2. Why it feels passive (diagnosis from the code and screens)
1. **Agents talk in places you have to visit.** Proposals, asks and reviews wait in the inbox, Approvals, a goal's route or
   Run history. When you are working in a builder or on a report, no agent is with you.
2. **One-shot, not a conversation.** The builders' Ask bar and `MC.ask` answer once and stop. You cannot reply, push back,
   or say "shorter, and keep the price".
3. **No presence while you work.** The agents never visibly look at what you are looking at, point at something on the
   canvas, or work beside you on the same object. Their work arrives finished, as a card.
4. **They wait for a cadence, not for a moment.** Agents run on ticks. They do not react to what you just did: you saved,
   paused on a page, tried to publish, or an important number moved.
5. **Answers are text.** When an agent answers, you get words plus a link. You do not get the chart, the before-and-after,
   the segment with its live count, or a button to do the thing.
6. **Learning is invisible.** Edits to agent drafts in the builders are not captured as preferences, so the agents never
   say "you usually cut my intros; I've done that".

## 3. What the field is doing (research summary, Dec 2026)
- **Ambient agents with three human touchpoints.** Agents watch the event stream and come to you only to notify, ask a
  question, or ask for a review. The human moves from "in the loop" to "on the loop": you can see every step, pause midway
  and give feedback, and the agent remembers it. The UI is an agent inbox of open threads.
  ([LangChain, Introducing ambient agents](https://blog.langchain.com/introducing-ambient-agents),
  [UX for Agents part 2](https://blog.langchain.com/ux-for-agents-part-2-ambient))
- **A consensus pattern set.** Intent preview (show the plan before acting), an autonomy dial (suggest, co-pilot,
  autopilot), explainable rationale, confidence signals, an action audit with undo, and an escalation path. Proactive
  suggestions get ignored unless they are rare, high-confidence, shown at natural pauses and explained.
  ([Smashing Magazine, Feb 2026](https://www.smashingmagazine.com/2026/02/designing-agentic-ai-practical-ux-patterns/),
  [Mantlr](https://mantlr.com/blog/designing-for-ai-agents-ux-patterns-2026),
  [Pixelmojo](https://www.pixelmojo.io/blogs/from-ux-to-ax-design-when-ai-becomes-coworker))
- **From taking turns to co-creating at the same time.** Research on agents in shared canvases finds that "wait your
  turn" agents feel rigid. Workspace awareness (an agent's presence, cursor and intention), plus step-by-step visible
  execution, lets people anticipate the agent and take over smoothly. Figma shipped a first-party agent that lives on the
  canvas in 2026. ([arXiv 2603.02050](https://arxiv.org/html/2603.02050v2),
  [Progress, Designing on the canvas with agents](https://www.progress.com/blogs/designing-on-the-canvas-with-agents))
- **Generative UI.** Agents answer with interactive components (a form to confirm, a chart, an editable diagram), not
  prose. The spectrum runs:
  - **Controlled:** the app's own components, picked by the agent.
  - **Declarative:** A2UI.
  - **Open-ended:** MCP Apps iframes.

  The controlled end keeps consistency and safety, which is the right end for us.
  ([CopilotKit guide](https://www.copilotkit.ai/blog/the-developer-s-guide-to-generative-ui-in-2026),
  [Google A2UI 1.0](https://developers.googleblog.com/en/a2ui-10-build-delightful-fast-reliable-agentic-experiences/))
- **Incumbents.** All of them now ship agents, mostly as assistants that draft on request inside their existing screens:
  - Salesforce: Agentforce Marketing.
  - HubSpot: Breeze agents.
  - Klaviyo: Composer.
  - Braze: BrazeAI Operator and Agent Console.

  None of them makes the agent a visible co-worker inside every builder. That is our gap to own.
  ([Blueshift buyer's guide](https://blueshift.com/blog/best-ai-marketing-agent-platform/),
  [Mastra roundup](https://mastra.ai/articles/ai-agents-for-marketing))

## 4. The idea in one sentence (check every change against it)
An agent works beside you wherever you are. It sees what you see, speaks up at the right moment with something you can
act on in one click, takes work off your hands while you watch it happen on the same canvas, and remembers how you like
things.

## 5. Overarching ideas (across the product)
Ranked by value for effort. The tag says which lane builds it.

| # | Idea | What the marketer experiences | Builds on |
|---|---|---|---|
| G1 | **Companion pane, context-aware** [L1] | One persistent pane (collapsible; a sheet on phones) that knows the page, the selection and the open object. The right role answers ("Copy here, looking at your SMS"). It is a real thread: you can reply, refine and undo. It replaces the one-shot Ask bars. | `MC.ask`, builder Ask bar, commands |
| G2 | **Moments, not cadences** [L1] | Agents react to what you just did: open (brief), pause (one tip), save (review), publish (pre-flight), a big number move (notify). There is a per-session interruption budget, and every nudge says why now. | runtime ticks, gates, insight |
| G3 | **Answers are components** [L1] | Replies render the app's own components: a chart with the anomaly marked, a before/after diff with Apply, a segment card with a live count, a mini route, a draft in its real frame. This is controlled generative UI: the agent picks from a registry, never free HTML. | kit.js, charts.js, MiniRoute, frames |
| G4 | **Watch it work, take over anytime** [L2] | A delegated task shows its steps live on the real object: the agent's cursor and highlight move through the canvas, edits land as a pending layer, and you can Stop, take over or Keep. This is real work streamed as it happens, not a replay (rule 9). | builder shell, catalog |
| G5 | **Agent inbox: notify, question, review** [L3] | Inbox and Approvals merge into one triage list of threads by type. Each item has one primary action and a reply box. Batch-approve similar items. "On the loop" means any running task can be paused and steered from its thread. | inbox.js, ApprovalsPage, missions |
| G6 | **Daily brief and "while you were away"** [L3] | Opening the app starts with a 30-second interactive brief: what changed, what the agents did (with Undo), and the two decisions worth your time, each answerable inline. End of day brings a recap and tomorrow's plan. | home.js, Lead role |
| G7 | **Visible memory** [L4] | Edits to agent drafts, rejections with reasons and brand choices become stated preferences ("You cut exclamation marks; I stopped using them"). They are editable in one place and cited when used. | ask/resolve log, brand |
| G8 | **Disagreements as decisions** [L3] | When two agents conflict (Copy wants urgency; Lifecycle says the person was messaged twice), you get one decision card with both positions, the evidence and a recommendation. | AGENTS-V2 principle 8 |
| G9 | **Coach mode for beginners** [L4] | On by default for new workspaces: the agent explains why after each suggestion and offers "show me how" walk-throughs, done on your real data. It fades as you accept more. | help.js walkthroughs |

## 6. Inside each app

| App | Active agent behaviours to build | Lane |
|---|---|---|
| **Home** | The brief (G6) is the page. "Two things worth your next ten minutes" carry inline actions. Live presence chips show who is working on what right now, each linking to the thread. | L3 |
| **Goals / route** | Steer by replying in the goal's thread. The re-plan is drawn as a diff on the route (steps added, moved or dropped) before you accept. A pre-mortem asks "What would make this miss?" with mitigations as steps. | L3 |
| **Campaigns** | Co-planning: as you type the brief, the plan fills in beside it and asks the one missing question. Launch pre-flight is an agent walking the checklist live, fixing what it may and asking about the rest. | L3 |
| **Builders (all 9)** | Agent presence on the canvas: a cursor, the element it is looking at, and a short "reading your subject line" line. Critique pins on the frame (brand, compliance, clarity, accessibility) with one-click fixes. Inline ghost-text suggestions inside Editable (Tab to accept). "Make variants": three versions side by side in real frames, each with a predicted effect range and a pick. "Adapt to SMS, push and social" makes linked drafts. "As Sam sees it" shows personalisation for a real profile. Every agent edit lands as a pending layer you keep or drop per element. | L2 |
| **Audiences** | Build a segment by talking to it, with the live count and the overlap updating as you refine. The agent proposes lookalike or predictive cuts when a count looks small, and states the reasons. | L4 |
| **Journeys / programs** | "Walk me through Sam" steps one real profile through the journey on the canvas. The agent flags dead ends, cap collisions and over-messaging before you publish, with fixes. | L4 |
| **Results / reports** | The agent annotates charts with anomalies and their likely cause. "Why?" on any point opens a drill-down story built of real charts. Weekly, it proposes the one change the data supports and turns it into a goal or step. | L4 |
| **Data** | On import, the agent maps fields live, asks about the ambiguous ones, and explains schema drift in plain words with a one-click fix. | L4 |
| **Forms** | The agent watches submissions and drop-off per question, proposes cutting or reordering a field, and runs it as an experiment. | L4 |

## 7. Tensions to settle (surface them, don't pick silently; CLAUDE.md rule 5)
1. **Active vs rule 9 (no theatre).** The live cursor and steps in G4 are allowed only when they are the real work streamed
   as it happens. No artificial delays: if the work takes 200 ms, show the result with a "what I changed" trail instead.
2. **Active vs text diet and the ten-second test.** The companion pane must stay quiet by default: one line of status,
   expanding on demand. The interruption budget is a setting, defaulting to about 3 nudges per session.
3. **Claude vs rules brain and determinism.**
   - Conversation, ghost text and critique are much better with Claude. The rules brain must still give a useful, smaller
     version.
   - Claude output is logged as results so replay stays deterministic.
   - Streaming partial output is UI-only and is never logged mid-stream.
4. **Cost.** Live co-editing calls Claude often. Plan for Haiku by default, with debouncing, a cached context prefix
   (docs/AI-FLEET.md) and a visible per-session usage meter.
5. **Real sending.** Earlier I recommended connecting one real channel (email) next. Active agents are more meaningful
   when their work reaches people. Decide the order with the user (see section 10).

## 8. Plan for the next round (lanes run in parallel, Sonnet workers, the lead integrates)
- **L0, lead, first hour: prototype before building (rule 2).**
  - Prototype the companion pane and the on-canvas presence on one builder (SMS) and on Home, on real state.
  - Screenshot them and check the ten-second test, then lock the interaction spec in docs/AGENTIC.md (new section).
- **L1: Companion, moments and components.**
  - Files: `js/ai/companion.js`, `js/ui/companion.js` and css.
  - Thread model: logged actions `thread/*`, replacing the one-shot `ask/*` in the UI while keeping the skills.
  - A context provider per route and per selection.
  - The moment bus: open, pause, save, publish, metric-move, with the interruption budget.
  - A component registry for answers (G3).
- **L2: Agent in the builders (G4 plus the builders row in section 6).**
  - Presence layer and pending-edit layer in `js/studio/builder.js` and the email studio.
  - Critique pins, ghost text in `Editable`, the variants grid and Adapt-to-channels, all through the shell so the nine
    builders get them at once.
- **L3: Inbox, brief, goals and campaigns.**
  - Agent inbox (G5), daily brief (G6), decision cards (G8).
  - Goal steering diff on the route, campaign co-planning and live pre-flight.
- **L4: Memory, coach and the remaining apps.**
  - Preferences from edits (G7), coach mode (G9).
  - The behaviours for audiences, journeys, results, data and forms.
- **Integration:** the same ship loop as every round (section 9).

Rough size: 2–3 working sessions. L1 and L2 carry most of the felt change; ship them first if time is short.

## 9. Acceptance (each lane and the integrated build)
- **Ten-second test on screenshots.** On Home, a builder and a goal, a cold viewer can say what the agent is doing right
  now and what it wants from them.
- **In a builder, without leaving it:** ask for a change, refine it twice in the same thread, watch it land as pending
  edits, keep some, drop others, and undo. Covered by e2e.
- **Moments:** each moment fires at most once per trigger, respects the budget, and states why now. Covered by e2e.
- **Determinism:** with no key, every new behaviour works through the rules brain and smoke ×2 is identical. With Claude,
  results are logged and replay without calling the API.
- **Usual gates:**
  - all `tools/*-test.js`, agent-eval and server tests;
  - smoke ×2 with 0 audit errors;
  - full e2e at the real date and 2026-11-30 with 0 failures;
  - a11y with 0 serious and 0 critical (also scan the builders with /tmp/claude-0/bld-int/a11y-builders.js, recreated if
    missing);
  - live check after deploy;
  - live screenshots sent.
- **Rule 6 review question:** "What would make this unmistakably agentic and memorable?" answered in the PR.

## 10. Decisions to ask the user at the start (one AskUserQuestion, then go)
1. **Order:** active agents first (this plan), or connect one real sending channel (email) first and then this?
2. **Brain:** require Claude for the companion and accept a thinner rules fallback, or keep full parity with rules?
3. **Interruption level:** quiet (brief plus pre-flight only), balanced (about 3 nudges per session, the default), or chatty?
4. **Model:** Haiku for live co-editing (fast, cheap) with Sonnet for planning and briefs, or Sonnet everywhere?

### Decided by the user (Dec 7)
1. Active agents first; real email next round.
2. Claude-first for the companion and live co-editing; a thinner rules fallback without a key; replay stays deterministic.
3. Balanced: daily brief, pre-publish checks and about 3 nudges per session, each saying why now.
4. Haiku for live co-editing and nudges; Sonnet for planning, briefs and harder reasoning.

## 11. Kickstart prompt for the next session
> Read CLAUDE.md, docs/NEXT-AGENTIC.md, docs/AGENTIC.md and docs/AGENTS-V2.md. Ask me the four decisions in section 10 in
> one question set. Then do L0: prototype the companion pane and on-canvas agent presence on the SMS builder and Home, on
> real state, and show me screenshots. After I react, run L1–L4 as parallel Sonnet lanes, integrate, and ship through the
> usual loop (PR, squash-merge, Pages and Render, live check, live screenshots).

## 12. Known loose ends from the builders round (fold into L2 where cheap)
- Add inserts the link or first name at the start or end of the text, not at the caret. (Fixed in round 2, lane T: it goes where the caret was.)
- Push pictures from the library use a mock URL in the payload.
- Builder colour pickers are 23×30 px. (30×30 now; checked in e2e agent-t.)
- The layers tree in the web pop-up and in-app builders cannot be reached by keyboard. (Fixed: it was hidden while the pane was open; roving tabindex, Home/End.)
- The phone preview has two h1s. (Fixed: the preview hero is an h2.)
- No live runtime reads the exported pop-up rules.
- No video formats for social and ads; no LinkedIn documents or polls.
- The search ad has no keyword field. (Added: Keywords in Structure, broad, "phrase" and [exact].)
