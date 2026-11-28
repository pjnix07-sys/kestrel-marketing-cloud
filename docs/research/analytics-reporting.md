# Research: analytics, reporting, experimentation, measurement

Scope: report builders and dashboards, attribution and incrementality, experiments, cohort/retention/funnel, anomaly alerts, scheduled digests, freshness and lineage, natural-language-to-report. Extends plan items F2, F3, F20, D11, D12, D17 and Phase 6. Behaviours only; no product's look, names or assets are to be copied.
Sourcing note: web search returned vendor docs and several third-party blogs. Items marked (known) come from general practitioner knowledge, not a fetched page; items marked (vendor blog) are commercially interested.

## 1. Who sets the bar
- **Amplitude / Mixpanel** (event analytics): chart-first builders; any data point is a doorway to "view users" and "save as cohort". [Mixpanel cohorts](https://mixpanel-docs.mintlify.app/reports/cohorts) (mirror of official docs), [Amplitude funnel guide](https://amplitude.com/docs/analytics/charts/funnel-analysis/funnel-analysis-get-the-most).
- **Metabase / Looker** (BI with a governed layer): questions run against curated, named metrics; verification is lost when a verified metric's query is edited. [Metabase](https://www.metabase.com/articles/semantic-layer-for-ai-answers), [comparison](https://www.holistics.io/bi-tools/semantic-layer/).
- **Hex** (notebook-style): analyst code cells beside no-code and natural-language access for business users (per [comparison](https://metalens.it/blog/metabase-alternatives-comparison)).
- **GrowthBook / Optimizely / Datadog Experiments** (experimentation): CUPED variance reduction, sequential testing with always-valid p-values, sample-ratio-mismatch (SRM) checks. [GrowthBook](https://docs.growthbook.io/overview), [Optimizely CUPED](https://docs.optimizely.com/web-experimentation/docs/uvn0-cuped-controlled-experiment-using-pre-experiment-data), [Datadog CUPED](https://docs.datadoghq.com/experiments/statistics/cuped/).
- **Haus / Meta Conversion Lift / Meridian / Robyn** (incrementality and MMM): geo holdouts and randomised lift tests used as ground truth to calibrate modelled attribution. [Haus](https://www.haus.io/article/meta-incrementality-testing), [vendor comparison](https://sellforte.com/blog/best-incrementality-testing-tools) (vendor blog).
- **Datadog / Mixpanel alerts** (anomaly alerting): expected-band alerts instead of fixed thresholds, with a sensitivity control. [Datadog anomaly monitor](https://docs.datadoghq.com/monitors/types/anomaly/), [Mixpanel alerts](https://docs.mixpanel.com/docs/features/alerts).

## 2. Deep capabilities practitioners rely on
- **Reports:** metric x dimension x filter x compare-period; breakdown by any attribute; saved with parameters; formulas between metrics; table and chart toggle; export; drill to rows.
- **Governed definitions:** one named definition per metric ("revenue", "conversion"), reused everywhere; changing it is a visible event. This is what makes natural-language answers trustworthy.
- **Funnels:** ordered steps, conversion window, step-to-step time, breakdown, drop-off segment saved as an audience; account-level versus person-level unit (third-party warning that person-level hides accounts that never activated a second user).
- **Retention/cohorts:** cohort by first action or acquisition goal, return event, unbounded versus bracketed retention, cohorts reusable as segments across charts. Warning in sources: small cohorts (50 vs 5,000) are noise, so show n.
- **Experiments:** pre-registration (hypothesis, primary metric, guardrails, minimum detectable effect, duration), power calculator, SRM check, CUPED, sequential testing so peeking is safe, segment breakdown flagged as exploratory, decision log.
- **Attribution:** multiple models side by side (last touch, first touch, linear, data-driven) plus incrementality tests; the recommended practice is to treat lift tests as priors that calibrate the modelled view (Robyn and Meridian docs per [Upstack](https://www.upstackdata.com/blog/marketing-measurement-mta-vs-mmm-vs-incrementality)). Geo holdouts commonly run 4 to 8 weeks (vendor blog, treat as indicative).
- **Anomaly alerts:** expected band learned from seasonality (hourly/daily/weekly), sensitivity control, warm-up period (Datadog: 3 to 7 days including a weekend, no alerts while training), capped active alerts (Mixpanel: 50), hourly granularity is noisier.
- **Digests:** scheduled reports to people or channels, with "only send if something changed" (known).
- **Freshness/lineage:** "as of" time on every number, source list, and what a number is computed from (known; Datadog also ships a data-observability monitor type).

## 3. What makes them easy to use
- Chart-first with live preview on every change; defaults pick the measure, date range (last 30 days) and compare (previous period) so the first render is useful.
- Click any point to see the people or rows behind it, then one click to save them as an audience (Mixpanel and Amplitude both). This is the single strongest "analysis to action" pattern.
- Sentences in the builder: "Orders by channel, last 30 days, vs previous" is both the UI and the saved name.
- Metric picker searches governed names with plain descriptions; advanced SQL/expression is a toggle, not the default.
- Experiments: a calculator that answers "how long?" from a plain input ("I get ~4,000 visitors a week, want to detect 5%"), a single status line ("not enough data yet, about 9 more days"), and a one-sentence recommendation.
- Alerts: sensitivity as a "fewer alerts / more alerts" slider with a preview of how many would have fired over the last 30 days (Datadog's slider wording is documented; the backtest preview is not documented by Datadog, so it is our addition).
- Templates by role; duplicate-then-edit; undo on every edit; keyboard shortcuts for add/remove metric (known).
- Filters on a dashboard apply to all tiles and show which tiles ignore them.

## 4. Common UX failures to avoid
- Blank canvas with a field list and no first chart.
- Dashboards as KPI-tile walls with no comparison or explanation (also banned by our rules).
- Numbers without definition, date range, or "as of" time; two screens showing different "revenue".
- Experiment readouts that show "chance to win" early and invite peeking; no SRM or sample-size warning.
- Alert storms: high sensitivity, no cap, no grouping, no snooze; alerts that say "metric changed" with no cause.
- Multi-touch attribution presented as truth, ignoring that models disagree and lift tests are the ground truth.
- Natural-language answers with no visible query, no definition used, and no way to correct it.
- Funnels and cohorts too small to read, shown without n or intervals.
- Scheduled reports that send an unchanged or empty report every week.

## 5. Agent-first opportunities
- **Sentence to report with a reviewable "how I read this" diff:** the agent states the metric definitions, filters, date range and comparison it used; the user edits chips, not code.
- **Why did this move:** agent runs decomposition (send, audience mix, channel, holiday, tracking gap) and returns "most likely X, confidence medium" or "can't tell".
- **Experiment design from a goal:** agent proposes test card, power, duration, guardrails; monitors SRM and stops-for-harm; writes the decision card. Agent also says "this isn't testable at your volume, use a holdout or before/after with caveats".
- **Alert tuning:** agent proposes sensitivity from backtest, groups related alerts, and writes the likely cause in the alert.
- **Digest authorship:** agent writes the Monday brief and omits sections with no change.
- **Calibration:** agent schedules incrementality tests where model views disagree most, then recalibrates attribution and says what moved.

## 6. Recommendations for our app
Each: priority, plan tag, acceptance check.

1. **Governed metric dictionary** (must, NEW under F2). One definition per metric (name, plain sentence, formula, source, grain), used by reports, dashboards, agents and NL answers; a changed definition shows in an activity entry and flags dependent reports. Check: the same metric on Home, Results and an agent answer matches to the unit; editing the definition marks dependents "changed definition".
2. **Report builder with live preview and sentence form** (must, F2). First render uses defaults (30 days vs previous period); a plain-sentence summary of the report is its default title. Check: new report shows a chart in one click; keyboard-only build possible.
3. **"Build me a report on..." with a visible reading** (must, F2). Agent shows chips for metric, breakdown, filter, period, compare; editing a chip reruns; unclear terms trigger one question. Check: ambiguous "revenue" asks which definition; the saved report is identical to a manually built one.
4. **Drill to people, save as audience** (must, D11 + F15). Any chart point or table cell opens the people/orders list with a "Save as audience" action; funnel drop-off segments included. Check: from a funnel drop-off to a saved audience in two clicks, count matches the chart.
5. **Experiment card, power calculator, readout** (must, Phase 6 experiments, F20). Inputs in plain terms; outputs days to power; readout shows interval, sample, SRM and guardrail status; sequential-safe, so "not enough data yet" is a valid state; segment cuts labelled exploratory. Check: an under-powered test cannot display a winner; injected SRM is flagged within the first day of data.
6. **Attribution model comparison plus incrementality calibration** (should, F20). Show models side by side with the spread as the headline ("channel X credit ranges 12% to 31%"); lift/holdout results shown as the reference line and used to scale modelled credit; our existing holdouts feed it. Check: changing the model never changes totals; a completed holdout visibly adjusts the credit table with a note.
7. **Funnel and cohort builders with n and unit choice** (should, F20 + Phase 6 cohorts). Steps from events and orders, window, person vs account (when accounts exist), breakdown; always show n and interval, collapse cohorts below a minimum size. Check: cohorts under threshold are marked "too small to read"; retention table has a text view.
8. **Anomaly rules with backtest preview and caps** (should, F20). Expected band with weekly seasonality, warm-up state ("learning, no alerts for 7 days"), sensitivity slider that shows how many alerts it would have fired in the last 30 days, per-workspace cap, grouped alerts, cause hint in each alert. Check: new rule shows backtest count before saving; a related-metric burst yields one grouped alert.
9. **Scheduled digests that skip empty weeks** (should, F2 + D17). Schedule per report/dashboard, recipient, "only if something changed" default on, preview of the next send, link back to the live view, and an opt-out per person. Check: unchanged data sends nothing and logs "skipped: no change".
10. **"As of" and lineage on every number** (must, Phase 6 data health). Hover/focus shows definition, sources, last refresh, lag and what feeds it; stale sources degrade the number visibly (not silently); Details shows the computation path. Check: pausing a connector marks dependent numbers "stale since" within one refresh and the Monday brief says so.
11. **Dashboards: filter scope and templates** (should, F3). Dashboard-level date/goal/channel filters with indicators on tiles that ignore them; role templates; undo on layout edits; phone layout stacks tiles with the table view reachable. Check: every filter shows its scope; layout edit is undoable.
12. **Show the query, safely** (could, F4 + F2). A Details panel on any report shows the equivalent readable query/definition and lets the user fork it into the advanced editor; verification state reset when edited. Check: forking a report never alters the original.
13. **Saved views, share link, export parity** (must, D12). Link restores filters, compare period and table/chart mode; CSV export equals the on-screen table. Check: opening a shared link reproduces identical numbers at the same "as of" time.

## Tensions to flag
- Rule 9 (no theatre) versus alert backtests: backtests are computed on real history, not replayed for show; keep them static.
- Rule 10 bans KPI-tile walls; dashboard templates (F3) must lead with a comparison chart and a one-sentence summary per tile, not a tile grid.
- Sequential testing and "safe peeking" make the product's live data honest, but sources only document the technique generally; pick one method and document it in Details.
