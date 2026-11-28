/* Marketing Cloud - Who gets this, and when (MC.views.eligibility, loaded on demand by MC.eligibility.loadView).
   Funnel: the audience cut step by step to the people who will really be sent it, with the rule, a few masked examples and the agent's
   note on surprises (one click where an action exists). Collisions: the next 14 days for an audience or a person as a calendar strip,
   over-messaged days marked in words as well as colour, with fixes. Reads MC.eligibility (js/core/eligibility.js); every fix is a logged
   catalog action, so it can be undone. Mounts: Campaigns > Audience, Always-on programs. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var R = function () { return window.React; };
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function num(n) { return MC.fmt.num(Math.round(n)); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function world() { return MC.store.getState(); }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // Recompute when the clock moves or anything is changed (every change is a logged action).
  function useRev() {
    var tick = MC.hooks.useSelect(function (w) { return w && w.meta ? w.meta.tick : 0; });
    var n = MC.hooks.useSelect(function (w) { return w && w.log ? w.log.length : 0; });
    return Math.floor(tick / 6) + ':' + n;
  }
  // Runs a fix, then offers Undo (the inverse is read before the change).
  function useFix() {
    var st = R().useState(null), msg = st[0], set = st[1];
    function run(fix) {
      var C = MC.catalog, inv = [];
      try { inv = C.inverse(world(), { type: fix.type, payload: fix.payload }) || []; } catch (e) { inv = []; }
      var r = MC.store.dispatch({ type: fix.type, payload: fix.payload });
      if (r && r.ok) set({ tone: 'good', text: 'Done: ' + fix.label.replace(/^./, function (m) { return m.toLowerCase(); }) + '.', undo: inv });
      else set({ tone: 'crit', text: (r && r.error) || 'That did not work.' });
    }
    function undo() {
      if (!msg || !msg.undo) return;
      var ok = true; msg.undo.forEach(function (a) { var r = MC.store.dispatch({ type: a.type, payload: a.payload }); if (!r || !r.ok) ok = false; });
      set({ tone: ok ? 'good' : 'crit', text: ok ? 'Undone.' : 'Could not undo that.' });
    }
    return { msg: msg, run: run, undo: undo };
  }
  function Said(p) {
    var m = p.fix.msg;
    if (!m) return null;
    return h`<p className=${cx('el-msg', 'is-' + m.tone)} role="status">${m.text}${m.undo && m.undo.length ? h` <button type="button" className="el-link" onClick=${p.fix.undo}>Undo</button>` : null}</p>`;
  }
  function Note(p) {
    var n = p.n;
    return h`<li className=${cx('el-note', 'is-' + n.tone)}>
      <span className="el-note-dot" aria-hidden="true"></span>
      <span className="el-note-text"><strong className="el-note-who">Fatigue Guard</strong> ${n.text}</span>
      ${n.fix ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { p.onFix({ type: n.fix.type, payload: n.fix.payload, label: n.fix.label }); }}>${n.fix.label}<//>` : null}
    </li>`;
  }

  /* ---------------- the funnel ---------------- */
  function StepRow(p) {
    var s = p.s, aud = p.aud, open = p.open;
    var w = aud ? Math.max(s.kind === 'start' ? 100 : 0.8, Math.round(s.pct * 100)) : 0;
    var delta = s.kind === 'shift' ? (s.shifted ? num(s.shifted) + ' moved to another hour' : 'None moved') : s.kind === 'hold' ? (s.shifted ? num(s.shifted) + ' wait' : 'Nothing waits') : s.removed ? '−' + num(s.removed) : s.kind === 'start' || s.kind === 'final' ? '' : 'None removed';
    return h`<li className=${cx('el-step', 'is-' + s.kind, s.removed || s.shifted ? 'has-delta' : '')}>
      <button type="button" className="el-step-btn" aria-expanded=${open} onClick=${p.onToggle}>
        <span className="el-step-label">${s.label}</span>
        <span className="el-step-track" aria-hidden="true"><span className="el-step-bar" style=${{ width: w + '%' }}></span></span>
        <span className="el-step-n num">${num(s.count)}</span>
        <span className=${cx('el-step-delta', 'num', (s.removed || s.shifted) && 'is-loss')}>${delta}</span>
      </button>
      ${open ? h`<div className="el-step-more">
        <p className="el-rule">${s.rule}</p>
        ${s.examples && s.examples.length ? h`<p className="el-ex"><span className="el-ex-k">For example</span> ${s.examples.join(', ')}</p>` : null}
      </div>` : null}
    </li>`;
  }
  function FunnelTable(p) {
    return h`<div className="el-table-wrap"><table className="el-table"><caption className="el-sr">People left after each step</caption>
      <thead><tr><th scope="col">Step</th><th scope="col" className="num">Left</th><th scope="col" className="num">Removed</th><th scope="col" className="num">Moved</th><th scope="col">Rule</th></tr></thead>
      <tbody>${p.f.steps.map(function (s) { return h`<tr key=${s.id}><th scope="row">${s.label}</th><td className="num">${num(s.count)}</td><td className="num">${s.removed ? num(s.removed) : '–'}</td><td className="num">${s.shifted ? num(s.shifted) : '–'}</td><td>${s.rule}</td></tr>`; })}</tbody></table></div>`;
  }
  function Funnel(p) {
    var rev = useRev(), spec = p.spec || {};
    var st = R().useState({}), open = st[0], setOpen = st[1];
    var tv = R().useState(false), asTable = tv[0], setTable = tv[1];
    var chs = R().useState(spec.channel || ''), ch = chs[0], setCh = chs[1];
    var fix = useFix();
    var key = JSON.stringify([spec.campaignId, spec.programId, spec.segmentId, ch]);
    var f = R().useMemo(function () { return MC.eligibility.funnel(world(), { campaignId: spec.campaignId, programId: spec.programId, segmentId: spec.segmentId, channel: ch || undefined }); }, [key, rev]);
    if (!f.ok) return h`<p className="el-muted">${f.error}</p>`;
    var w = world(), c = spec.campaignId || spec.programId ? w.campaigns.byId[spec.campaignId || spec.programId] : null;
    var chans = c ? c.channels.filter(function (x) { return MC.CH.OWNED.indexOf(x) >= 0; }) : MC.CH.OWNED;
    return h`<section className="el el-funnel" aria-labelledby=${'el-t-' + (f.subject.id)}>
      <div className="el-head">
        <div>
          <h3 className=${p.bare ? 'el-sr' : 'el-h'} id=${'el-t-' + f.subject.id}>Who gets this</h3>
          <p className="el-sentence" id=${'el-sentence-' + f.subject.id}>${f.sentence}${f.shifted ? ' ' + num(f.shifted) + ' will go at a different hour because of quiet hours.' : ''}</p>
        </div>
        ${chans.length > 1 ? h`<div className="el-chan" role="group" aria-label="Channel">${chans.map(function (x) {
          return h`<button key=${x} type="button" className=${cx('el-chip', x === f.channel && 'is-on')} aria-pressed=${x === f.channel} onClick=${function () { setCh(x); }}>${MC.CH.LABEL[x]}</button>`;
        })}</div>` : null}
      </div>
      ${f.notes.length ? h`<ul className="el-notes" aria-label="What the agent noticed">${f.notes.map(function (n) { return h`<${Note} key=${n.id} n=${n} onFix=${fix.run} />`; })}</ul>` : null}
      <${Said} fix=${fix} />
      ${asTable ? h`<${FunnelTable} f=${f} />` : h`<ol className="el-steps" aria-label="People left after each step">${f.steps.map(function (s) {
        return h`<${StepRow} key=${s.id} s=${s} aud=${f.audience} open=${!!open[s.id]} onToggle=${function () { var o = Object.assign({}, open); o[s.id] = !o[s.id]; setOpen(o); }} />`;
      })}</ol>`}
      <p className="el-foot"><button type="button" className="el-link" onClick=${function () { setTable(!asTable); }}>${asTable ? 'Show as bars' : 'Show as a table'}</button>
        <span className="el-muted"> · ${f.real ? 'Counts come from your workspace as it is now.' : 'Counts are for today.'} Tap a step for the rule and examples.</span></p>
    </section>`;
  }

  /* ---------------- the collision calendar ---------------- */
  var LEVEL = { none: 'Nothing planned', ok: 'Fine', busy: 'Busy', over: 'Too many' };
  function Strip(p) {
    var s = p.s, sel = p.sel, person = p.person;
    return h`<ol className="el-strip" aria-label=${'Messages planned over the next ' + s.days.length + ' days'}>${s.days.map(function (d) {
      var big = person ? d.count : d.people;
      return h`<li key=${d.day} className=${cx('el-day', 'is-' + d.level, sel === d.day && 'is-sel', d.blocked.length && 'is-held')}>
        <button type="button" className="el-day-btn" aria-pressed=${sel === d.day} onClick=${function () { p.onSel(sel === d.day ? null : d.day); }}
          aria-label=${d.label + ': ' + (d.count ? (person ? d.count + ' planned' : num(d.people) + ' people messaged') : 'nothing planned') + (d.level === 'over' ? ', too many' : '') + (d.blocked.length ? ', ' + d.blocked[0].kind + ' in the plan' : '')}>
          <span className="el-day-dow">${DOW[d.dow]}</span>
          <span className="el-day-date">${d.label.replace(/^\w+,?\s*/, '')}</span>
          <span className="el-day-n num">${big ? num(big) : '·'}</span>
          <span className="el-day-flag">${d.level === 'over' ? 'Too many' : d.blocked.length ? (d.blocked[0].kind === 'blackout' ? 'Blackout' : 'Hold') : d.level === 'busy' ? 'Busy' : ''}</span>
        </button>
      </li>`;
    })}</ol>`;
  }
  function DayDetail(p) {
    var d = p.d, person = p.person;
    if (!d) return null;
    return h`<div className="el-detail" role="region" aria-label=${'Planned on ' + d.label}>
      <h4 className="el-h4">${d.label}</h4>
      ${d.blocked.length ? h`<p className="el-rule">The plan has a ${d.blocked[0].kind} “${d.blocked[0].label}” on this day, so sends wait until it ends.</p>` : null}
      ${!d.items.length ? h`<p className="el-muted">Nothing planned.</p>` : person ? h`<ul className="el-list">${d.messages.map(function (m, k) {
        return h`<li key=${k}><strong>${MC.CH.LABEL[m.channel]}</strong> from ${m.name} at ${MC.fmt.hour ? MC.fmt.hour(m.hour) : m.hour + ':00'}${m.program ? ' (always-on)' : ''}${m.maybe ? ', if they take that path' : ''}${m.shifted === 'quiet' ? ', moved out of quiet hours' : m.shifted === 'plan' ? ', moved after a plan hold' : ''}</li>`;
      })}</ul>` : h`<ul className="el-list">${d.items.map(function (it, k) {
        return h`<li key=${k}><strong>${it.name}</strong> on ${MC.CH.LABEL[it.channel]}: about ${num(it.count)} ${it.count === 1 ? 'message' : 'messages'}${it.program ? ' (always-on)' : ''}${it.maybe ? ', depends on the path they take' : ''}</li>`;
      })}</ul>`}
      ${!person && d.overPeople ? h`<p className="el-rule">About ${num(d.overPeople)} ${d.overPeople === 1 ? 'person gets' : 'people get'} more than one message this day.</p>` : null}
    </div>`;
  }
  function Collisions(p) {
    var rev = useRev(), who = p.who || {}, days = p.days || 14, person = typeof who.personIdx === 'number';
    var sl = R().useState(null), sel = sl[0], setSel = sl[1];
    var tv = R().useState(false), asTable = tv[0], setTable = tv[1];
    var fix = useFix();
    var key = JSON.stringify([who, days]);
    var s = R().useMemo(function () { return MC.eligibility.schedule(world(), who, days); }, [key, rev]);
    if (!s.ok) return h`<p className="el-muted">${s.error}</p>`;
    var picked = sel === null ? null : s.days.filter(function (d) { return d.day === sel; })[0];
    return h`<section className="el el-cal" aria-labelledby=${'el-c-' + key.length}>
      <div className="el-head"><div>
        <h3 className=${p.bare ? 'el-sr' : 'el-h'} id=${'el-c-' + key.length}>${person ? 'Next ' + days + ' days' : 'Messages in the next ' + days + ' days'}</h3>
        <p className="el-sentence">${s.sentence}${s.who.sampled ? ' Based on a sample of this audience.' : ''}</p>
      </div></div>
      ${s.fixes.length ? h`<ul className="el-notes" aria-label="Ways to fix it">${s.fixes.map(function (f) {
        return h`<li key=${f.id} className="el-note is-warn"><span className="el-note-dot" aria-hidden="true"></span><span className="el-note-text"><strong className="el-note-who">Fatigue Guard</strong> ${f.kind === 'stagger' ? 'Spread them out.' : f.kind === 'exclude' ? 'Give them a rest from one.' : 'Stop it for everyone.'}</span><${Btn} kind="secondary" size="sm" onClick=${function () { fix.run(f); }}>${f.label}<//></li>`;
      })}</ul>` : null}
      <${Said} fix=${fix} />
      ${asTable ? h`<div className="el-table-wrap"><table className="el-table"><caption className="el-sr">Messages planned per day</caption>
          <thead><tr><th scope="col">Day</th><th scope="col" className="num">${person ? 'Messages' : 'People'}</th><th scope="col">What</th><th scope="col">Note</th></tr></thead>
          <tbody>${s.days.map(function (d) { return h`<tr key=${d.day}><th scope="row">${d.label}</th><td className="num">${person ? d.count : num(d.people)}</td><td>${d.items.map(function (i) { return i.name; }).join(', ') || '–'}</td><td>${LEVEL[d.level]}${d.blocked.length ? ', ' + d.blocked[0].kind : ''}</td></tr>`; })}</tbody></table></div>`
        : h`<${Strip} s=${s} sel=${sel} person=${person} onSel=${setSel} />`}
      ${picked ? h`<${DayDetail} d=${picked} person=${person} />` : null}
      <p className="el-foot"><button type="button" className="el-link" onClick=${function () { setTable(!asTable); }}>${asTable ? 'Show as a calendar' : 'Show as a table'}</button>
        <span className="el-muted"> · ${person ? 'Number of messages for this person.' : 'Number of people who get at least one message.'} A day is too busy when ${s.cap > 0 ? 'someone is due more than your cap of ' + s.cap : 'someone is due more than one'}. Paths that depend on what they do are shown as if they take the first branch.</span></p>
    </section>`;
  }

  MC.views.eligibility = { Funnel: Funnel, Collisions: Collisions };
})();
