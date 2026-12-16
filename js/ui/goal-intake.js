/* Marketing Cloud - MC.ui.GoalIntake: the new-goal form and the Planner's brief-back (docs/GAPS-PLAN.md Phase 1).
   Step 1: the sentence, an optional budget ceiling and channels. Step 2: the Planner restates the goal line by line (metric, target,
   deadline, audience, channels it will and won't use, discount limit, budget ceiling, worst case). Each line is editable inline.
   A line it can't read, or unbounded spend, shows a question in its place and Start stays off until answered. Nothing runs until Start.
   Props: onStarted(missionId), onCancel() (both optional). Logic lives in MC.missions.briefBack / MC.missions.start. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  function html() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function cx() { return Array.prototype.filter.call(arguments, Boolean).join(' '); }
  function money(x) { return MC.fmt.money(x); }
  var CH_NAME = { email: 'Email', sms: 'SMS', push: 'Push', social: 'Social', web: 'Web ads' };
  var CH_EXAMPLE = 'Switch off a channel to keep it out of the plan, for example SMS if you don’t text customers.';
  var SENTENCE_EXAMPLE = 'Win back 300 lapsed customers before Dec 20 without discounting more than 10%';

  function Chips(p) {
    var U = MC.ui;
    return html`<div className="gi-chips" role="group" aria-label=${p.label}>
      ${p.items.map(function (it) {
        return html`<${U.ChipToggle} key=${String(it.value)} size="sm" checked=${p.isOn ? p.isOn(it.value) : false} label=${it.label}
          onChange=${function () { p.onPick(it.value); }} />`;
      })}
    </div>`;
  }

  // One inline editor per line. `done(value)` commits; the parent recomputes the brief-back.
  function LineEditor(p) {
    var U = MC.ui, React = R(), f = p.field;
    var init = f.key === 'deadline' ? '' : (f.value == null ? '' : f.value);
    var ds = React.useState(init), draft = ds[0], setDraft = ds[1];
    var es = React.useState(''), err = es[0], setErr = es[1];
    var id = 'gi-ed-' + f.key;
    function commit(v) {
      if (f.key === 'deadline') {
        var d = typeof v === 'number' ? { day: v, text: '' } : MC.lead.parseDeadline(MC.store.getState(), v);
        if (!d) { setErr('Try a date like Dec 20 or next Friday.'); return; }
        p.done(d); return;
      }
      if (f.key === 'target' || f.key === 'budget') {
        var n = Number(v);
        if (!(n > 0)) { setErr('Enter a number above zero.'); return; }
        p.done(n); return;
      }
      p.done(v);
    }
    function onKey() {}
    var choices = f.choices && (f.key === 'target' || f.key === 'deadline' || f.key === 'budget')
      ? html`<${Chips} label=${'Suggested ' + f.label.toLowerCase()} items=${f.choices} onPick=${function (v) { commit(v); }} />` : null;
    var input = null;
    if (f.key === 'target' || f.key === 'budget') {
      input = html`<${U.NumberInput} id=${id} label=${f.label} value=${draft === '' ? null : draft} min=${0} prefix=${f.key === 'budget' || f.suffix === '$' ? '$' : null}
        onChange=${function (v) { setDraft(v == null ? '' : v); setErr(''); }} onKeyDown=${onKey} />`;
    } else if (f.key === 'deadline') {
      input = html`<${U.TextInput} id=${id} label="Deadline" value=${draft} placeholder="Dec 20, or next Friday" onChange=${function (v) { setDraft(v); setErr(''); }} onKeyDown=${onKey} />`;
    } else if (f.key === 'discount') {
      input = html`<${U.NumberInput} id=${id} label="Discount limit" value=${draft === '' ? null : draft} min=${0} max=${90} suffix="%" placeholder="10" onChange=${function (v) { setDraft(v == null ? '' : v); setErr(''); }} onKeyDown=${onKey} />`;
    }
    if (f.key === 'metric' || f.key === 'audience') {
      return html`<div className="gi-edit"><${U.Select} id=${id} aria-label=${f.label} value=${f.value == null ? '' : f.value} options=${f.choices} placeholder=${f.key === 'metric' ? 'Choose a goal' : undefined}
        onChange=${function (v) { p.done(v); }} /></div>`;
    }
    if (f.key === 'channels') {
      return html`<div className="gi-edit"><${Chips} label="Channels the agents may use" items=${Object.keys(CH_NAME).map(function (c) { return { value: c, label: CH_NAME[c] }; })}
        isOn=${function (c) { return f.value.indexOf(c) >= 0; }}
        onPick=${function (c) { p.done(f.value.indexOf(c) >= 0 ? f.value.filter(function (x) { return x !== c; }) : f.value.concat([c])); }} />
        <p className="k-hint">${CH_EXAMPLE}</p></div>`;
    }
    return html`<div className="gi-edit">
      ${choices}
      <form className="gi-edit-row" onSubmit=${function (e) { e.preventDefault(); commit(draft); }}>${input}
        <${U.Button} type="submit" kind="secondary" size="sm">${f.question ? 'Answer' : 'Save'}<//>
        ${f.key === 'discount' ? html`<${U.Button} kind="ghost" size="sm" onClick=${function () { p.done(null); }}>No limit<//>` : null}
      </form>
      ${err ? html`<p className="k-error" role="alert">${err}</p>` : null}
    </div>`;
  }

  function Line(p) {
    var U = MC.ui, f = p.field, open = p.open || !!f.question;
    var ask = !!f.question;
    return html`<li className=${cx('gi-line', ask && 'is-question')} data-key=${f.key}>
      <div className="gi-line-head">
        <span className="gi-label">${f.label}</span>
        ${ask ? null : html`<span className="gi-value" data-testid=${'gi-' + f.key}>${f.text}</span>`}
        ${ask ? null : html`<button type="button" className="gi-edit-btn" id=${'gi-edit-' + f.key} aria-expanded=${open ? 'true' : 'false'}
          aria-label=${(open ? 'Close editing ' : 'Edit ') + f.label.toLowerCase()} onClick=${p.onToggle}>${open ? 'Close' : 'Edit'}</button>`}
      </div>
      ${ask ? html`<p className="gi-question" role="status">${f.question}</p>` : null}
      ${open ? html`<${LineEditor} key=${f.key + (ask ? '-q' : '')} field=${f} done=${p.done} />` : null}
    </li>`;
  }

  MC.ui.GoalIntake = function GoalIntake(p) {
    var React = R(), U = MC.ui;
    var ts = React.useState(''), text = ts[0], setText = ts[1];
    // A goal suggested elsewhere (e.g. Settings → Data: "checkout_started has no flow") arrives as uiStore.goalPrefill.
    var prefill = MC.hooks.useUi(function (s) { return s.goalPrefill || null; });
    React.useEffect(function () { if (prefill) { setText(String(prefill)); MC.uiStore.set({ goalPrefill: null }); } }, [prefill]);
    var bs = React.useState(null), budget = bs[0], setBudget = bs[1];
    var cs = React.useState(Object.keys(CH_NAME)), chans = cs[0], setChans = cs[1];
    var ss = React.useState('compose'), stage = ss[0], setStage = ss[1];
    var es = React.useState({}), edit = es[0], setEdit = es[1];
    var os = React.useState(null), openKey = os[0], setOpenKey = os[1];
    var ers = React.useState(''), err = ers[0], setErr = ers[1];
    var bz = React.useState(false), busy = bz[0], setBusy = bz[1];
    var head = React.useRef(null);

    var brief = React.useMemo(function () {
      if (stage !== 'brief') return null;
      try { return MC.missions.briefBack(text.trim().replace(/\s+/g, ' '), { budget: budget, channels: chans, edit: edit }); }
      catch (e) { if (window.console) console.error(e); return null; }
    }, [stage, text, budget, chans, edit]);
    /* round 5 (finding 13): the same forecast the plan shows; under a 10% chance, Start says so before you press it */
    var chance = React.useMemo(function () {
      try {
        var W = MC.whatif, w = MC.store.getState(); if (!brief || !brief.canStart || !W || !W.goalForecast || !w) return null;
        var fv = function (k) { var f = brief.fields.filter(function (x) { return x.key === k; })[0]; return f ? f.value : null; }, ch = brief.fields.filter(function (x) { return x.key === 'channels'; })[0];
        var r = W.goalForecast(w, { metric: brief.metric, template: brief.template, target: fv('target'), byDay: fv('deadline'), budget: fv('budget'), discountCap: fv('discount'), channels: (ch && ch.use) || [], segmentId: brief.audienceId || null });
        return r && r.ok && typeof r.chance === 'number' && isFinite(r.chance) ? r.chance : null;
      } catch (e) { return null; }
    }, [brief]);
    React.useEffect(function () { if (head.current) head.current.focus(); }, [stage]);

    function review(ev) {
      if (ev) ev.preventDefault();
      var g = text.trim();
      if (g.length < 8) { setErr('Describe the outcome you want in a sentence.'); return; }
      if (!MC.missions || typeof MC.missions.briefBack !== 'function' || !MC.store || !MC.store.getState()) { setErr('The planner is still loading. Try again in a moment.'); return; }
      setErr(''); setEdit({}); setOpenKey(null); setStage('brief');
    }
    function change(f, v) {
      var next = Object.assign({}, edit);
      if (f.key === 'metric') { next.metric = v; delete next.target; }
      else if (f.key === 'target') next.target = v;
      else if (f.key === 'deadline') { next.by = v.day; next.deadlineText = v.text || undefined; }
      else if (f.key === 'audience') next.segmentId = v;
      else if (f.key === 'channels') next.channels = v;
      else if (f.key === 'discount') next.maxDiscountPct = v;
      else if (f.key === 'budget') next.maxSpend = v;
      setEdit(next); setOpenKey(null);
    }
    function start() {
      if (!brief || !brief.canStart || busy) return;
      setBusy(true); setErr('');
      var done = function (r) {
        setBusy(false);
        if (r && r.ok) { if (p.onStarted) p.onStarted(r.id || null, r); }
        else setErr((r && r.error) || 'Couldn’t start that goal.');
      };
      try { MC.missions.start(text.trim().replace(/\s+/g, ' '), brief).then(done, function (e) { if (window.console) console.error(e); done(null); }); }
      catch (e) { if (window.console) console.error(e); done(null); }
    }

    if (stage === 'compose' || !brief) {
      /* QA G F15: Enter sends like every agent input (Shift+Enter for a new line; Ctrl or Cmd + Enter still works) */
      return html`<form className="gi" onSubmit=${review}>
        <h2 className="gi-h" tabIndex="-1" ref=${head}>What should the agents get done?</h2>
        <p className="gi-lead">Say the result you want, by when, and any limits, in one sentence. Nothing starts yet: the Planner shows you its plan to check first.</p>
        <label className="k-label" htmlFor="gi-text">Goal</label>
        <textarea id="gi-text" className="k-input k-textarea gi-text" rows="3" maxLength="300" value=${text} placeholder=${SENTENCE_EXAMPLE}
          aria-describedby=${err ? 'gi-err' : null} onChange=${function (e) { setText(e.target.value); setErr(''); }}
          onKeyDown=${function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !(e.nativeEvent && e.nativeEvent.isComposing)) { e.preventDefault(); review(e); } }}></textarea>
        <${U.Field} id="gi-budget" label="Budget ceiling (optional)" hint="The most the agents may spend on this goal. For example 5000. They stay under it and ask before going over.">
          <${U.NumberInput} id="gi-budget" label="Budget ceiling" value=${budget} min=${0} prefix="$" placeholder="5000" onChange=${function (v) { setBudget(v); }} />
        <//>
        <div className="gi-field">
          <span className="k-label" id="gi-ch-label">Channels</span>
          <${Chips} label="Channels the agents may use" items=${Object.keys(CH_NAME).map(function (c) { return { value: c, label: CH_NAME[c] }; })}
            isOn=${function (c) { return chans.indexOf(c) >= 0; }}
            onPick=${function (c) { setChans(chans.indexOf(c) >= 0 ? chans.filter(function (x) { return x !== c; }) : chans.concat([c])); }} />
          <p className="k-hint">All on by default. ${CH_EXAMPLE}</p>
        </div>
        ${err ? html`<p id="gi-err" className="k-error" role="alert">${err}</p>` : null}
        <div className="gi-actions">
          <${U.Button} type="submit" kind="primary" id="gi-review">See the plan<//>
          ${p.onCancel ? html`<${U.Button} kind="ghost" onClick=${p.onCancel}>Cancel<//>` : null}
          <span className="gi-hint">Enter to continue, Shift + Enter for a new line</span>
        </div>
      </form>`;
    }

    var nq = brief.questions.length;
    return html`<div className="gi" data-stage="brief">
      <h2 className="gi-h" tabIndex="-1" ref=${head}>Here is what the agents will do</h2>
      <p className="gi-lead">“${text.trim()}”</p>
      <p className="gi-lead">Check each line. Nothing starts until you press Start.</p>
      <ul className="gi-lines" aria-label="The plan, line by line">
        ${brief.fields.map(function (f) {
          return html`<${Line} key=${f.key} field=${f} open=${openKey === f.key} onToggle=${function () { setOpenKey(openKey === f.key ? null : f.key); }}
            done=${function (v) { change(f, v); }} />`;
        })}
      </ul>
      ${brief.reuse ? html`<p className="gi-reuse" id="gi-reuse"><strong>Using what you have.</strong> I used your “${brief.reuse.name}” draft; the agents build on it instead of starting a new campaign.</p>` : null}
      ${brief.worstCase ? html`<p className="gi-worst" id="gi-worst"><strong>Worst case.</strong> ${brief.worstCase}</p>` : null}
      ${/* Phase 4b lane G (D5): the forecast range for this plan, with sliders that redraw it */ MC.ui.WhatIf && brief.metric ? html`<${MC.ui.WhatIf} mode="goal" brief=${brief}
        onApply=${function (patch) { setEdit(Object.assign({}, edit, patch)); setOpenKey(null); }} />` : null}
      <${U.Details} summary="How the Planner read your sentence">
        <p className="k-hint">It reads the goal, the number, the date, the audience and any limits straight from your words. Anything it can’t read is asked, not guessed. The plan it will run: ${MC.lead && brief.objective ? MC.lead.objectiveText(brief.objective) : 'waiting on your answers'}.</p>
      <//>
      ${chance !== null && chance < 0.1 ? html`<p className="gi-lowchance" id="gi-lowchance" role="status"><strong>Unlikely as written.</strong> The team puts the chance of reaching this at ${chance < 0.005 ? 'under 1%' : 'about ' + Math.round(chance * 100) + '%'}. You can start anyway, or raise the budget, move the date or lower the target first.</p>` : null}
      ${err ? html`<p className="k-error" role="alert">${err}</p>` : null}
      <div className="gi-actions">
        <${U.Button} kind=${chance !== null && chance < 0.1 ? 'secondary' : 'primary'} id="gi-start" disabled=${!brief.canStart} busy=${busy} aria-describedby=${nq ? 'gi-need' : null} onClick=${start}>${busy ? 'Starting…' : (chance !== null && chance < 0.1 ? 'Start anyway' : 'Start')}<//>
        <${U.Button} kind="secondary" id="gi-change" onClick=${function () { setStage('compose'); }}>Change the sentence<//>
        ${nq ? html`<span className="gi-hint" id="gi-need" role="status">${nq === 1 ? 'Answer the open question to start.' : 'Answer the ' + nq + ' open questions to start.'}</span>` : null}
      </div>
    </div>`;
  };
})();
