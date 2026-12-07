# Design direction: The route (binding, Dec 7; replaces "Mission control")

Chosen by the user on Dec 7 from three concepts ("The route", "The work wall", "The score"), after the direction
"the whole UI is too text heavy and a bit boring". Reference mockup: the concept file `concepts/route/index.html`.

## Idea
A goal is a journey. Every goal is drawn as a route from where it started to its target and deadline. The agents'
work sits along the route as the real things they made: the audience as dots, the email as a thumbnail, the text as
a bubble, the budget as a split bar. When the team needs you, the route forks, one branch per choice, each labelled
with its expected outcome. You see where you are, how you got here and what each choice leads to, without reading.

## Show, don't tell (the text diet)
- One plain sentence under each page title, at most. Everything explanatory lives in `MC.ui.Details` or a "?" hint.
- Replace a sentence with a picture wherever the picture is the real thing: a thumbnail of the message, a dot swarm
  for an audience, a bar for a split, a line for progress, a phone frame for SMS and push.
- Numbers are set large with a short label beside them, never inside a paragraph.
- Lists of agent activity are one line each, agent mark first; no paragraphs in feeds.
- Buttons say exactly what happens; options carry their impact on the button ("Extend to Dec 21 +19 to 35").

## Tokens (css/tokens.css)
| Token | Light | Use |
|---|---|---|
| `--paper` | #E6ECEE | page ground (cool fog, a map) |
| `--panel` | #FBFCFC | things: artifacts, inputs, cards |
| `--ink` | #102A3A | text, the rail |
| `--ink-3` | #4C6573 | secondary text |
| `--line` | #C3D0D6 | hairlines, contour lines |
| `--moss` | #16805F | done: the travelled route, success |
| `--lake` / `--accent` | #2D5BFF | in progress, primary action, New |
| `--signal` | #F0562A | the fork, "needs you"; text on it is ink |
Dark: navy ground #0E1C27, panel #152938 (see tokens.css). Typeface: Bricolage Grotesque (self-hosted, one family),
800 for goal sentences and big numbers, 600 for labels, 400 for body. Radii 6/8/12; artifacts 10–12, buttons 8.

## The route component (`MC.ui.Route`)
- Drawn from real state (mission plan, steps, artifacts, asks, progress), never scripted; no playback, no countdowns.
- Travelled part: thick moss line. Ahead: dotted. Stations: one per completed or running step that produced
  something, showing the artifact thumbnail and "<Agent> <did what>" in one line.
- An open ask is a fork: an orange node and one dotted branch per option; the ask card sits at the fork with the
  question, the options as buttons with their impact range, and nothing else (why and undo go in Details).
- The end of the route is the target and deadline. Progress number is large at top right.
- Phones: the route runs top to bottom.
- Accessible: the route is decorative (`aria-hidden`); stations and the ask are a real ordered list and group.

## Rules kept
- Live software: no play/pause/replay, playheads, countdowns or delays added to be watched.
- Banned: glassmorphism/backdrop-filter, curved left-edge stripes, decorative gradients, sparkle/AI icons, emoji,
  KPI-tile walls, labelled object sidebars. Navigation is the minimal icon rail (now solid navy, cobalt New) and the
  bottom bar on phones. No top bar.
- Avoid template chrome: no ALL-CAPS eyebrow labels, no "A · B · C" meta strings where a sentence or layout works.
- Charts follow the dataviz skill (validated chart tokens unchanged).
- Motion only to show that something just changed (≤300 ms); reduced motion respected.
