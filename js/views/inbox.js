/* Marketing Cloud - the approvals desk and notification inbox (Phase 7, lane N2; D17, F11, docs/UX-STANDARD.md rules 3, 4, 14, 15).
   MC.views.ApprovalsDesk {children}: wraps the Approvals page. Tabs: Decisions (the existing list, with filters, sort and saved views),
   Inbox (per-person notifications: Done, Snooze, Open; settings per event type; the digest in plain sentences) and Rules and cover
   (approval rules with a "can they?" preview, and out of office with a colleague covering).
   MC.ui.DecisionFacts {dkey}: the decision-card standard that sits under every ask, suggestion and review: what it affects, what it costs,
   whether and until when it can be undone, why, what changed since you last looked, the audit trail, and Edit / Not now.
   MC.ui.DeskCtx: React context the existing lists read to apply the desk's filter and sort. Everything is read from MC.collab on the
   world and written with logged collab/* actions. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  MC.ui = MC.ui || {};
  var DOT = '·';

  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function persona() { try { return MC.uiStore.getState().persona || 'admin'; } catch (e) { return 'admin'; } }
  function dispatch(type, payload) { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; }
  function toast(text, tone, actions) { try { MC.uiStore.addToast({ text: text, tone: tone || 'good', actions: actions || [] }); } catch (e) { /* shell not ready */ } }
  function rel(w, t) { return MC.fmt && MC.fmt.rel ? MC.fmt.rel(t, w.meta.tick) : ''; }
  function num(n) { return Math.round(n).toLocaleString('en-US'); }
  function sameSlices(a, b) { return !!a && !!b && a.length === b.length && a.every(function (x, i) { return x === b[i]; }); }
  // Re-render when anything the collaboration views read changes.
  function useWorld() {
    return MC.hooks.useSelect(function (w) { return w ? [w.collab, w.proposals, w.missions, w.content, w.campaigns, w.segments, w.meta.tick] : null; }, sameSlices);
  }
  function nav(route, focus) { try { MC.uiStore.set({ drawer: null }); } catch (e) { /* noop */ } if (MC.nav && MC.nav.go) MC.nav.go(route, focus); }

  var DeskCtx = MC.ui.DeskCtx = R() ? R().createContext(null) : null;

  /* ======================= decision-card standard ======================= */
  function Trail(p) {
    var CB = MC.collab, w = p.w, tr = CB.trail(w, p.d);
    return h`<ol className="dc-trail" aria-label="Who did what">${tr.length ? tr.map(function (e, i) {
      return h`<li key=${i}><b>${CB.who(e.by)}</b> ${e.text} <span className="rv-cmeta">${DOT} ${rel(w, e.tick)}</span></li>`;
    }) : h`<li>Nothing recorded yet.</li>`}</ol>`;
  }

  function DecisionFacts(p) {
    var CB = MC.collab, Btn = ui('Button'), Details = ui('Details'), Comments = MC.views.Comments, who = persona();
    useWorld();
    var es = R().useState(null), err = es[0], setErr = es[1];
    var w = MC.store.getState();
    if (!w || !CB) return null;
    var d = CB.decisions(w).filter(function (x) { return x.key === p.dkey; })[0];
    if (!d) return null;
    var can = CB.canDecide(w, who, d), since = CB.changedSince(w, who, d), rev = d.reversible;
    var deferred = (CB.slice(w).inbox[who] || {})['decision:' + d.key];
    function open() { if (d.obj) { var t = CB.target(w, d.obj); nav(t[0], t[1]); } }
    function notNow() {
      var r = d.type === 'proposal' ? dispatch('proposal/reject', { id: d.id, reason: 'not-now' }) : dispatch('collab/defer', { person: who, key: d.key });
      if (!r.ok) setErr(r.error);
      else toast(d.type === 'proposal' ? 'Dismissed for now. The agent will wait a day before suggesting it again.' : 'Not now. It stays in Approvals and drops to the end of your list.', 'neutral');
    }
    function gotIt() { var r = dispatch('collab/seen', { person: who, keys: [d.key] }); if (!r.ok) setErr(r.error); }
    return h`<div className=${cx('dc', deferred && 'is-deferred')} data-decision=${d.key}>
      ${since ? h`<p className="dc-since" role="group" aria-label="Changed since you last looked"><b>Changed since you last looked:</b> ${since.changed.join(', ')}.
        ${Btn ? h` <${Btn} kind="ghost" size="sm" onClick=${gotIt}>Got it<//>` : null}</p>` : null}
      <dl className="dc-facts">
        ${p.noBecause ? null : h`<div><dt>Because</dt><dd>${d.because || 'No reason was given.'}</dd></div>`}
        ${d.diff && d.diff.length ? h`<div><dt>Change</dt><dd>${d.diff.slice(0, 4).map(function (x, i) { return h`<span key=${i} className="hx-change"><span className="hx-ck">${x.label}</span><span className="hx-before">${x.before}</span><span className="hx-arrow" aria-hidden="true">→</span><span className="hx-after">${x.after}</span></span>`; })}</dd></div>`
          : (d.steps && d.steps.length ? h`<div><dt>Steps</dt><dd><ol className="dc-steps">${d.steps.slice(0, 5).map(function (s, i) { return h`<li key=${i}>${s}</li>`; })}</ol></dd></div>` : null)}
        <div><dt>Affects</dt><dd>${d.affected.text}</dd></div>
        <div><dt>Cost</dt><dd>${d.cost.text}</dd></div>
        <div><dt>Undo</dt><dd>${rev ? h`<b>${rev.label}.</b> ${rev.window}` : 'Not stated.'}</dd></div>
      </dl>
      ${!can.ok ? h`<p className="dc-why" role="status">${can.why}</p>` : (can.rule || can.covering ? h`<p className="dc-why">${can.why}</p>` : null)}
      ${deferred ? h`<p className="dc-why">You chose not now on this ${rel(w, (CB.slice(w).trail[d.key] || []).slice(-1).map(function (e) { return e.tick; })[0] || d.tick)}.</p>` : null}
      <div className="dc-actions">
        ${Btn && d.obj ? h`<${Btn} kind="secondary" size="sm" onClick=${open}>Edit<//>` : null}
        ${Btn && can.ok && !deferred ? h`<${Btn} kind="ghost" size="sm" onClick=${notNow}>Not now<//>` : null}
      </div>
      ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}
      ${d.obj && Comments && !(d.type === 'review' && d.obj.kind === 'message') ? h`<${Comments} kind=${d.obj.kind} id=${d.obj.id} className="dc-talk" />` : null}
      <${Details} summary="Who did what" open=${false}><${Trail} w=${w} d=${d} /><//>
    </div>`;
  }
  MC.ui.DecisionFacts = DecisionFacts;

  /* ======================= inbox ======================= */
  var TYPE_LABEL = { mention: 'Mention', reply: 'Reply', agent: 'Agent', ask: 'Needs you', decided: 'Settled', done: 'Done by agents' };

  function InboxRow(p) {
    var r = p.r, w = p.w, who = persona(), Btn = ui('Button');
    var ss = R().useState(false), picking = ss[0], setPicking = ss[1];
    var es = R().useState(null), err = es[0], setErr = es[1];
    function act(op, until) {
      var r2 = dispatch('collab/inbox', { person: who, key: r.key, op: op, until: until });
      if (!r2.ok) { setErr(r2.error); return; }
      setPicking(false);
      var back = { person: who, key: r.key, op: op === 'done' ? 'reopen' : 'unsnooze' };
      toast(op === 'done' ? 'Marked done.' : 'Snoozed. It returns on new activity' + (until ? ' or at the time you chose' : '') + '.', 'neutral', [{ label: 'Undo', kind: 'dispatch', action: { type: 'collab/inbox', payload: back } }]);
    }
    function open() {
      if (r.type === 'ask' || r.type === 'done') { nav('approvals'); return; }
      if (r.obj) { var t = MC.collab.target(w, r.obj); nav(t[0], t[1]); }
    }
    var later = [['In 4 hours', 4], ['Tomorrow', 24], ['In 3 days', 72]];
    return h`<li className=${cx('ib-row', 'is-' + r.type)} data-inbox=${r.key}>
      <p className="ib-meta"><span className="cb-tag">${TYPE_LABEL[r.type]}</span> ${DOT} ${rel(w, r.tick)}${r.returned ? ' ' + DOT + ' back with new activity' : ''}</p>
      <p className="ib-title">${r.title}</p>
      <p className="ib-text">${r.text}</p>
      <span className="rv-actions">
        ${Btn ? h`<${Btn} kind="secondary" size="sm" onClick=${open}>Open<//>
          <${Btn} kind="ghost" size="sm" onClick=${function () { act('done'); }}>Done<//>
          <${Btn} kind="ghost" size="sm" aria-expanded=${picking ? 'true' : 'false'} onClick=${function () { setPicking(!picking); }}>Snooze<//>` : null}
      </span>
      ${picking && Btn ? h`<span className="rv-actions" role="group" aria-label="Snooze until">${later.map(function (l) { return h`<${Btn} key=${l[0]} kind="secondary" size="sm" onClick=${function () { act('snooze', w.meta.tick + l[1]); }}>${l[0]}<//>`; })}
        <${Btn} kind="secondary" size="sm" onClick=${function () { act('snooze'); }}>Until something happens<//></span>` : null}
      ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}
    </li>`;
  }

  function Switch(p) {
    return h`<label className="ib-sw"><input type="checkbox" checked=${!!p.on} disabled=${!!p.disabled} onChange=${function (e) { p.onChange(e.target.checked); }} /> <span>${p.label}</span></label>`;
  }

  function Inbox() {
    var CB = MC.collab, who = persona(), Btn = ui('Button'), Details = ui('Details'), Sel = ui('Select');
    useWorld();
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var w = MC.store.getState();
    if (!w || !CB) return null;
    var ib = CB.inbox(w, who), prefs = CB.prefs(w, who), freq = CB.digestFreq(w, who), dg = freq === 'off' ? null : CB.digest(w, who, freq);
    var asks = ib.rows.filter(function (r) { return r.type === 'ask'; }), others = ib.rows.filter(function (r) { return r.type !== 'ask'; });
    var covering = CB.coveringFor(w, who);
    function setPref(ev, k, v) { var o = { person: who, event: ev }; o[k] = v; var r = dispatch('collab/prefs', o); setMsg(r.ok ? null : r.error); }
    function setFreq(v) { var r = dispatch('collab/digest', { person: who, freq: v }); setMsg(r.ok ? null : r.error); }
    var person = MC.catalog.persona(who);
    return h`<div className="ib" id="inbox-panel">
      <p className="app-page-lede">${ib.count ? num(ib.count) + (ib.count === 1 ? ' thing needs' : ' things need') + ' your attention, ' + (person ? person.name.split(' ')[0] : 'you') + '.' : 'You are caught up. New mentions, replies and decisions appear here.'}
        ${ib.snoozed.length ? ' ' + num(ib.snoozed.length) + ' snoozed.' : ''}</p>
      ${covering.length ? h`<p className="dc-why">You are covering approvals for ${covering.map(function (c) { return MC.catalog.personaName(c.from); }).join(', ')} while they are away.</p>` : null}
      ${dg ? h`<section className="ib-digest" aria-label=${dg.subject}><h3 className="app-asks-sub">${dg.subject}</h3>
        <ul>${dg.lines.map(function (l, i) { return h`<li key=${i}>${l}</li>`; })}</ul>
        ${dg.next ? h`<p className="rv-hint">Next one: ${MC.fmt.stamp(dg.next)}. ${freq === 'daily' ? 'A digest is skipped when nothing changed.' : ''}</p>` : null}</section>` : null}
      ${others.length ? h`<ul className="ib-list" aria-label="Notifications">${others.map(function (r) { return h`<${InboxRow} key=${r.key} r=${r} w=${w} />`; })}</ul>` : null}
      ${asks.length > 3 ? h`<p className="ib-title"><b>${num(asks.length)} decisions wait for you.</b> ${Btn ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { MC.collabDesk && MC.collabDesk.setTab('decisions'); }}>Open decisions<//>` : null}</p>`
        : (asks.length ? h`<ul className="ib-list" aria-label="Decisions for you">${asks.map(function (r) { return h`<${InboxRow} key=${r.key} r=${r} w=${w} />`; })}</ul>` : null)}
      ${!ib.rows.length ? h`<p className="rv-empty">Nothing here. Comments that mention you, replies in threads you joined, and decisions that need you land here.</p>` : null}
      ${ib.snoozed.length ? h`<${Details} summary=${'Snoozed (' + ib.snoozed.length + ')'} open=${false}><ul className="ib-list">${ib.snoozed.map(function (r) {
        return h`<li key=${r.key} className="ib-row"><p className="ib-title">${r.title}</p><p className="ib-text">${r.text}</p>
          ${Btn ? h`<span className="rv-actions"><${Btn} kind="ghost" size="sm" onClick=${function () { dispatch('collab/inbox', { person: who, key: r.key, op: 'unsnooze' }); }}>Bring back now<//></span>` : null}</li>`; })}</ul><//>` : null}
      <${Details} summary="What reaches your inbox and digest" open=${false}>
        <table className="ib-prefs"><thead><tr><th scope="col">Event</th><th scope="col">In your inbox</th><th scope="col">In your digest</th></tr></thead><tbody>
          ${CB.EVENTS.map(function (e) { return h`<tr key=${e.id}><th scope="row">${e.label}</th>
            <td><${Switch} on=${prefs[e.id].app} label=${'Inbox: ' + e.label} onChange=${function (v) { setPref(e.id, 'app', v); }} /></td>
            <td><${Switch} on=${prefs[e.id].digest} label=${'Digest: ' + e.label} onChange=${function (v) { setPref(e.id, 'digest', v); }} /></td></tr>`; })}</tbody></table>
        <div className="ib-freq"><label htmlFor="ib-freq" className="rv-hint">Digest</label>
          <${Sel} id="ib-freq" size="sm" value=${freq} options=${[{ value: 'daily', label: 'Every day' }, { value: 'weekly', label: 'Every week' }, { value: 'off', label: 'Off' }]} onChange=${setFreq} /></div>
        ${msg ? h`<p className="rv-msg is-crit" role="alert">${msg}</p>` : null}
      <//>
    </div>`;
  }

  /* ======================= rules and cover ======================= */
  var CH_LIST = ['email', 'sms', 'push'];
  function RuleEditor(p) {
    var CB = MC.collab, Btn = ui('Button'), Sel = ui('Select'), r = p.rule;
    var st = R().useState(r ? { action: r.action, channel: r.channel, tk: r.threshold.kind, tv: String(r.threshold.value || ''), approvers: r.approvers.slice() } : { action: 'send', channel: 'any', tk: 'none', tv: '', approvers: ['manager'] }), f = st[0], set = st[1];
    var es = R().useState(null), err = es[0], setErr = es[1];
    function up(k, v) { var o = Object.assign({}, f); o[k] = v; set(o); }
    function save() {
      var payload = { id: r ? r.id : undefined, action: f.action, channel: f.channel, threshold: { kind: f.tk, value: f.tk === 'none' ? 0 : Number(f.tv) }, approvers: f.approvers };
      var x = dispatch('collab/rule', payload);
      if (!x.ok) setErr(x.error); else { setErr(null); p.onDone(); }
    }
    function toggle(id) { up('approvers', f.approvers.indexOf(id) >= 0 ? f.approvers.filter(function (a) { return a !== id; }) : f.approvers.concat([id])); }
    var uid = 'rl-' + (r ? r.id : 'new');
    return h`<fieldset className="rl-edit"><legend className="rv-hint">${r ? 'Edit rule' : 'New rule'}</legend>
      <label htmlFor=${uid + '-a'}>When the change is about</label>
      <${Sel} id=${uid + '-a'} size="sm" value=${f.action} options=${[{ value: 'any', label: 'Anything' }].concat(CB.CLASSES.map(function (c) { return { value: c, label: CB.CLASS_LABEL[c] }; }))} onChange=${function (v) { up('action', v); }} />
      <label htmlFor=${uid + '-c'}>on</label>
      <${Sel} id=${uid + '-c'} size="sm" value=${f.channel} options=${[{ value: 'any', label: 'Any channel' }].concat(CH_LIST.map(function (c) { return { value: c, label: (MC.CH && MC.CH.LABEL && MC.CH.LABEL[c]) || c }; }))} onChange=${function (v) { up('channel', v); }} />
      <label htmlFor=${uid + '-t'}>and it is</label>
      <${Sel} id=${uid + '-t'} size="sm" value=${f.tk} options=${[{ value: 'none', label: 'any size' }, { value: 'spend', label: 'a spend change of at least' }, { value: 'audience', label: 'reaching at least this many people' }]} onChange=${function (v) { up('tk', v); }} />
      ${f.tk !== 'none' ? h`<label className="k-sr" htmlFor=${uid + '-v'}>Amount</label><input id=${uid + '-v'} className="vw-input rl-num" type="number" min="1" value=${f.tv} onChange=${function (e) { up('tv', e.target.value); }} />` : null}
      <fieldset className="rl-who"><legend className="rv-hint">Who approves</legend>${MC.catalog.PERSONAS.map(function (pp) {
        return h`<${Switch} key=${pp.id} on=${f.approvers.indexOf(pp.id) >= 0} label=${pp.name + ' (' + pp.role + ')'} onChange=${function () { toggle(pp.id); }} />`; })}</fieldset>
      <span className="rv-actions">${Btn ? h`<${Btn} kind="primary" size="sm" onClick=${save}>Save rule<//><${Btn} kind="ghost" size="sm" onClick=${p.onDone}>Cancel<//>` : null}</span>
      ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}
    </fieldset>`;
  }

  function CanThey() {
    var CB = MC.collab, Sel = ui('Select');
    useWorld();
    var st = R().useState({ person: 'manager', action: 'spend', channel: 'any', amount: '2000', people: '' }), f = st[0], set = st[1];
    var w = MC.store.getState();
    function up(k, v) { var o = Object.assign({}, f); o[k] = v; set(o); }
    var res = CB.preview(w, f.person, { action: f.action, channel: f.channel, amount: Number(f.amount) || 0, people: Number(f.people) || 0 });
    var p = MC.catalog.persona(f.person);
    return h`<section className="rl-can" aria-label="Can they approve this?"><h3 className="app-asks-sub">Can they?</h3>
      <div className="rl-row">
        <label htmlFor="cn-p" className="k-sr">Person</label><${Sel} id="cn-p" size="sm" value=${f.person} options=${MC.catalog.PERSONAS.map(function (x) { return { value: x.id, label: x.name }; })} onChange=${function (v) { up('person', v); }} />
        <label htmlFor="cn-a" className="k-sr">Kind of change</label><${Sel} id="cn-a" size="sm" value=${f.action} options=${CB.CLASSES.map(function (c) { return { value: c, label: CB.CLASS_LABEL[c] }; })} onChange=${function (v) { up('action', v); }} />
        <label htmlFor="cn-c" className="k-sr">Channel</label><${Sel} id="cn-c" size="sm" value=${f.channel} options=${[{ value: 'any', label: 'Any channel' }].concat(CH_LIST.map(function (c) { return { value: c, label: (MC.CH && MC.CH.LABEL && MC.CH.LABEL[c]) || c }; }))} onChange=${function (v) { up('channel', v); }} />
        <label htmlFor="cn-m" className="rv-hint">Spend change $</label><input id="cn-m" className="vw-input rl-num" type="number" min="0" value=${f.amount} onChange=${function (e) { up('amount', e.target.value); }} />
        <label htmlFor="cn-n" className="rv-hint">People reached</label><input id="cn-n" className="vw-input rl-num" type="number" min="0" value=${f.people} onChange=${function (e) { up('people', e.target.value); }} />
      </div>
      <p className=${cx('rl-verdict', res.ok ? 'is-yes' : 'is-no')} role="status"><b>${res.ok ? 'Yes' : 'No'}, ${p ? p.name.split(' ')[0] : 'they'} ${res.ok ? 'can approve this.' : 'can’t approve this.'}</b> ${res.why}${res.note ? ' ' + res.note : ''}</p>
    </section>`;
  }

  var STARTER = [
    { action: 'send', channel: 'any', threshold: { kind: 'audience', value: 5000 }, approvers: ['manager', 'legal'] },
    { action: 'spend', channel: 'any', threshold: { kind: 'spend', value: 2000 }, approvers: ['manager'] },
    { action: 'offer', channel: 'any', threshold: { kind: 'none', value: 0 }, approvers: ['manager', 'legal'] }
  ];
  function RulesCover() {
    var CB = MC.collab, Btn = ui('Button'), Sel = ui('Select'), who = persona();
    useWorld();
    var ed = R().useState(null), editing = ed[0], setEditing = ed[1];
    var as = R().useState({ delegate: '', hours: '' }), af = as[0], setAf = as[1];
    var es = R().useState(null), err = es[0], setErr = es[1];
    var w = MC.store.getState();
    if (!w || !CB) return null;
    var rules = CB.rules(w), away = CB.away(w, who), admin = MC.catalog.can(who, 'settings');
    function goAway() {
      var r = dispatch('collab/away', { person: who, on: true, delegate: af.delegate, until: af.hours ? w.meta.tick + Number(af.hours) : undefined });
      setErr(r.ok ? null : r.error);
      if (r.ok) toast('You are away. ' + MC.catalog.personaName(af.delegate) + ' covers your approvals.', 'good', [{ label: 'Undo', kind: 'dispatch', action: { type: 'collab/away', payload: { person: who, on: false } } }]);
    }
    function back() { var r = dispatch('collab/away', { person: who, on: false }); setErr(r.ok ? null : r.error); }
    function remove(id) { var r = dispatch('collab/ruleRemove', { id: id }); if (!r.ok) setErr(r.error); else toast('Rule removed.', 'neutral', [{ label: 'Undo', kind: 'dispatch', action: { type: 'collab/rule', payload: STARTER[0] } }]); }
    function starter() { STARTER.forEach(function (s) { var r = dispatch('collab/rule', s); if (!r.ok) setErr(r.error); }); }
    var covers = MC.catalog.PERSONAS.filter(function (x) { return x.id !== who && MC.catalog.can(x.id, 'approve'); });
    return h`<div className="rl" id="rules-panel">
      <section aria-label="Out of office"><h3 className="app-asks-sub">Out of office</h3>
        ${away ? h`<p>You are away. ${MC.catalog.personaName(away.delegate)} covers your approvals${away.until ? ' until ' + MC.fmt.stamp(away.until) : ' until you are back'}.</p>
          ${Btn ? h`<${Btn} kind="secondary" size="sm" onClick=${back}>I am back<//>` : null}`
          : h`<p className="rv-hint">When you are away, a colleague you pick can approve what a rule would send to you.</p>
            <div className="rl-row"><label htmlFor="oo-d" className="rv-hint">Covered by</label>
              <${Sel} id="oo-d" size="sm" value=${af.delegate} options=${[{ value: '', label: 'Pick a colleague' }].concat(covers.map(function (x) { return { value: x.id, label: x.name }; }))} onChange=${function (v) { setAf({ delegate: v, hours: af.hours }); }} />
              <label htmlFor="oo-h" className="rv-hint">for</label>
              <${Sel} id="oo-h" size="sm" value=${af.hours} options=${[{ value: '', label: 'Until I am back' }, { value: '24', label: '1 day' }, { value: '72', label: '3 days' }, { value: '168', label: '1 week' }]} onChange=${function (v) { setAf({ delegate: af.delegate, hours: v }); }} />
              ${Btn ? h`<${Btn} kind="primary" size="sm" disabled=${!af.delegate} onClick=${goAway}>I am away<//>` : null}</div>`}
      </section>
      <section aria-label="Approval rules"><h3 className="app-asks-sub">Approval rules</h3>
        <p className="rv-hint">${rules.length ? 'The first rule that fits a change decides who can approve it. Admins can always approve.' : 'No rules yet, so anyone whose role can approve may approve anything.'}</p>
        ${rules.length ? h`<ol className="rl-list">${rules.map(function (r) { return h`<li key=${r.id}><span>${CB.ruleSentence(w, r)}.</span>
          ${admin && Btn ? h`<span className="rv-actions"><${Btn} kind="ghost" size="sm" onClick=${function () { setEditing(r.id); }}>Edit<//><${Btn} kind="ghost" size="sm" onClick=${function () { remove(r.id); }}>Remove<//></span>` : null}
          ${editing === r.id ? h`<${RuleEditor} rule=${r} onDone=${function () { setEditing(null); }} />` : null}</li>`; })}</ol>` : null}
        ${admin && Btn ? (editing === 'new' ? h`<${RuleEditor} rule=${null} onDone=${function () { setEditing(null); }} />`
          : h`<span className="rv-actions"><${Btn} kind="secondary" size="sm" onClick=${function () { setEditing('new'); }}>Add a rule<//>
            ${!rules.length ? h`<${Btn} kind="ghost" size="sm" onClick=${starter}>Start from suggested rules<//>` : null}</span>`) : h`<p className="rv-hint">Only an admin can change the rules.</p>`}
      </section>
      <${CanThey} />
      ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}
    </div>`;
  }

  /* ======================= desk ======================= */
  // P8-A: the Inbox moved to Settings -> Notifications; ?ap=inbox opens it there. Approvals keeps Decisions and Rules and cover.
  var TABS = ['decisions', 'rules'];
  function tabFromAddress() {
    try {
      var t = new URL(window.location.href).searchParams.get('ap');
      if (t === 'inbox') { window.setTimeout(function () { if (MC.nav && MC.nav.go) MC.nav.go('settings', 'notifications'); }, 0); return 'decisions'; }
      return TABS.indexOf(t) >= 0 ? t : 'decisions';
    } catch (e) { return 'decisions'; }
  }
  function tabToAddress(t) {
    try { var u = new URL(window.location.href); if (t === 'decisions') u.searchParams.delete('ap'); else u.searchParams.set('ap', t); window.history.replaceState(window.history.state, '', u.toString()); } catch (e) { /* no history */ }
  }

  function ApprovalsDesk(p) {
    var CB = MC.collab, VS = MC.savedViews, Tabs = ui('Tabs'), Sel = ui('Select'), who = persona();
    var ts = R().useState(tabFromAddress), tab = ts[0], setTab = ts[1];
    var vst = VS ? VS.useViewState('approvals') : [null, null], vs = vst[0], setVs = vst[1];
    useWorld();
    var compact = MC.hooks && MC.hooks.useMedia ? MC.hooks.useMedia('(max-width: 759.98px)') : false;   // P8-A
    var w = MC.store.getState();
    MC.collabDesk = { setTab: function (t) { setTab(t); tabToAddress(t); } };
    var all = w && CB ? CB.decisions(w) : [];
    // Baseline "last looked": when the person leaves the decisions or the page, remember what they saw.
    var latest = R().useRef(null); latest.current = { who: who };
    R().useEffect(function () {
      return function () {
        try { var ww = MC.store.getState(), keys = ww ? CB.unseen(ww, latest.current.who) : []; if (keys.length) dispatch('collab/seen', { person: latest.current.who, keys: keys.slice(0, 200) }); } catch (e) { /* best effort */ }
      };
    }, []);
    if (!w || !CB) return p.children || null;
    var inboxN = CB.inboxCount(w, who);
    var fields = [
      { key: 'name', label: 'Name', get: function (d) { return d.title; } },
      { key: 'type', label: 'Type', get: function (d) { return d.type === 'ask' ? 'Goal question' : d.type === 'review' ? 'Content review' : 'Agent suggestion'; }, filter: true },
      { key: 'from', label: 'From', get: function (d) { return d.fromName; }, filter: true },
      { key: 'risk', label: 'Risk', get: function (d) { return d.risk; }, filter: true },
      { key: 'kind', label: 'About', get: function (d) { return d.classes.map(function (c) { return CB.CLASS_LABEL[c]; }); }, filter: true },
      { key: 'mine', label: 'Waiting on', get: function (d) { var c = CB.canDecide(w, who, d); return c.ok ? 'Me' : 'Someone else'; }, filter: true },
      { key: 'affects', label: 'People affected', num: true, get: function (d) { return d.affected.people; } },
      { key: 'spend', label: 'Spend change', num: true, get: function (d) { return d.amount; } },
      { key: 'tick', label: 'Asked', num: true, get: function (d) { return d.tick; } }];
    var spec = { list: 'approvals', searchKeys: ['name', 'from'], fields: fields };
    var shown = VS ? VS.apply(all, spec, vs) : all;
    var keep = {}; shown.forEach(function (d, i) { keep[d.key] = i; });
    var filtered = VS && !VS.isDefault(vs);
    var ctx = { active: true, filtered: filtered, keep: function (k) { return !filtered || keep[k] !== undefined; }, rank: function (k) { return keep[k] === undefined ? 1e9 : keep[k]; }, sorted: !!(vs && vs.sort) };
    var sort = vs && vs.sort ? vs.sort.key + ':' + vs.sort.dir : '';
    function setSort(v) { if (!VS) return; var sp = v ? v.split(':') : null; setVs(Object.assign({}, vs, { sort: sp ? { key: sp[0], dir: sp[1] } : null })); }
    function go(t) { setTab(t); tabToAddress(t); }
    var nDec = all.filter(function (d) { return d.type !== 'proposal'; }).length;
    var tabs = [{ id: 'decisions', label: 'Decisions', count: nDec || undefined, countTone: nDec ? 'agent' : null }   /* P8-A: the tab counts decisions, like the rail; suggestions are labelled in the page */, { id: 'rules', label: 'Rules and cover' }];
    var Det = ui('Details');
    var barEl = VS && all.length > 1 ? h`<div className="desk-bar"><${VS.Bar} list="approvals" spec=${spec} rows=${all} shown=${shown} state=${vs} label="decisions" onState=${setVs} />
            <span className="desk-sort"><label htmlFor="desk-sort" className="rv-hint">Sort</label>
              <${Sel} id="desk-sort" size="sm" value=${sort} options=${[{ value: '', label: 'Oldest first' }, { value: 'tick:desc', label: 'Newest first' }, { value: 'affects:desc', label: 'Most people affected' }, { value: 'spend:desc', label: 'Biggest spend change' }, { value: 'name:asc', label: 'Name' }]} onChange=${setSort} /></span></div>` : null;
    // P8-A: on a phone the filters sit behind one line so the first decision is on screen without scrolling past them
    var barOut = barEl && Det ? h`<${Det} id="desk-filter-d" summary="Filter and sort" open=${filtered ? true : undefined}>${barEl}<//>` : barEl;
    return h`<div className="desk">
      ${Tabs ? h`<${Tabs} id="desk-tabs" label="Approvals" tabs=${tabs} value=${tab} onChange=${go} panelId="desk-panel" />` : null}
      <div id="desk-panel" role="tabpanel" aria-labelledby=${'desk-tabs-' + tab}>
        ${tab === 'decisions' ? h`<div>
          ${barOut}
          ${filtered && !shown.length ? h`<p className="rv-hint">Nothing waiting matches this view.</p>` : null}
          ${DeskCtx ? h`<${DeskCtx.Provider} value=${ctx}>${p.children}<//>` : p.children}
        </div>` : null}
        ${tab === 'rules' ? h`<${RulesCover} />` : null}
      </div>
    </div>`;
  }

  MC.views.ApprovalsDesk = ApprovalsDesk;
  MC.views.Inbox = Inbox;
  MC.views.RulesCover = RulesCover;
})();
