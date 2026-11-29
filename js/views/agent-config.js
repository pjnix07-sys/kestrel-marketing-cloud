/* Marketing Cloud - How a role works for you (Phase 7 wave 2, lane W5).
   MC.ui.AgentConfig({ roleId }): instructions with a structured readback and a test on the last 30 days, sandbox, schedule and quiet
   periods, model and spend cap, the performance and cost report, and "replay a past decision with today's rules".
   It lives on each role card's Details (js/views/team.js) and in Settings → Autonomy and approvals (MC.ui.AgentConfigSection).
   Every change is a logged catalog action (agentcfg/set, agentcfg/quiet); reading is MC.agentCfg (pure functions of the world). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  var EMPTY = [];

  function html() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function money(n) { return MC.fmt && MC.fmt.money ? MC.fmt.money(n) : '$' + Math.round(n); }
  function ago(tick, now) { try { return MC.time.relative(tick, now) || ''; } catch (e) { return ''; } }
  function Details(p) { var D = MC.ui && MC.ui.Details; return D ? html`<${D} id=${p.id} summary=${p.summary}>${p.children}<//>` : html`<div>${p.children}</div>`; }
  function dispatch(type, payload) { return MC.store.dispatch({ type: type, payload: payload }); }
  function hh(h) { return (h < 10 ? '0' : '') + h + ':00'; }

  var OUTCOME = { matched: 'Matched what happened', declined: 'You turned it down', nothing: 'Nothing was done', open: 'Too recent to score' };

  function Msg(p) { return p.m ? html`<p className=${'ac-msg' + (p.m.bad ? ' is-bad' : '')} role=${p.m.bad ? 'alert' : 'status'}>${p.m.text}</p>` : null; }
  function answer(r, ok) { return r && r.ok === false ? { bad: true, text: r.error || 'That did not go through.' } : { text: ok }; }

  /* ---------------- instructions ---------------- */
  function Instructions(p) {
    var React = R(), id = p.roleId, w = p.w, c = MC.agentCfg.cfg(w, id);
    var st = React.useState(c.instructions), text = st[0], setText = st[1];
    var ts = React.useState(null), tested = ts[0], setTested = ts[1];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    React.useEffect(function () { setText(c.instructions); setTested(null); setMsg(null); }, [id]);
    var saved = c.instructions === text.trim(), parsed = MC.agentCfg.parse(text), title = p.title;
    function test() { setTested(MC.agentCfg.test(MC.store.getState(), id, text, { days: 30 })); }
    function save() { var r = dispatch('agentcfg/set', { roleId: id, instructions: text }); setMsg(answer(r, text.trim() ? 'Saved as a draft. Test it, then turn it on.' : 'Cleared.')); }
    function turn(on) { var r = dispatch('agentcfg/set', { roleId: id, active: on }); setMsg(answer(r, on ? title + ' now follows these instructions.' : 'Instructions are off. ' + title + ' is back to the team defaults.')); }
    return html`<section className="ac-sec" aria-labelledby=${'ac-' + id + '-ih'}>
      <h4 id=${'ac-' + id + '-ih'} className="ac-h">Your instructions</h4>
      <p className="ac-p">Say in plain words what ${title} should do differently: brand do’s, limits, hours. For example “No discounts over 20%. Only suggest changes worth at least $500. Only run on weekdays.”</p>
      <label className="ac-lab" htmlFor=${'ac-' + id + '-text'}>Instructions for ${title}</label>
      <textarea id=${'ac-' + id + '-text'} className="ac-text" rows="4" maxLength="1200" value=${text} onChange=${function (e) { setText(e.target.value); setTested(null); }}></textarea>
      <p className="ac-state" data-active=${c.active ? 'on' : 'off'}>${!c.instructions ? 'No instructions yet.' : (c.active ? 'On: ' + title + ' follows these now.' : 'Saved but off.')}${c.instructions && !saved ? ' You have unsaved changes.' : ''}</p>
      ${parsed.lines.length ? html`<div className="ac-read" id=${'ac-' + id + '-read'}><p className="ac-k">What ${title} will do differently</p>
        <ul className="ac-list">${parsed.lines.map(function (l, i) { return html`<li key=${i} className=${l.enforced ? '' : 'is-note'} data-enforced=${l.enforced ? '1' : '0'}><span className="ac-q">“${l.text}”</span> ${l.effect}</li>`; })}</ul></div>` : null}
      <div className="ac-act">
        <button type="button" className="ac-btn" id=${'ac-' + id + '-test'} disabled=${!parsed.lines.length} onClick=${test}>Test on the last 30 days</button>
        <button type="button" className="ac-btn" id=${'ac-' + id + '-save'} disabled=${saved} onClick=${save}>Save</button>
        ${c.instructions && saved ? (c.active ? html`<button type="button" className="ac-btn" id=${'ac-' + id + '-off'} onClick=${function () { turn(false); }}>Turn off</button>`
          : html`<button type="button" className="ac-btn is-primary" id=${'ac-' + id + '-on'} onClick=${function () { turn(true); }}>Turn on</button>`) : null}
      </div>
      ${tested ? html`<div className="ac-test" id=${'ac-' + id + '-result'} role="status"><p className="ac-sum">${tested.sentence}</p>
        ${tested.dropped.length || tested.kept.length ? html`<${Details} id=${'ac-' + id + '-tested'} summary="The suggestions, one by one">
          ${tested.dropped.length ? html`<p className="ac-k">Would have been dropped</p><ul className="ac-list">${tested.dropped.slice(0, 12).map(function (x) { return html`<li key=${x.id}>${x.title} <span className="ac-dim">(${x.why})</span></li>`; })}</ul>` : null}
          ${tested.kept.length ? html`<p className="ac-k">Would still have been proposed</p><ul className="ac-list">${tested.kept.slice(0, 12).map(function (x) { return html`<li key=${x.id}>${x.title}${x.asks ? ' (would wait for you)' : ''}${x.adjusted ? ' (reworded)' : ''}</li>`; })}</ul>` : null}
        <//>` : null}</div>` : null}
      <${Msg} m=${msg} />
    </section>`;
  }

  /* ---------------- sandbox ---------------- */
  function Sandbox(p) {
    var React = R(), id = p.roleId, w = p.w, c = MC.agentCfg.cfg(w, id), ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var sc = MC.agentCfg.sandboxScore(w, id), now = w.meta.tick;
    function flip(e) { var r = dispatch('agentcfg/set', { roleId: id, sandbox: e.target.checked }); setMsg(answer(r, e.target.checked ? p.title + ' now only proposes in the sandbox.' : p.title + ' is out of the sandbox.')); }
    return html`<section className="ac-sec" aria-labelledby=${'ac-' + id + '-sh'}>
      <h4 id=${'ac-' + id + '-sh'} className="ac-h">Sandbox</h4>
      <p className="ac-p">In the sandbox ${p.title} still looks at everything but changes nothing and asks you nothing. Its suggestions are kept and scored against what really happened.</p>
      <label className="ac-check"><input type="checkbox" id=${'ac-' + id + '-sandbox'} checked=${c.sandbox} onChange=${flip} /> Only propose in the sandbox</label>
      <p className="ac-sum" id=${'ac-' + id + '-sbsum'}>${sc.summary.sentence}</p>
      ${sc.rows.length ? html`<${Details} id=${'ac-' + id + '-sbrows'} summary="Sandbox suggestions and how they scored">
        <ul className="ac-list">${sc.rows.slice(0, 15).map(function (r) {
          return html`<li key=${r.id}>${r.title} <span className="ac-dim">${ago(r.tick, now)}: ${OUTCOME[r.outcome]}${r.by ? ' by ' + r.by : ''}${r.expected !== null ? '; it expected ' + money(r.expected) : ''}${r.realised !== null ? '; measured ' + money(r.realised) : ''}</span></li>`;
        })}</ul><//>` : null}
      <${Msg} m=${msg} />
    </section>`;
  }

  /* ---------------- schedule and quiet periods ---------------- */
  function Schedule(p) {
    var React = R(), id = p.roleId, w = p.w, c = MC.agentCfg.cfg(w, id), T = MC.time, today = T.dayOf(w.meta.tick);
    var sc = c.schedule || { weekdays: false, from: 0, to: 24 };
    var a = React.useState(sc.weekdays), wk = a[0], setWk = a[1];
    var b = React.useState(sc.from), from = b[0], setFrom = b[1];
    var d = React.useState(sc.to), to = d[0], setTo = d[1];
    var q1 = React.useState(T.ymd(today + 7)), qf = q1[0], setQf = q1[1];
    var q2 = React.useState(T.ymd(today + 9)), qt = q2[0], setQt = q2[1];
    var q3 = React.useState(''), ql = q3[0], setQl = q3[1];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var skip = (w.agentCfg && w.agentCfg.skips && w.agentCfg.skips[id]) || { n: 0 }, blocked = MC.agentCfg.blocked(w, MC.team.role(id).agents[0], w.meta.tick);
    var hours = []; for (var h = 0; h <= 24; h++) hours.push(h);
    function save() {
      var r = dispatch('agentcfg/set', { roleId: id, schedule: (!wk && from === 0 && to === 24) ? null : { weekdays: wk, from: from, to: to } });
      setMsg(answer(r, 'Schedule saved.'));
    }
    function addQuiet() {
      var f = T.dayOfYmd(qf), t = T.dayOfYmd(qt);
      if (f === null || f === undefined || t === null || t === undefined) { setMsg({ bad: true, text: 'Pick a first and a last day.' }); return; }
      var r = dispatch('agentcfg/quiet', { roleId: id, op: 'add', label: ql, fromDay: f, toDay: t });
      setMsg(answer(r, 'Quiet period added.'));
    }
    function del(qid) { var r = dispatch('agentcfg/quiet', { roleId: id, op: 'remove', id: qid }); setMsg(answer(r, 'Removed.')); }
    return html`<section className="ac-sec" aria-labelledby=${'ac-' + id + '-zh'}>
      <h4 id=${'ac-' + id + '-zh'} className="ac-h">Schedule and quiet periods</h4>
      <p className="ac-p">${blocked ? p.title + ' is quiet right now (' + blocked.why.toLowerCase() + '). Runs you ask for still go.' : 'Choose when ' + p.title + ' may run on its own. Runs you ask for always go.'}${skip.n ? ' ' + plural(skip.n, 'scheduled run') + ' skipped so far.' : ''}</p>
      <div className="ac-row">
        <label className="ac-check"><input type="checkbox" id=${'ac-' + id + '-weekdays'} checked=${wk} onChange=${function (e) { setWk(e.target.checked); }} /> Weekdays only</label>
        <label className="ac-inl">From <select id=${'ac-' + id + '-from'} value=${from} onChange=${function (e) { setFrom(+e.target.value); }}>${hours.slice(0, 24).map(function (x) { return html`<option key=${x} value=${x}>${hh(x)}</option>`; })}</select></label>
        <label className="ac-inl">To <select id=${'ac-' + id + '-to'} value=${to} onChange=${function (e) { setTo(+e.target.value); }}>${hours.slice(1).map(function (x) { return html`<option key=${x} value=${x}>${hh(x)}</option>`; })}</select></label>
        <button type="button" className="ac-btn" id=${'ac-' + id + '-schedsave'} onClick=${save}>Save schedule</button>
      </div>
      <p className="ac-k">Quiet periods</p>
      ${c.quiet.length ? html`<ul className="ac-list" id=${'ac-' + id + '-quiet'}>${c.quiet.map(function (q) {
        return html`<li key=${q.id}>${q.label || 'Quiet period'}: ${T.dayLabel(q.fromDay, { style: 'short' })} to ${T.dayLabel(q.toDay, { style: 'short' })} <button type="button" className="ac-btn is-small" onClick=${function () { del(q.id); }} aria-label=${'Remove quiet period ' + (q.label || '')}>Remove</button></li>`;
      })}</ul>` : html`<p className="ac-dim">None. Add one for a holiday or a freeze.</p>`}
      <div className="ac-row">
        <label className="ac-inl">Name <input type="text" id=${'ac-' + id + '-qlabel'} className="ac-in" value=${ql} maxLength="60" onChange=${function (e) { setQl(e.target.value); }} /></label>
        <label className="ac-inl">First day <input type="date" id=${'ac-' + id + '-qfrom'} className="ac-in" value=${qf} onChange=${function (e) { setQf(e.target.value); }} /></label>
        <label className="ac-inl">Last day <input type="date" id=${'ac-' + id + '-qto'} className="ac-in" value=${qt} onChange=${function (e) { setQt(e.target.value); }} /></label>
        <button type="button" className="ac-btn" id=${'ac-' + id + '-qadd'} onClick=${addQuiet}>Add quiet period</button>
      </div>
      <${Msg} m=${msg} />
    </section>`;
  }

  /* ---------------- model and spend cap ---------------- */
  function Model(p) {
    var React = R(), id = p.roleId, w = p.w, c = MC.agentCfg.cfg(w, id), ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var cs = React.useState(c.capUsd === null ? '' : String(c.capUsd)), cap = cs[0], setCap = cs[1];
    var AC = MC.agentCfg, ai = MC.ai && MC.ai.isOn && MC.ai.isOn();
    function setModel(e) { var r = dispatch('agentcfg/set', { roleId: id, model: e.target.value }); setMsg(answer(r, 'Model saved.')); }
    function saveCap() {
      var v = cap.trim() === '' ? null : parseFloat(cap);
      if (v !== null && !(v >= 0.01)) { setMsg({ bad: true, text: 'A spend cap is $0.01 to $1,000 a month, or leave it empty for none.' }); return; }
      var r = dispatch('agentcfg/set', { roleId: id, capUsd: v }); setMsg(answer(r, v === null ? 'No spend cap.' : 'Capped at ' + money(v) + ' a month.'));
    }
    var spent = AC.spentEstimate(w, id, 30);
    return html`<section className="ac-sec" aria-labelledby=${'ac-' + id + '-mh'}>
      <h4 id=${'ac-' + id + '-mh'} className="ac-h">Claude model and spend cap</h4>
      <p className="ac-p">${ai ? 'Claude is connected.' : 'Claude is not connected, so every role uses its standard playbook for now.'} Choose which model ${p.title} reasons with, and stop it at a monthly cap. Over the cap it falls back to the standard playbook.</p>
      <div className="ac-row">
        <label className="ac-inl">Model <select id=${'ac-' + id + '-model'} value=${c.model} onChange=${setModel}>${Object.keys(AC.MODELS).map(function (k) { return html`<option key=${k} value=${k}>${AC.MODELS[k].label}</option>`; })}</select></label>
        <label className="ac-inl">Monthly cap (USD) <input type="number" id=${'ac-' + id + '-cap'} className="ac-in is-short" min="0.01" max="1000" step="0.01" value=${cap} onChange=${function (e) { setCap(e.target.value); }} /></label>
        <button type="button" className="ac-btn" id=${'ac-' + id + '-capsave'} onClick=${saveCap}>Save cap</button>
      </div>
      <p className="ac-dim" id=${'ac-' + id + '-spend'}>${spent < 0.005 ? 'Estimated Claude spend for this role, last 30 days: under $0.01.' : 'Estimated Claude spend for this role, last 30 days: about $' + spent.toFixed(2) + '.'}${c.capUsd !== null && spent >= c.capUsd ? ' Over the cap: using the standard playbook.' : ''} Estimates use the published per-token rates and a typical run size.${ai && MC.ai.usageLine ? ' This session in total: ' + MC.ai.usageLine() + '.' : ''}</p>
      <${Msg} m=${msg} />
    </section>`;
  }

  /* ---------------- report ---------------- */
  function Report(p) {
    var rep = MC.agentCfg.report(p.w, p.roleId);
    return html`<section className="ac-sec" aria-labelledby=${'ac-' + p.roleId + '-rh'}>
      <h4 id=${'ac-' + p.roleId + '-rh'} className="ac-h">Performance and cost</h4>
      <p className="ac-sum" id=${'ac-' + p.roleId + '-report'}>${rep.sentence}</p>
      <${Details} id=${'ac-' + p.roleId + '-repmore'} summary="The numbers">
        <table className="ac-tab"><tbody>
          <tr><th scope="row">Runs</th><td className="num">${rep.runs}</td></tr>
          <tr><th scope="row">Suggestions</th><td className="num">${rep.proposed}</td></tr>
          <tr><th scope="row">Accepted</th><td className="num">${rep.accepted} (${rep.onOwn} on its own)</td></tr>
          <tr><th scope="row">Undone</th><td className="num">${rep.undone}</td></tr>
          <tr><th scope="row">Turned down</th><td className="num">${rep.rejected}</td></tr>
          <tr><th scope="row">Measured impact</th><td className="num">${rep.realized !== null ? money(rep.realized) + ' (range ' + money(rep.lo) + ' to ' + money(rep.hi) + ')' : 'Not measured yet'}</td></tr>
          <tr><th scope="row">Claude runs, last 30 days</th><td className="num">${rep.aiRuns}${rep.aiFallbacks ? ' (' + rep.aiFallbacks + ' fell back to the playbook)' : ''}</td></tr>
          <tr><th scope="row">Estimated Claude cost</th><td className="num">${rep.spent < 0.005 ? 'Under $0.01' : '$' + rep.spent.toFixed(2)}</td></tr>
          <tr><th scope="row">Scheduled runs skipped</th><td className="num">${rep.skipped}</td></tr>
        </tbody></table>
      <//>
    </section>`;
  }

  /* ---------------- replay a past decision ---------------- */
  function Replay(p) {
    var React = R(), id = p.roleId, w = p.w, list = MC.agentCfg.pastDecisions(w, id, 10), now = w.meta.tick;
    var s = React.useState(list.length ? list[0].id : ''), pid = s[0], setPid = s[1];
    var rs = React.useState(null), res = rs[0], setRes = rs[1];
    React.useEffect(function () { setRes(null); setPid(list.length ? list[0].id : ''); }, [id]);
    function run() { setRes(MC.agentCfg.replayDecision(MC.store.getState(), pid)); }
    return html`<section className="ac-sec" aria-labelledby=${'ac-' + id + '-ph'}>
      <h4 id=${'ac-' + id + '-ph'} className="ac-h">Replay a past decision with today’s rules</h4>
      ${list.length ? html`<div className="ac-row">
        <label className="ac-inl">Decision <select id=${'ac-' + id + '-pick'} value=${pid} onChange=${function (e) { setPid(e.target.value); setRes(null); }}>${list.map(function (x) { return html`<option key=${x.id} value=${x.id}>${x.title.slice(0, 70)} (${ago(x.tick, now)})</option>`; })}</select></label>
        <button type="button" className="ac-btn" id=${'ac-' + id + '-replay'} onClick=${run}>Replay it</button></div>`
        : html`<p className="ac-dim">${p.title} has not suggested anything yet, so there is nothing to replay.</p>`}
      ${res ? html`<div className="ac-replay" id=${'ac-' + id + '-replayed'} role="status" data-differs=${res.differs ? '1' : '0'}>
        <dl className="ac-dl"><div><dt>Then</dt><dd>${res.then.label}${res.then.text ? ': ' + res.then.text : ''}</dd></div><div><dt>Today</dt><dd>${res.now.label}${res.now.text ? ': ' + res.now.text : ''}</dd></div></dl>
        <p className="ac-sum">${res.differs ? 'Different: ' : ''}${res.why}</p></div>` : null}
    </section>`;
  }

  function AgentConfig(p) {
    MC.hooks.useSelect(function () { return MC.store.version(); });
    var w = world(), role = MC.team && MC.team.role(p.roleId);
    if (!w || !role || !MC.agentCfg) return null;
    var title = role.title;
    return html`<div className="ac" id=${'ac-' + p.roleId} data-role=${p.roleId}>
      <${Instructions} w=${w} roleId=${p.roleId} title=${title} />
      <${Sandbox} w=${w} roleId=${p.roleId} title=${title} />
      <${Schedule} w=${w} roleId=${p.roleId} title=${title} />
      <${Model} w=${w} roleId=${p.roleId} title=${title} />
      <${Replay} w=${w} roleId=${p.roleId} title=${title} />
      <${Report} w=${w} roleId=${p.roleId} />
    </div>`;
  }
  MC.ui.AgentConfig = AgentConfig;

  /* ---------------- Settings → Autonomy and approvals ---------------- */
  function AgentConfigSection() {
    MC.hooks.useSelect(function () { return MC.store.version(); });
    var React = R(), w = world(), TM = MC.team, st = React.useState('lead'), role = st[0], setRole = st[1];
    if (!w || !TM) return null;
    var roles = TM.roles();
    return html`<div className="st-block" id="ac-settings"><h3 className="st-h3">How each role works for you</h3>
      <p className="st-quiet">Give a role your own instructions, test them on the last 30 days, set its hours, model and spend cap.</p>
      <ul className="ac-sumlist">${roles.map(function (r) {
        var c = MC.agentCfg.cfg(w, r.id), bits = [];
        if (c.instructions) bits.push(c.active ? 'instructions on' : 'instructions off');
        if (c.sandbox) bits.push('sandbox');
        if (c.schedule || c.quiet.length) bits.push('schedule');
        if (c.model !== 'auto') bits.push(MC.agentCfg.MODELS[c.model].label);
        if (c.capUsd !== null) bits.push('cap ' + money(c.capUsd));
        return html`<li key=${r.id}><strong>${r.title}</strong>: ${bits.length ? bits.join(', ') : 'team defaults'}</li>`;
      })}</ul>
      <${Details} id="ac-settings-details" summary="Instructions, sandbox, schedule, model and report for one role">
        <label className="ac-inl">Role <select id="ac-settings-role" value=${role} onChange=${function (e) { setRole(e.target.value); }}>${roles.map(function (r) { return html`<option key=${r.id} value=${r.id}>${r.title}</option>`; })}</select></label>
        <${AgentConfig} roleId=${role} />
      <//>
    </div>`;
  }
  MC.ui.AgentConfigSection = AgentConfigSection;
})();
