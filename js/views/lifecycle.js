/* Marketing Cloud - lifecycle depth views (Phase 7, lane N5): small components mounted where the work happens.
   MC.views.CapRules       every limit on messages as one list, rules you can add, who is held now, and program priority (Agents → Guardrails)
   MC.views.EntryPanel     a program's entry, re-entry, exit and goal in one plain panel with a labelled estimate (Always-on)
   MC.views.PublishGuard   what stands in the way of going live, and what a live edit does to people inside (journey editor, program editor)
   MC.views.AudienceInsight predictive and lookalike audiences, composition and side-by-side comparison (Audiences → Insight)
   All changes are logged catalog actions; every estimate says it is one. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  function R() { return window.React; }
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function num(n) { return MC.fmt ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function pct(x, dp) { return x == null ? '–' : MC.fmt.pct(x, dp === undefined ? 0 : dp); }
  function world() { return MC.store.getState(); }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  function Msg(p) { return p.msg ? h`<p className=${cx('lc-msg', p.msg.good ? 'is-good' : 'is-crit')} role="status">${p.msg.text}</p>` : null; }
  function usePaint() { return MC.hooks.useSelect(function (w) { return w.meta.tick; }); }

  /* ---------------- caps and priority ---------------- */
  var CHN = [{ value: 'any', label: 'Any channel' }, { value: 'email', label: 'Email' }, { value: 'sms', label: 'SMS' }, { value: 'push', label: 'Push' }];
  var TYP = [{ value: 'any', label: 'Marketing and lifecycle' }, { value: 'marketing', label: 'Marketing' }, { value: 'lifecycle', label: 'Lifecycle' }];
  var WIN = [1, 2, 3, 7, 14, 30].map(function (d) { return { value: String(d), label: d === 1 ? '1 day' : d + ' days' }; });
  function CapRules() {
    var React = R(), G = MC.guardrails, Select = ui('Select'), Field = ui('Field'), NumberInput = ui('NumberInput');
    usePaint();
    var w = world(), rows = G.capSummary(w), rules = G.capRules(w);
    var st = React.useState({ channel: 'email', type: 'any', max: 3, days: '7' }), d = st[0], setD = st[1];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var pressure = React.useMemo(function () { return G.capPressure(world()); }, [w.meta.tick, JSON.stringify(rules)]);
    var progs = MC.programs ? MC.programs.priorityList(w) : [];
    function save(list) {
      var r = dispatch('caps/update', { patch: { rules: list.map(function (x) { return { id: x.id, channel: x.channel, type: x.type, max: x.max, days: x.days }; }) } });
      setMsg(r.ok ? { good: true, text: 'Saved. Sends follow it from the next hour.' } : { good: false, text: r.error });
    }
    function add() {
      var id = 'r' + (1 + rules.reduce(function (m, x) { return Math.max(m, +String(x.id).replace(/\D/g, '') || 0); }, 0));
      save(rules.concat([{ id: id, channel: d.channel, type: d.type, max: Math.round(+d.max), days: +d.days }]));
    }
    return h`<section className="lc-caps" aria-labelledby="lc-caps-h" id="lc-caps">
      <h2 id="lc-caps-h" className="lc-h2">Everything that limits messages</h2>
      <p className="lc-muted">One list: the weekly limit per channel, the daily cap per kind of message, and your own rules. A person who has reached any of them is held back, and each journey step says what happens then. Order and shipping messages are never held back.</p>
      <ul className="lc-rows" id="lc-cap-rows">${rows.map(function (r) {
        return h`<li key=${r.id} className="lc-row"><span className=${cx('lc-tag', 'is-' + r.source)}>${r.source === 'weekly' ? 'Weekly limit' : r.source === 'daily' ? 'Daily cap' : 'Your rule'}</span>
          <span className="lc-row-text">${r.text}</span>
          ${r.source === 'rule' ? h`<${Btn} kind="ghost" size="sm" onClick=${function () { save(rules.filter(function (x) { return x.id !== r.id; })); }}>Remove<//>` : null}</li>`;
      })}</ul>
      <p className="lc-now num" id="lc-pressure">${pressure.held ? h`<strong>${num(pressure.held)}</strong> of ${num(pressure.people)} people are at one of your rules right now.` : (rules.length ? 'Nobody is at one of your rules right now.' : 'You have not added a rule of your own.')}</p>
      ${rules.length < G.CAP_MAX_RULES ? h`<div className="lc-add" role="group" aria-label="Add a rule">
        <${Field} id="lc-cap-ch" label="Channel"><${Select} id="lc-cap-ch" value=${d.channel} options=${CHN} onChange=${function (v) { setD(Object.assign({}, d, { channel: v })); }} /><//>
        <${Field} id="lc-cap-ty" label="Kind of message"><${Select} id="lc-cap-ty" value=${d.type} options=${TYP} onChange=${function (v) { setD(Object.assign({}, d, { type: v })); }} /><//>
        <${Field} id="lc-cap-max" label="Most messages" hint="1 to 8"><${NumberInput} id="lc-cap-max" value=${d.max} min=${1} max=${8} onChange=${function (v) { setD(Object.assign({}, d, { max: v == null ? 1 : v })); }} /><//>
        <${Field} id="lc-cap-days" label="In any"><${Select} id="lc-cap-days" value=${d.days} options=${WIN} onChange=${function (v) { setD(Object.assign({}, d, { days: v })); }} /><//>
        <${Btn} kind="secondary" id="lc-cap-add" onClick=${add}>Add rule<//>
      </div>` : null}
      <${Msg} msg=${msg} />
      ${progs.length ? h`<h3 className="lc-h3">Which program goes first</h3>
        <p className="lc-muted">When one person qualifies for two programs, the higher number goes first. Change it on the program.</p>
        <ol className="lc-prio" id="lc-prio">${progs.map(function (x) {
          return h`<li key=${x.id}><span className="lc-prio-n num">${x.priority}</span> <span>${x.name}</span> <span className="lc-muted">${x.onConflict === 'skip' ? 'skips if a stronger program has them' : 'waits up to 3 days for a stronger program'}${x.status !== 'live' ? ', ' + x.status : ''}</span></li>`; })}</ol>` : null}
    </section>`;
  }

  /* ---------------- the program entry panel ---------------- */
  function EntryPanel(p) {
    var React = R();
    usePaint();
    var w = world(), c = w.campaigns.byId[p.campaign.id] || p.campaign, ep = MC.programs.entryPanel(w, c), prog = MC.programs.norm(c.program);
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function toggleUnmatch(on) {
      var r = dispatch('campaign/setProgram', { id: c.id, patch: { exit: { onOrder: prog.exit.onOrder, onUnmatch: on } } });
      setMsg(r.ok ? { good: true, text: on ? 'Saved. People who stop matching the audience leave at the next day roll.' : 'Saved. People stay in even if they stop matching.' } : { good: false, text: r.error });
    }
    return h`<section className="lc-entry" id=${'lc-entry-' + c.id} aria-label="Who enters and when they leave">
      <p className="lc-sentence" id=${'lc-entry-sentence-' + c.id}>${ep.sentence}</p>
      <dl className="lc-dl">
        <dt>Starts when</dt><dd>${ep.trigger}</dd>
        <dt>Who can enter</dt><dd>${ep.filter}</dd>
        <dt>Coming back</dt><dd>${ep.reentry}</dd>
        <dt>Leaves</dt><dd>${ep.exit}. ${ep.exitUnmatch}.</dd>
        <dt>Goal</dt><dd>${ep.goal}</dd>
      </dl>
      <label className="lc-check"><input type="checkbox" id=${'lc-unmatch-' + c.id} checked=${!!prog.exit.onUnmatch} onChange=${function (e) { toggleUnmatch(e.target.checked); }} />
        <span>Leave when they no longer match the audience <span className="lc-muted">(checked once a day)</span></span></label>
      <p className="lc-estimate num" id=${'lc-estimate-' + c.id}><span className="lc-tag is-estimate">Estimate</span> ${ep.estimateText}</p>
      <${Msg} msg=${msg} />
    </section>`;
  }

  /* ---------------- the publish guard and people mid-flow ---------------- */
  function PublishGuard(p) {
    usePaint();
    var w = world(), c = w.campaigns.byId[p.campaign.id] || p.campaign, steps = p.steps || (c.journey && c.journey.steps) || [];
    var all = MC.programs.publishGuard(w, c, steps), findings = all.filter(function (f) { return f.rule !== 'overlap'; }), ovl = all.filter(function (f) { return f.rule === 'overlap'; });
    /* P9-D (N-10): every overlap with a live program is one line with a count, not one notice each */
    var ovlText = ovl.length ? (ovl.length === 1 ? ovl[0].text : 'This journey shares people with ' + ovl.length + ' live programs. The stronger program goes first and the other waits or skips.') : '';
    var blocks = findings.filter(function (f) { return f.severity === 'block'; });
    var live = c.status === 'live' || c.status === 'paused', mf = live && p.dirty ? MC.programs.midFlow(w, c, steps, { moveRemoved: !!p.moveRemoved }) : null;
    return h`<section className="lc-guard" id="lc-guard" aria-label="Before you go live">
      ${ovl.length ? h`<p className="lc-finding is-warn" id="lc-overlap"><span className="lc-tag is-warn">Worth a look</span> <span>${ovlText}</span> <button type="button" className="lc-link" id="lc-set-priorities" onClick=${function () { try { MC.nav.go('agents', { tab: 'guardrails' }); } catch (e) { /* no nav */ } }}>Set priorities</button></p>` : null}
      ${findings.length ? h`<ul className="lc-findings" id="lc-findings">${findings.map(function (f) {
        return h`<li key=${f.id} className=${cx('lc-finding', 'is-' + f.severity)}><span className=${cx('lc-tag', f.severity === 'block' ? 'is-block' : 'is-warn')}>${f.severity === 'block' ? 'Fix before going live' : 'Worth a look'}</span>
          <span>${f.text}${f.fix ? ' ' + f.fix : ''}</span>${f.stepId && p.onShow ? h` <button type="button" className="lc-link" onClick=${function () { p.onShow(f.stepId); }}>Show</button>` : null}</li>`; })}</ul>`
        : ovl.length ? null : h`<p className="lc-muted" id="lc-clear">Nothing stands in the way: every email has an unsubscribe link, every path leads somewhere, and people can leave.</p>`}
      ${blocks.length && !live ? h`<p className="lc-muted">Scheduling is held until the items above are fixed.</p>` : null}
      ${mf ? h`<div className="lc-midflow" id="lc-midflow"><p className="lc-sentence"><strong>If you save now:</strong> ${mf.sentence}</p>
        ${mf.leave.length || mf.move.length ? h`<label className="lc-check"><input type="checkbox" id="lc-move-removed" checked=${!!p.moveRemoved} onChange=${function (e) { p.onMove(e.target.checked); }} />
          <span>Move people on removed steps to the step that followed, instead of letting them leave</span></label>` : null}
        ${mf.carry.length ? h`<ul className="lc-list">${mf.carry.map(function (x) { return h`<li key=${x.id}>${num(x.people)} at “${x.name}” carry on with ${x.change}.</li>`; })}</ul>` : null}</div>` : null}
    </section>`;
  }

  /* ---------------- predictive, lookalike, composition, comparison ---------------- */
  function chart(n) { return MC.charts && MC.charts[n]; }
  function useSegs() { return MC.hooks.useSelect(function (w) { return w.segments; }); }
  function segOpts(segs) { return (segs.order || []).map(function (id) { return { value: id, label: segs.byId[id].name + ' (' + num(segs.byId[id].count || 0) + ')' }; }); }

  function Predictive() {
    var React = R(), Select = ui('Select'), Line = chart('LineChart'), Bar = chart('BarChart');
    var ks = React.useState('prop'), key = ks[0], setKey = ks[1], ts = React.useState(5), ti = ts[0], setTi = ts[1];
    var w = world(), I = MC.insight;
    var cv = React.useMemo(function () { return I.curve(w, key); }, [key, w.rev ? w.rev.profiles : 0]);
    var dr = React.useMemo(function () { return I.drivers(w, key); }, [key, w.rev ? w.rev.profiles : 0]);
    var pt = cv.points[Math.min(ti, cv.points.length - 1)], unit = key === 'ltv' ? function (x) { return MC.fmt.money(x); } : function (x) { return pct(x, 0); };
    return h`<section className="lc-card" id="lc-predictive" aria-labelledby="lc-pred-h">
      <h3 id="lc-pred-h" className="lc-h3">Predicted audiences</h3>
      <p className="lc-muted">Pick a score, then a threshold. The curve shows how many people you get against how much more likely they are than everyone. These are estimates from model scores, not promises.</p>
      <${Select} id="lc-pred-key" value=${key} options=${Object.keys(I.KEYS).map(function (k) { return { value: k, label: I.KEYS[k] }; })} onChange=${function (v) { setKey(v); }} />
      <label className="lc-label" htmlFor="lc-pred-th">Threshold: score of at least ${unit(pt.threshold)}</label>
      <input id="lc-pred-th" type="range" className="lc-range" min="0" max=${cv.points.length - 1} step="1" value=${Math.min(ti, cv.points.length - 1)} onChange=${function (e) { setTi(+e.target.value); }} />
      <p className="lc-now num" id="lc-pred-read"><strong>${num(pt.count)}</strong> people (${pct(pt.share, 0)}) ${pt.lift ? h`about <strong>${pt.lift.toFixed(1)}×</strong> as likely as everyone <span className="lc-tag is-estimate">Estimate</span>` : ''}</p>
      ${Line ? h`<${Line} height=${200} ariaLabel="People reached and expected lift as the threshold rises" xFormat=${function (x) { return unit(x); }} yFormat=${function (y) { return num(y); }}
        series=${[{ key: 'count', label: 'People at or above the threshold', points: cv.points.map(function (q) { return { x: q.threshold, y: q.count }; }) }]} />` : null}
      <h4 className="lc-h4">What goes with a high score</h4>
      <ul className="lc-list" id="lc-drivers">${dr.drivers.slice(0, 5).map(function (x) { return h`<li key=${x.key}>${x.text} <span className="lc-muted num">(strength ${x.strength.toFixed(2)})</span></li>`; })}</ul>
      <p className="lc-muted">${dr.note}</p>
    </section>`;
  }

  function Lookalike(p) {
    var React = R(), Select = ui('Select'), segs = useSegs(), Line = chart('LineChart');
    var ss = React.useState(segs.order[0] || ''), seed = ss[0], setSeed = ss[1], ks = React.useState(0.1), share = ks[0], setShare = ks[1];
    var ns = React.useState(''), name = ns[0], setName = ns[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var w = world(), I = MC.insight;
    var look = React.useMemo(function () { var b = seed && MC.segments.members(world(), seed); return b ? I.lookalike(world(), b) : null; }, [seed, w.rev ? w.rev.profiles : 0, w.rev ? w.rev.segCounts : 0]);
    if (!look) return h`<section className="lc-card" id="lc-lookalike"><h3 className="lc-h3">Lookalike audience</h3><p className="lc-muted">Create an audience first, then use it as the seed.</p></section>`;
    var k = Math.max(1, Math.min(look.ranked.length, Math.round(share * w.profiles.n))), pick = look.ranked.length ? I.pick(w, look, k) : { count: 0, lift: null, similarity: null, ids: [] };
    function save() {
      var nm = (name.trim() || 'Lookalike of ' + (segs.byId[seed] ? segs.byId[seed].name : 'seed') + ' (top ' + Math.round(share * 100) + '%)').slice(0, 60);
      var r = dispatch('segment/createStatic', { name: nm, source: 'csv', ids: pick.ids, label: nm });
      setMsg(r.ok ? { good: true, text: 'Saved the list “' + nm + '” with ' + num(pick.count) + ' people, as they are today.' } : { good: false, text: r.error });
    }
    return h`<section className="lc-card" id="lc-lookalike" aria-labelledby="lc-look-h">
      <h3 id="lc-look-h" className="lc-h3">Lookalike audience</h3>
      <p className="lc-muted">Find people who look like an audience you already have: similar age, tenure, orders, spend and interests. The wider you go, the less alike they are. This is an estimate, not a guarantee.</p>
      <label className="lc-label" htmlFor="lc-look-seed">Seed audience</label>
      <${Select} id="lc-look-seed" value=${seed} options=${segOpts(segs)} onChange=${function (v) { setSeed(v); setMsg(null); }} />
      ${look.warnings.length ? h`<ul className="lc-findings" id="lc-look-warn">${look.warnings.map(function (x) { return h`<li key=${x.id} className="lc-finding is-warn"><span className="lc-tag is-warn">${x.severity === 'block' ? 'Can’t run' : 'Seed quality'}</span> <span>${x.text}</span></li>`; })}</ul>` : null}
      ${look.ranked.length ? h`<label className="lc-label" htmlFor="lc-look-slider">Reach: the closest ${Math.round(share * 100)}% of everyone</label>
        <input id="lc-look-slider" type="range" className="lc-range" min="1" max="50" step="1" value=${Math.round(share * 100)} onChange=${function (e) { setShare(+e.target.value / 100); setMsg(null); }} />
        <p className="lc-now num" id="lc-look-read"><strong>${num(pick.count)}</strong> people${pick.lift ? ', about ' : ''}${pick.lift ? h`<strong>${pick.lift.toFixed(1)}×</strong> as likely to buy as everyone` : ''}, similarity ${pick.similarity === null ? '–' : pct(pick.similarity, 0)} <span className="lc-tag is-estimate">Estimate</span></p>
        ${Line ? h`<${Line} height=${180} ariaLabel="Expected lift against reach" xFormat=${function (x) { return pct(x, 0); }} yFormat=${function (y) { return y.toFixed(1) + '×'; }}
          series=${[{ key: 'lift', label: 'Expected lift (× everyone)', points: look.curve.filter(function (q) { return q.lift !== null; }).map(function (q) { return { x: q.share, y: q.lift }; }) }]} />` : null}
        <div className="lc-row-inline"><input className="lc-input" type="text" id="lc-look-name" aria-label="Name for the saved list" placeholder="Name (optional)" value=${name} onChange=${function (e) { setName(e.target.value); }} />
          <${Btn} kind="primary" id="lc-look-save" onClick=${save}>Save as a list<//></div>
        <p className="lc-muted">A saved list is fixed: it keeps exactly these people, even if they change later.</p>
        <${Msg} msg=${msg} />` : null}
    </section>`;
  }

  function Composition(p) {
    var Bar = chart('BarChart'), segs = useSegs();
    var w = world(), a = MC.segments.members(w, p.id), comp = a ? MC.insight.composition(w, a) : null;
    if (!comp) return null;
    function bars(list) { return list.map(function (x) { return { key: x.key, label: x.label, value: x.value }; }); }
    return h`<div className="lc-comp" id="lc-comp">
      <p className="lc-now num"><strong>${num(comp.count)}</strong> people. Reachable: ${comp.reach.map(function (x) { return x.label + ' ' + pct(x.share, 0); }).join(', ')}.</p>
      <div className="lc-grid">
        <div><h4 className="lc-h4">Region</h4>${Bar ? h`<${Bar} data=${bars(comp.region)} format="num" label="People by region" />` : null}</div>
        <div><h4 className="lc-h4">Value (by lifetime spend)</h4>${Bar ? h`<${Bar} data=${bars(comp.value)} format="num" label="People by spend band" />` : null}</div>
        <div><h4 className="lc-h4">Loyalty tier</h4>${Bar ? h`<${Bar} data=${bars(comp.tier)} format="num" label="People by tier" />` : null}</div>
        <div><h4 className="lc-h4">Can be reached on</h4>${Bar ? h`<${Bar} data=${bars(comp.reach)} format="num" label="People by reachable channel" />` : null}</div>
      </div>
      <h4 className="lc-h4">Consent</h4>
      <ul className="lc-list">${comp.consent.map(function (c) { return h`<li key=${c.channel}>${MC.CH.LABEL[c.channel]}: ${num(c.yes)} opted in, ${num(c.withdrawn)} withdrawn, ${num(c.none)} never agreed</li>`; })}</ul>
    </div>`;
  }

  function Compare() {
    var React = R(), Select = ui('Select'), segs = useSegs();
    var as = React.useState(segs.order[0] || ''), a = as[0], setA = as[1], bs = React.useState(segs.order[1] || segs.order[0] || ''), b = bs[0], setB = bs[1];
    var w = world();
    var cmp = React.useMemo(function () { var x = MC.segments.members(world(), a), y = MC.segments.members(world(), b); return x && y ? MC.insight.compare(world(), x, y) : null; }, [a, b, w.rev ? w.rev.segCounts : 0]);
    var opts = segOpts(segs);
    function row(label, fa, fb) { return h`<tr><th scope="row">${label}</th><td className="num">${fa}</td><td className="num">${fb}</td></tr>`; }
    return h`<section className="lc-card" id="lc-compare" aria-labelledby="lc-cmp-h">
      <h3 id="lc-cmp-h" className="lc-h3">Compare two audiences</h3>
      <div className="lc-row-inline"><div><label className="lc-label" htmlFor="lc-cmp-a">First</label><${Select} id="lc-cmp-a" value=${a} options=${opts} onChange=${setA} /></div>
        <div><label className="lc-label" htmlFor="lc-cmp-b">Second</label><${Select} id="lc-cmp-b" value=${b} options=${opts} onChange=${setB} /></div></div>
      ${cmp ? h`<p className="lc-now num" id="lc-cmp-overlap"><strong>${num(cmp.both)}</strong> people are in both (${pct(cmp.overlapOfA, 0)} of the first, ${pct(cmp.overlapOfB, 0)} of the second).</p>
        <table className="lc-table" id="lc-cmp-table"><caption className="lc-muted">Side by side</caption><thead><tr><th scope="col">Measure</th><th scope="col">${segs.byId[a] ? segs.byId[a].name : 'First'}</th><th scope="col">${segs.byId[b] ? segs.byId[b].name : 'Second'}</th></tr></thead><tbody>
          ${row('People', num(cmp.a.count), num(cmp.b.count))}
          ${row('Likely to buy (average)', pct(cmp.a.prop, 0), pct(cmp.b.prop, 0))}
          ${row('Likely to lapse (average)', pct(cmp.a.churn, 0), pct(cmp.b.churn, 0))}
          ${row('Predicted value (average)', MC.fmt.money(cmp.a.ltv), MC.fmt.money(cmp.b.ltv))}
          ${cmp.a.comp.reach.map(function (x, k) { return row('Reachable by ' + x.label.toLowerCase(), pct(x.share, 0), pct(cmp.b.comp.reach[k].share, 0)); })}
          ${cmp.a.comp.region.map(function (x, k) { return row('Region: ' + x.label, pct(x.share, 0), pct(cmp.b.comp.region[k].share, 0)); })}
        </tbody></table>` : null}
    </section>`;
  }

  function AudienceInsight() {
    var React = R(), Select = ui('Select'), segs = useSegs(), st = React.useState(segs.order[0] || ''), id = st[0], setId = st[1];
    return h`<div className="lc-insight" id="lc-insight">
      <section className="lc-card" aria-labelledby="lc-comp-h"><h3 id="lc-comp-h" className="lc-h3">Who is in an audience</h3>
        <label className="lc-label" htmlFor="lc-comp-pick">Audience</label><${Select} id="lc-comp-pick" value=${id} options=${segOpts(segs)} onChange=${setId} />
        <${Composition} id=${id} /></section>
      <${Predictive} /><${Lookalike} /><${Compare} />
    </div>`;
  }

  MC.views.CapRules = CapRules; MC.views.EntryPanel = EntryPanel; MC.views.PublishGuard = PublishGuard; MC.views.AudienceInsight = AudienceInsight;
})();
