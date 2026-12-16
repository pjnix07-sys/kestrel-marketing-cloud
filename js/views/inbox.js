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
    return MC.hooks.useSelect(function (w) { return w ? [w.collab, w.proposals, w.missions, w.content, w.campaigns, w.segments, w.threads, w.meta.tick] : null; }, sameSlices);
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
      // a suggestion is dismissed (same words, toast and Undo as everywhere); a question is put off and stays in the inbox
      if (d.type === 'proposal') { var rd = MC.decisions.dismiss(d.id, 'not-now'); if (!rd.ok) setErr(rd.error); return; }
      var inv = []; try { inv = MC.catalog.inverse(MC.store.getState(), { type: 'collab/defer', payload: { person: who, key: d.key } }) || []; } catch (e0) { inv = []; }
      var r = dispatch('collab/defer', { person: who, key: d.key });
      if (!r.ok) setErr(r.error);
      else toast('Not now. It stays in the inbox and drops to the end of your list.', 'neutral', inv.length ? [{ label: 'Undo', kind: 'dispatch', action: inv[0] }] : []);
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
        ${Btn && can.ok && !deferred ? h`<${Btn} kind="ghost" size="sm" onClick=${notNow}>${d.type === 'proposal' ? 'Dismiss' : 'Not now'}<//>` : null}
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

  /* ======================= lane Q: the agent inbox (G5, G8) ======================= */
  /* One triage list. Every item is a thread with a type (Notify, Question, Review), one primary action and a reply box.
     Newest important first. Goals in progress sit under the list ("on the loop"): pause one, or reply to steer it.
     MC.agentInbox.items(w, who) is the model (tests read it); MC.views.AgentInbox is the page body. */
  var T_ = function () { return MC.threads; };
  var CP_ = function () { return MC.ui && MC.ui.companion; };
  var TYPE_NAME = { notify: 'Notify', question: 'Question', review: 'Review' };
  function assign() { return Object.assign.apply(Object, arguments); }
  function cap(s, n) { s = String(s || ''); return s.length > n ? MC.util.balanceQuotes(s.slice(0, n - 1) + '…') : s; }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function worldNow() { return MC.store.getState(); }
  function Mark(p) { var C = ui('AgentMark'); return C ? h`<${C} id=${p.id} size=${p.size || 14} />` : null; }
  function agentLabel(id) { try { return MC.lead.agentName(id); } catch (e) { return id; } }
  function roleOfAgent(id) { var rs = (MC.ask && MC.ask.ROLES) || [], i; for (i = 0; i < rs.length; i++) if (rs[i].agent === id) return rs[i].id; return id === 'guard' ? 'steward' : 'lead'; }
  function firstSentence(s) { return MC.util.firstSentence(s, 200); }
  function undoActs(ids) { return ids.map(function (id) { return { type: 'proposal/undo', payload: { id: id } }; }); }
  // Every part of an Undo runs; if some part cannot be put back the toast says which (kit.js reads the result of a run).
  function toastUndo(text, acts) {
    toast(text, 'good', acts && acts.length ? [{ label: 'Undo', kind: 'run', run: function () { return MC.decisions.undoActs(acts.slice().reverse(), 'changes'); } }] : []);
  }

  function inboxItems(w, who) {
    var CB = MC.collab, D = MC.decisions, out = [], cards = D ? D.find(w) : [], inCard = {};
    cards.forEach(function (c) { c.ids.forEach(function (id) { inCard[id] = c.key; }); });
    cards.forEach(function (c) { out.push({ key: c.key, type: 'question', kind: 'card', title: c.title, agentId: c.positions[0].agentId, roleId: c.positions[0].roleId, tick: c.tick, rank: 6, card: c, risk: c.risk }); });
    CB.decisions(w).forEach(function (d) {
      if (d.type === 'proposal' && inCard[d.id]) return;
      var can = CB.canDecide(w, who, d), rank = d.type === 'ask' ? 5 : (d.type === 'review' ? 3 : (d.risk === 'high' ? 4 : d.risk === 'medium' ? 2.5 : 1.5));
      out.push({ key: d.key, type: d.type === 'ask' ? 'question' : 'review', kind: d.type, title: d.title, agentId: d.agentId || (d.from || '').replace(/^agent:/, ''), roleId: roleOfAgent(d.agentId || (d.from || '').replace(/^agent:/, '')), tick: d.tick, rank: rank, d: d, risk: d.risk, can: can.ok });
    });
    // notifications: mentions, replies and what the team did (the collaboration inbox), and the agents' own moments
    CB.inbox(w, who).rows.forEach(function (r) { if (r.type === 'ask') return; out.push({ key: r.key, type: 'notify', kind: 'row', title: r.title, text: r.text, tick: r.tick, rank: 1, row: r, agentId: 'lead', roleId: 'lead' }); });
    T_().list(w).forEach(function (th) {
      th.turns.forEach(function (t) {
        if (t.by !== 'agent' || !t.moment || !t.moment.uninvited || (t.resolved && t.resolved.seen)) return;
        out.push({ key: 'n:' + th.id + ':' + t.id, type: 'notify', kind: 'moment', title: t.text, text: t.moment.why ? 'Why now: ' + t.moment.why : '', tick: t.tick, rank: 2, thread: th, turn: t, agentId: T_().agentOf(t.roleId), roleId: t.roleId });
      });
    });
    out.sort(function (a, b) { return (b.rank - a.rank) || (b.tick - a.tick) || (a.key < b.key ? -1 : 1); });
    return out;
  }
  // The low-risk suggestions you may approve together (not inside a decision card).
  function batchOf(w, who) { return MC.decisions.lowRisk(w, who); }   // the same set the Decisions tab offers (js/core/decisions.js)
  /* Round 5 (C): the Inbox is a briefing. goalOf puts an item under the goal it is about; digestOf is the lead's one paragraph. */
  var OLD_AFTER = 14 * 24;   // ticks are hours: a review older than 14 days moves to "Old"
  function isLiveGoal(m) { return !!m && m.status !== 'done' && m.status !== 'stopped'; }
  function goalOf(w, it) {
    var ms = w.missions, X = MC.xref, o = it.d && it.d.obj, id = it.d && it.d.missionId, x, t;
    if (!ms) return null;
    if (id && ms.byId[id]) return isLiveGoal(ms.byId[id]) ? ms.byId[id] : null;
    if (it.card && it.card.ids) { for (var i = 0; i < it.card.ids.length; i++) { x = w.proposals && w.proposals.byId[it.card.ids[i]]; if (x && x.missionId && ms.byId[x.missionId]) return isLiveGoal(ms.byId[x.missionId]) ? ms.byId[x.missionId] : null; if (x && x.target && !o) o = x.target; } }
    if (it.d && it.d.id && it.kind === 'proposal') { x = w.proposals && w.proposals.byId[it.d.id]; if (x && x.missionId && ms.byId[x.missionId]) return isLiveGoal(ms.byId[x.missionId]) ? ms.byId[x.missionId] : null; }
    if (o && o.kind && o.id && X && X.missionsOf) { t = X.missionsOf(w, o.kind, o.id).filter(isLiveGoal); return t[0] || null; }
    return null;
  }
  function isOld(w, it) { return it.type === 'review' && typeof it.tick === 'number' && it.tick < w.meta.tick - OLD_AFTER; }
  // One paragraph in the lead's voice: what the team did since you were last here, then the one or two things only you can decide. Pure.
  function digestOf(w, items) {
    var since = 0, t = w.meta.tick, did = [], made = 0, own = 0, steps = 0, live = 0, P = w.proposals || { order: [], byId: {} };
    try { var v = MC.home.visit(w); since = v && typeof v.baseline === 'number' ? v.baseline : Math.max(0, t - 72); } catch (e) { since = Math.max(0, t - 72); }
    P.order.forEach(function (id) {
      var p = P.byId[id], at = p && (typeof p.appliedTick === 'number' ? p.appliedTick : p.decidedTick);
      if (p && (p.status === 'auto' || p.status === 'applied') && typeof at === 'number' && at > since) { made++; if (p.status === 'auto') own++; }
    });
    ((w.missions && w.missions.order) || []).forEach(function (id) {
      ((w.missions.byId[id].log) || []).forEach(function (l) { if (l.kind === 'did' && l.tick > since && l.agentId && l.agentId !== 'lead') steps++; });
    });
    ((w.campaigns && w.campaigns.order) || []).forEach(function (id) { var c = w.campaigns.byId[id]; if (c && c.status === 'live' && c.startTick > since && c.startTick <= t) live++; });
    if (made) did.push(plural(made, 'change') + (own ? ' (' + own + ' on their own, each with Undo)' : ''));
    if (steps) did.push(plural(steps, 'step') + ' on your goals');
    if (live) did.push(plural(live, 'campaign') + ' went live');
    var total = made + steps + live, need = items.filter(function (i) { return (i.type === 'question' || (i.type === 'review' && i.risk === 'high')) && !isOld(w, i); }).slice(0, 2);
    var rest = items.filter(function (i) { return need.indexOf(i) < 0 && i.type !== 'notify' && !isOld(w, i); }).length;
    var s1 = total ? 'While you were away the team did ' + (did.length === 1 ? did[0] : plural(total, 'thing') + ': ' + did.join(', ').replace(/, ([^,]*)$/, ' and $1')) + '.' : 'Nothing new has happened since you were last here.';
    var s2 = need.length ? ' ' + (need.length === 1 ? 'One thing needs you' : 'Two things need you') + ': ' + need.map(function (i) { return '\u201c' + cap(i.title, 140).replace(/[.?!]$/, '') + '\u201d'; }).join(' and ') + '.' : ' Nothing is blocked on you.';
    var s3 = rest ? ' ' + (rest === 1 ? 'The other suggestion can wait.' : 'The other ' + rest + ' suggestions can wait.') : '';
    return { text: s1 + s2 + s3, did: total, need: need.map(function (i) { return i.key; }), rest: rest, since: since };
  }
  MC.agentInbox = { items: inboxItems, batch: batchOf, TYPE_NAME: TYPE_NAME, goalOf: goalOf, digest: digestOf, isOld: isOld, OLD_AFTER: OLD_AFTER };

  /* ---- a thread under an item: your replies and the agent's answers, as the same components the companion pane uses ---- */
  function threadHost(info, extra) {
    var host = {
      send: function (t, e) { return T_().send(info, t, assign({}, extra || {}, e || {})); },
      keep: function () {}, drop: function () {}, stale: function () { return false },
      reply: function (t) { return host.send(t); },
      redo: function (c, turn) { return host.send('Tell me more', c); }
    };
    return host;
  }
  function useThreads() { MC.hooks.useSelect(function (w) { return w ? w.threads : null; }); }
  function ThreadInline(p) {
    useThreads();
    var Btn = ui('Button'), info = p.info, extra = p.extra, host = R().useMemo(function () { return threadHost(info, extra); }, [T_().key(info)]);
    var ts = R().useState(''), text = ts[0], setText = ts[1], w = worldNow(), th = T_().byKey(w, T_().key(info));
    var reg = (CP_() && CP_().parts) || {}, turns = th ? th.turns.slice(-4) : [], last = th ? T_().latestAgentTurn(th) : null;
    function send(t) { t = String(t || '').trim(); if (t.length < 2) return; setText(''); host.send(t); if (p.onSent) p.onSent(); }
    var steps = assign({}, host, { reply: send });
    var role = T_().shortRole(info.roleId || 'lead'), id = 'ib-reply-' + String(p.id).replace(/[^a-zA-Z0-9_-]/g, '-');
    return h`<div className="qi-thread" data-thread=${info.object.id}>
      ${turns.length ? h`<ol className="qi-turns" aria-label=${'Conversation with ' + role} aria-live="polite">${turns.map(function (t) {
        if (t.by === 'you') return h`<li key=${t.id} className="cp-turn is-you"><p className="cp-you"><span className="cp-sr">You said: </span>${t.text}</p></li>`;
        var res = t.result || { parts: [] };
        return h`<li key=${t.id} className="cp-turn is-agent" data-turn=${t.id}><p className="cp-who"><${Mark} id=${T_().agentOf(t.roleId)} size=${13} /> <b>${T_().shortRole(t.roleId)}</b></p>
          <p className="cp-say">${t.text}</p>
          ${res.parts.map(function (part, i) { var Cmp = reg[part.type]; return Cmp ? h`<${Cmp} key=${i} part=${part} index=${i} turn=${t} thread=${th} host=${steps} latest=${last && last.id === t.id} />` : null; })}</li>`;
      })}</ol>` : null}
      <form className="qi-reply" onSubmit=${function (e) { e.preventDefault(); send(text); }}>
        <label className="k-sr" htmlFor=${id}>${'Reply to ' + role}</label>
        <input id=${id} className="cp-in qi-in" type="text" autoComplete="off" maxLength="400" value=${text} onChange=${function (e) { setText(e.target.value); }} placeholder=${p.placeholder || ('Reply to ' + role + ': “why”, “not now”')} />
        ${Btn ? h`<${Btn} kind="secondary" size="sm" type="submit" className="qi-send" disabled=${text.trim().length < 2}>Reply<//>` : null}
      </form>
    </div>`;
  }

  /* ---- the decision card: both positions, the evidence, a recommendation and the options (G8) ---- */
  function cardIsOpen(w, ids) { var P = w.proposals; return ids.every(function (id) { var x = P && P.byId[id]; return x && x.status === 'pending' && !x.supersededBy; }); }
  function DecisionCard(p) {
    var part = p.part, w = worldNow(), Btn = ui('Button'), Det = ui('Details'), es = R().useState(null), err = es[0], setErr = es[1];
    useWorld();
    var open = cardIsOpen(w, part.ids), st = p.turn && p.turn.resolved ? p.turn.resolved.decision : null;
    function pick(o) {
      var r = MC.store.dispatch({ type: 'decision/resolve', payload: { key: part.key, option: o.id, label: o.label, ids: part.ids.slice(), approve: o.approve.slice(), dismiss: o.dismiss.slice() } });
      if (!r || !r.ok) { setErr((r && r.error) || 'That did not go through.'); return; }
      setErr(null);
      if (p.turn && p.thread) T_().resolve(p.thread.id, p.turn.id, 'decision', 'picked');
      toastUndo('Decided: ' + o.label + '. Both proposals are settled.', undoActs(o.approve).concat(o.dismiss.map(function (id) { return { type: 'proposal/reopen', payload: { id: id } }; })));
    }
    var recId = part.recommendation && part.recommendation.pick;
    return h`<section className=${cx('dcard', !open && 'is-done')} data-card=${part.key} aria-label=${'Decision: ' + part.title}>
      <h3 className="dcard-t">${part.title}</h3>
      <div className="dcard-sides">${part.positions.map(function (x, i) {
        return h`<div key=${i} className="dcard-side" data-agent=${x.agentId}><p className="dcard-who"><${Mark} id=${x.agentId} size=${14} /> <b>${x.name}</b><span className="dcard-stance">${x.stance}</span></p><p className="dcard-text">${x.text}</p></div>`;
      })}</div>
      ${part.evidence.length ? h`<ul className="dcard-ev" aria-label="Evidence">${part.evidence.map(function (e, i) { return h`<li key=${i}><span>${e.label}</span> <b>${e.value}</b></li>`; })}</ul>` : null}
      <p className="dcard-reco"><b>Recommended.</b> ${part.recommendation.text}</p>
      ${open ? h`<div className="dcard-opts" role="group" aria-label="Your decision">${part.options.map(function (o) {
        return Btn ? h`<${Btn} key=${o.id} kind=${o.primary ? 'primary' : 'secondary'} size="sm" className=${cx('dcard-opt', o.primary && 'is-reco')} data-option=${o.id} onClick=${function () { pick(o); }}>${o.label}${o.recommended ? h` <span className="dcard-badge">Recommended</span>` : null}<//>`
          : h`<button key=${o.id} type="button" onClick=${function () { pick(o); }}>${o.label}</button>`; })}</div>`
        : h`<p className="cp-state" role="status">${st || !open ? 'Decided. Both proposals are settled.' : ''}</p>`}
      ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}
      ${Det && recId ? h`<${Det} summary="What each option does"><ul className="dcard-det">${part.options.map(function (o) { return h`<li key=${o.id}><b>${o.label}.</b> ${o.detail}</li>`; })}</ul><p className="cp-why-t">Approved changes keep their own Undo for the window shown on each.</p><//>` : null}
    </section>`;
  }

  /* ---- one inbox item ---- */
  function ItemActions(p) {
    var it = p.it, w = p.w, Btn = ui('Button'), who = persona(), es = R().useState(null), err = es[0], setErr = es[1];
    function run(act, label, undoIds) {
      // answers and approvals say what happened in the one shared way (same sentence, same Undo) on every page
      if (act.type === 'mission/answer') { var ra = MC.missions.answerAndTell(act.payload.id, act.payload.askId, act.payload.answer); if (!ra || ra.ok === false) setErr((ra && ra.error) || 'That did not go through.'); else setErr(null); return; }
      if (act.type === 'proposal/approve') { var rp = MC.decisions.approve(act.payload.id); if (!rp || rp.ok === false) setErr((rp && rp.error) || 'That did not go through.'); else setErr(null); return; }
      var r = MC.store.dispatch(act);
      if (!r || r.ok === false) { setErr((r && r.error) || 'That did not go through.'); return; }
      setErr(null); toastUndo(label, undoIds ? undoActs(undoIds) : []);
    }
    var btns = [], hint = null;
    if (it.kind === 'ask') {
      var d = it.d; (d.options || []).forEach(function (o) { btns.push({ label: o, primary: o === d.defaultOption, onClick: function () { run({ type: 'mission/answer', payload: { id: d.missionId, askId: d.id, answer: o } }, 'Answered: ' + o + '.'); }, disabled: !it.can }); });
    } else if (it.kind === 'proposal') {
      var low = it.risk === 'low';
      // high-risk changes need two different people: the first press is a sign-off, and the item says so
      var high = it.risk === 'high', so = (it.d && it.d.signoffs) || [];
      btns.push({ label: high ? 'Sign off' : 'Approve', primary: low, disabled: !it.can, onClick: function () { run({ type: 'proposal/approve', payload: { id: it.d.id } }, high && !so.length ? 'Signed off: ' + cap(it.title, 60) + '. It needs a second approver.' : 'Approved: ' + cap(it.title, 60), high && !so.length ? null : [it.d.id]); } });
      if (high && so.length) hint = 'Signed off by ' + so.map(function (x) { return MC.catalog.personaName(x.by); }).join(', ') + '. It needs a second approver.';
      else if (high) hint = 'High risk: two people approve it. Your sign-off is the first.';
      if (!low) btns.push({ label: 'Review', primary: true, onClick: function () { p.onOpen(); } });
    } else if (it.kind === 'review') {
      btns.push({ label: 'Open to review', primary: true, onClick: function () { var t = MC.collab.target(w, it.d.obj); nav(t[0], t[1]); } });
    } else if (it.kind === 'row') {
      btns.push({ label: 'Open', primary: true, onClick: function () { var r = it.row; if (r.type === 'done') { nav('agents', { tab: 'history' }); return; } if (r.obj) { var t = MC.collab.target(w, r.obj); nav(t[0], t[1]); } } });
      btns.push({ label: 'Done', onClick: function () { var r = dispatch('collab/inbox', { person: who, key: it.row.key, op: 'done' }); if (!r.ok) setErr(r.error); } });
    } else if (it.kind === 'moment') {
      btns.push({ label: 'Got it', primary: true, onClick: function () { T_().resolve(it.thread.id, it.turn.id, 'seen', 'dismissed'); } });
    }
    return h`<div className="qi-acts" role="group" aria-label="What you can do">${btns.map(function (b, i) { return Btn ? h`<${Btn} key=${i} kind=${b.primary ? 'primary' : (i === 0 ? 'secondary' : 'ghost')} size="sm" disabled=${b.disabled} onClick=${b.onClick}>${b.label}<//>` : null; })}${err ? h`<span className="rv-msg is-crit" role="alert">${err}</span>` : null}${hint ? h`<p className="qi-hint">${hint}</p>` : null}</div>`;
  }
  function InboxItem(p) {
    var it = p.it, w = p.w, es = R().useState(false), talk = es[0], setTalk = es[1], os = R().useState(false), more = os[0], setMore = os[1];
    var Det = ui('Details'), Btn = ui('Button'), DF = MC.ui.DecisionFacts;
    var info = MC.moments.itemInfo(it.key, it.title, it.roleId), body = null;
    if (it.kind === 'card') {
      var part = assign({ type: 'decision' }, it.card);
      body = h`<${DecisionCard} part=${part} />`;
    }
    var agent = it.kind === 'row' ? null : it.agentId, og = MC.owner ? goalOf(w, it) : null, ownerGoal = og ? { m: og, o: MC.owner.of(w, og) } : null;
    return h`<li className=${cx('qi', 'is-' + it.type)} data-item=${it.key} data-type=${it.type} data-kind=${it.kind}>
      <p className="qi-meta"><span className=${cx('qi-tag', 'is-' + it.type)}>${TYPE_NAME[it.type]}</span>${ownerGoal ? h`<span className="own-for"><${Mark} id=${agent || ownerGoal.o.agentId} size=${13} /><span>${(agent ? agentLabel(agent) : ownerGoal.o.name) + ', for ' + cap(ownerGoal.m.goalText || ownerGoal.m.title, 34)}</span></span>` : (agent ? h`<${Mark} id=${agent} size=${13} /><span>${agentLabel(agent)}</span>` : null)}<span className="qi-when">${DOT} ${rel(w, it.tick)}</span>${it.risk && it.risk !== 'low' && it.kind !== 'card' ? h`<span className=${'ap-risk is-' + it.risk}>${it.risk + ' risk'}</span>` : null}</p>
      ${it.kind === 'card' ? body : h`<p className="qi-title">${it.title}</p>
        ${it.kind === 'row' ? h`<p className="qi-text">${it.text}</p>` : (it.kind === 'moment' ? h`<p className="qi-text">${it.text}</p>` : (it.d && it.d.because ? h`<p className="qi-text">${firstSentence(it.d.because)}</p>` : null))}
        <${ItemActions} it=${it} w=${w} onOpen=${function () { setMore(true); }} />`}
      <div className="qi-foot">
        ${Btn ? h`<${Btn} kind="ghost" size="sm" className="qi-talk" aria-expanded=${talk ? 'true' : 'false'} onClick=${function () { setTalk(!talk); }}>${talk ? 'Hide reply' : 'Reply'}<//>` : null}
        ${(it.kind === 'proposal' || it.kind === 'ask') && Det && DF ? h`<${Det} summary="Why, cost and undo" open=${more ? true : undefined}><${DF} dkey=${it.key} noBecause=${!!(it.d && it.d.because)} /><//>` : null}
      </div>
      ${talk ? h`<${ThreadInline} id=${it.key} info=${info} extra=${{ roleId: it.roleId }} />` : null}
    </li>`;
  }

  /* ---- goals on the loop: pause one, or reply to steer it ---- */
  function RunningRow(p) {
    var m = p.m, w = p.w, es = R().useState(false), talk = es[0], setTalk = es[1], Btn = ui('Button'), er = R().useState(null), err = er[0], setErr = er[1];
    var work = (m.plan || []).filter(function (s) { return s.status === 'working'; })[0], paused = m.status === 'paused';
    function setStatus(st) { var r = MC.missions.setStatusAndTell(m.id, st); if (!r || r.ok === false) setErr((r && r.error) || 'That did not go through.'); else setErr(null); }
    var line = paused ? 'Paused. Nothing new starts until you resume it.' : (work ? agentLabel(work.agentId) + ' is ' + String(work.title || '').replace(/^./, function (c) { return c.toLowerCase(); }) + '.' : (m.status === 'waiting' ? 'Waiting for your decision.' : 'Watching it every day.'));
    return h`<li className=${cx('qi', 'qi-run', paused && 'is-paused')} data-goal=${m.id}>
      <p className="qi-meta"><span className="qi-tag is-run">${paused ? 'Paused' : (work ? 'Running' : 'On the loop')}</span>${work ? h`<${Mark} id=${work.agentId} size=${13} />` : null}</p>
      <p className="qi-title">${cap(m.goalText, 110)}</p>
      <p className="qi-text" id=${'run-line-' + m.id}>${line}</p>
      <div className="qi-acts">
        ${Btn ? (paused ? h`<${Btn} kind="primary" size="sm" className="qi-resume" onClick=${function () { setStatus('running'); }}>Resume<//>` : h`<${Btn} kind="secondary" size="sm" className="qi-pause" onClick=${function () { setStatus('paused'); }}>Pause<//>`) : null}
        ${Btn ? h`<${Btn} kind="ghost" size="sm" className="qi-steer" aria-expanded=${talk ? 'true' : 'false'} onClick=${function () { setTalk(!talk); }}>${talk ? 'Hide' : 'Steer'}<//>` : null}
        ${err ? h`<span className="rv-msg is-crit" role="alert">${err}</span>` : null}
      </div>
      ${talk ? h`<${ThreadInline} id=${'run-' + m.id} info=${MC.moments.goalInfo(m)} placeholder="Steer it: “skip SMS”, “keep the discount under 10%”" />` : null}
    </li>`;
  }

  // "Approve all N low-risk": the sheet lists exactly what will change before anything does.
  function BatchSheet(p) {
    var w = p.w, Btn = ui('Button'), rows = p.ids.map(function (id) {
      var x = w.proposals.byId[id]; if (!x) return null;
      var im = ui('impactText') && x.impact && typeof x.impact.delta === 'number' ? ui('impactText')(x.impact).replace(/ over [\d.]+ days?$/, '') : '';
      return { id: id, title: x.title, agent: agentLabel(x.agentId), what: firstSentence(x.rationale || ''), impact: im };
    }).filter(Boolean);
    return h`<section className="qi-sheet" id="inbox-batch-confirm" role="region" aria-labelledby="qi-sheet-h">
      <h2 id="qi-sheet-h" className="qi-sheet-h">${'What approving ' + plural(rows.length, 'low-risk ' + p.noun, 'low-risk ' + p.noun + 's') + ' changes'}</h2>
      <ol className="qi-sheet-l">${rows.map(function (r) { return h`<li key=${r.id}><b>${r.title}</b><span className="qi-sheet-w">${r.agent}${r.what ? ' ' + DOT + ' ' + r.what : ''}${r.impact ? ' ' + DOT + ' ' + r.impact : ''}</span></li>`; })}</ol>
      ${p.held && p.held.length ? h`<p className="qi-hint" id="inbox-batch-held">${'Held back, not approved: ' + p.held.slice(0, 3).map(function (x) { return cap(x.title, 48) + ' (' + String(x.why).replace(/[.]+$/, '') + ')'; }).join('; ') + (p.held.length > 3 ? ' and ' + (p.held.length - 3) + ' more' : '') + '.'}</p>` : null}
      <p className="qi-hint">Each one can be undone, together or from History.</p>
      <div className="qi-acts"><${Btn} kind="primary" size="sm" id="inbox-batch-go" onClick=${p.onApprove}>${'Approve ' + rows.length}<//><${Btn} kind="ghost" size="sm" onClick=${p.onCancel}>Cancel<//></div>
    </section>`;
  }

  function AgentInbox() {
    var who = persona(), Btn = ui('Button'), IC = ui('InlineConfirm');
    useWorld(); useThreads();
    var w = worldNow(), cs = R().useState(false), confirm = cs[0], setConfirm = cs[1], ms = R().useState(null), msg = ms[0], setMsg = ms[1], fs = R().useState('all'), filter = fs[0], setFilter = fs[1], rs = R().useState(false), allRev = rs[0], setAllRev = rs[1];
    var askAll = MC.hooks && MC.hooks.useUi ? MC.hooks.useUi(function (s) { return !!s.inboxApproveAll; }) : false;   /* QA round: "approve all low-risk" typed to any agent opens this sheet */
    R().useEffect(function () { if (askAll) { setConfirm(true); setMsg(null); try { MC.uiStore.set({ inboxApproveAll: false }); } catch (e) { /* noop */ } } }, [askAll]);
    if (!w || !MC.collab) return null;
    var items = inboxItems(w, who), batch = MC.decisions.lowRisk(w, who), shown = items.filter(function (i) { return filter === 'all' || i.type === filter; });
    var dg = digestOf(w, items);
    /* reviews older than 14 days wait under "Old"; the first five of the rest are listed and the others sit behind "Show N more" */
    var old = shown.filter(function (i) { return isOld(w, i); });
    shown = shown.filter(function (i) { return !isOld(w, i); });
    var REVIEW_MAX = 5, nRev = 0, hiddenRev = 0;   /* a goal's own items are always listed; the cap is for reviews that belong to no goal */
    if (!allRev) shown = shown.filter(function (i) { if (i.type !== 'review' || goalOf(w, i)) return true; nRev++; if (nRev > REVIEW_MAX) { hiddenRev++; return false; } return true; });
    var n = { all: items.length, question: 0, review: 0, notify: 0 }; items.forEach(function (i) { n[i.type]++; });
    var live = []; try { live = MC.missions.list(w).filter(function (m) { return m.status !== 'stopped' && m.status !== 'done'; }); } catch (e) { live = []; }
    // by goal: a goal's items keep their order; goals are ordered by their most important item; the rest are "Everything else"
    var byGoal = {}, gOrder = [], other = [], shownKeys = shown.slice(0, 40);
    shownKeys.forEach(function (i) {
      var g = goalOf(w, i);
      if (!g) { other.push(i); return; }
      if (!byGoal[g.id]) { byGoal[g.id] = { m: g, items: [] }; gOrder.push(g.id); }
      byGoal[g.id].items.push(i);
    });
    function approveBatch() {
      // approves exactly what the sheet listed and says what really happened; one Undo reverses what was approved
      var r = MC.decisions.approveLowRisk(batch.ids.slice(), { noun: batch.drafts ? 'draft' : 'suggestion' });
      setConfirm(false);
      setMsg({ tone: r.ok ? 'good' : 'crit', text: r.text || 'Those did not go through.' });
    }
    var noun = batch.drafts ? 'draft' : 'suggestion';
    function list(arr, label) { return h`<ol className="qi-list" aria-label=${label}>${arr.map(function (it) { return h`<${InboxItem} key=${it.key} it=${it} w=${w} />`; })}</ol>`; }
    return h`<div className="qinbox" id="agent-inbox">
      ${items.length ? h`<section className="qi-digest" id="inbox-digest" aria-label="While you were away"><span className="qi-digest-by"><${Mark} id="lead" size=${14} /><b>Lead</b></span><p className="qi-digest-t">${dg.text}</p></section>`
        : h`<p className="qi-lede" id="agent-inbox-lede">Nothing is waiting. The team will bring you questions, reviews and notifications here.</p>`}
      ${items.length ? h`<div className="qi-filter" role="group" aria-label="Show">${['all', 'question', 'review', 'notify'].map(function (f) {
        return h`<button key=${f} type="button" className=${cx('qi-chip', filter === f && 'is-on')} aria-pressed=${filter === f ? 'true' : 'false'} onClick=${function () { setFilter(f); }}>${f === 'all' ? 'All' : (f === 'notify' ? 'Notifications' : TYPE_NAME[f] + 's')} <span className="num">${n[f]}</span></button>`; })}</div>` : null}
      ${batch.ids.length > 1 && Btn ? h`<div className="qi-batch" id="inbox-batch">
        ${confirm ? h`<${BatchSheet} w=${w} ids=${batch.ids} held=${batch.held} noun=${noun} onApprove=${approveBatch} onCancel=${function () { setConfirm(false); }} />`
          : h`<${Btn} kind="secondary" size="sm" id="inbox-approve-batch" onClick=${function () { setConfirm(true); setMsg(null); }}>${'Approve all ' + batch.ids.length + ' low-risk ' + noun + 's'}<//>`}</div>` : null}
      ${msg ? h`<p className=${'app-msg app-msg--' + msg.tone} role="status">${msg.text}</p>` : null}
      ${gOrder.map(function (id) {
        var g = byGoal[id];
        return h`<section key=${id} className="qi-goal" data-goal-group=${id} aria-labelledby=${'qi-g-' + id}><h2 id=${'qi-g-' + id} className="qi-goal-h">${'For ' + cap(g.m.goalText || g.m.title, 80)}${MC.owner ? h` <span className="own-by">${'led by ' + MC.owner.of(w, g.m).name}</span>` : null} <span className="qi-goal-n num">${'(' + g.items.length + ')'}</span></h2>${list(g.items, 'Inbox, ' + cap(g.m.goalText || g.m.title, 40))}</section>`;
      })}
      ${other.length ? h`<section className="qi-goal" data-goal-group="other" aria-labelledby="qi-g-other">${gOrder.length ? h`<h2 id="qi-g-other" className="qi-goal-h">Everything else <span className="qi-goal-n num">${'(' + other.length + ')'}</span></h2>` : null}${list(other, 'Inbox')}</section>` : null}
      ${!shown.length && items.length && !old.length ? h`<p className="rv-hint">Nothing of that type right now.</p>` : null}
      ${hiddenRev ? h`<div className="qi-more"><${Btn} kind="secondary" size="sm" id="inbox-show-more" onClick=${function () { setAllRev(true); }}>${'Show ' + hiddenRev + ' more ' + (hiddenRev === 1 ? 'review' : 'reviews')}<//></div>` : null}
      ${shown.length > 40 ? h`<p className="rv-hint">${plural(shown.length - 40, 'older item')} are in the Decisions tab.</p>` : null}
      ${old.length ? h`<${ui('Details')} id="inbox-old" summary=${'Old (' + old.length + ')'}><p className="rv-hint">Reviews waiting more than 14 days. Open one to decide, or leave it.</p>${list(old.slice(0, 20), 'Old reviews')}<//>` : null}
      ${live.length ? h`<section className="qi-loop" aria-labelledby="qi-loop-h"><h2 id="qi-loop-h" className="app-asks-sub">On the loop</h2>
        <p className="rv-hint">Goals the agents are working on. Pause one, or reply to steer it; you see the change on its route before it applies.</p>
        <ol className="qi-list">${live.map(function (m) { return h`<${RunningRow} key=${m.id} m=${m} w=${w} />`; })}</ol></section>` : null}
    </div>`;
  }
  MC.views.AgentInbox = AgentInbox;

  /* ======================= lane Q: answers as components (CP.register) ======================= */
  function runAct(act) {
    var r = act.type === 'mission/answer' && MC.missions ? MC.missions.answer(act.payload.id, act.payload.askId, act.payload.answer) : MC.store.dispatch(act);
    return r && r.ok !== false ? { ok: true } : { ok: false, error: (r && r.error) || 'That did not go through.' };
  }
  function resolveTurn(p, key, outcome) { if (p.thread && p.turn) T_().resolve(p.thread.id, p.turn.id, key, outcome); }
  function registerParts() {
    var CP = CP_(); if (!CP || !CP.register) return;
    CP.register('decision', function (p) { return h`<${DecisionCard} part=${p.part} turn=${p.turn} thread=${p.thread} />`; });
    CP.register('done', function DonePart(p) {
      var part = p.part, items = part.items, st = R().useState({}), local = st[0], setLocal = st[1], er = R().useState(null), err = er[0], setErr = er[1], Btn = ui('Button');
      return h`<div className="cp-did" data-part="done"><p className="cp-q">${part.title || 'Done by the team'}</p>
        <ul className="cp-did-l">${items.map(function (it, i) {
          var key = 'u' + p.index + '.' + i, state = (p.turn && p.turn.resolved && p.turn.resolved[key]) || local[key];
          function undo() { var r = runAct(it.undo); if (!r.ok) { setErr(r.error); return; } setErr(null); setLocal(assign({}, local, (function () { var o = {}; o[key] = 'undone'; return o; })())); resolveTurn(p, key, 'undone'); toast('Undone: ' + cap(it.text, 80), 'good', []); }
          return h`<li key=${i} className="cp-did-r" data-undo=${it.undo ? '1' : '0'}><span className="cp-did-t">${it.agentId ? h`<${Mark} id=${it.agentId} size=${13} /> ` : null}${it.text}</span>
            ${state ? h`<span className="cp-state">Undone</span>` : (it.undo && Btn ? h`<${Btn} size="sm" kind="secondary" className="cp-undo" onClick=${undo} aria-label=${'Undo: ' + cap(it.text, 60)}>Undo<//>` : it.note ? h`<span className="cp-state">${it.note}</span>` : null)}</li>`;
        })}</ul>${part.quiet ? h`<p className="cp-state" id="done-quiet">${part.quiet}</p>` : null}${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}</div>`;
    });
    CP.register('replan', function ReplanPart(p) {
      var part = p.part, w = worldNow(), m = w.missions && w.missions.byId[part.goalId], Btn = ui('Button'), RD = MC.ui.RouteDiff, er = R().useState(null), err = er[0], setErr = er[1];
      var st = p.turn && p.turn.resolved && p.turn.resolved.replan;
      function accept() {
        var r = MC.missions.steer(part.goalId, part.text);
        if (!r || !r.ok) { setErr((r && r.error) || 'That did not go through.'); return; }
        setErr(null); resolveTurn(p, 'replan', 'applied'); toast('Done. The route changed as shown.', 'good', []);
      }
      return h`<div className="rp" data-part="replan" data-goal=${part.goalId}>
        <p className="cp-q">On the route</p>
        ${m && RD ? h`<${RD} world=${w} m=${m} added=${part.added} dropped=${part.dropped} moved=${part.moved} status=${part.status} />` : null}
        ${part.constraints.length ? h`<p className="cp-why-t">New limit: ${part.constraints.join('; ')}.</p>` : null}
        ${st ? h`<p className="cp-state" role="status">${st === 'applied' ? 'Applied.' : 'Not applied.'}</p>`
          : h`<div className="cp-acts">${Btn ? h`<${Btn} kind="primary" size="sm" className="rp-accept" onClick=${accept}>Accept this plan<//><${Btn} kind="ghost" size="sm" className="rp-no" onClick=${function () { resolveTurn(p, 'replan', 'dismissed'); }}>Not now<//>` : null}</div>`}
        ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}</div>`;
    });
    CP.register('premortem', function PremortemPart(p) {
      var part = p.part, Btn = ui('Button'), er = R().useState(null), err = er[0], setErr = er[1], ls = R().useState({}), local = ls[0], setLocal = ls[1];
      return h`<div className="pm" data-part="premortem"><p className="cp-q">What would make this miss</p>
        <ol className="pm-l">${part.risks.map(function (rk, i) {
          var key = 'm:' + rk.id, state = (p.turn && p.turn.resolved && p.turn.resolved[key]) || local[key];
          function add() {
            var r = MC.missions.planEdit(part.goalId, { op: 'add', kind: rk.mitigation.kind, title: rk.mitigation.title });
            if (!r || !r.ok) { setErr((r && r.error) || 'That did not go through.'); return; }
            setErr(null); var o = {}; o[key] = 'applied'; setLocal(assign({}, local, o)); resolveTurn(p, key, 'applied'); toast('Added a step: ' + rk.mitigation.title + '.', 'good', []);
          }
          return h`<li key=${rk.id} className="pm-r" data-risk=${rk.id}><p className="pm-t">${rk.text}</p><p className="pm-w">${rk.why}</p>
            ${rk.mitigation ? (state ? h`<p className="cp-state">Added as a step: ${rk.mitigation.title}.</p>` : (Btn ? h`<${Btn} kind="secondary" size="sm" className="pm-add" onClick=${add}>${'Add a step: ' + rk.mitigation.title}<//>` : null)) : null}</li>`; })}</ol>
        ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}</div>`;
    });
    CP.register('preflight', function PreflightPart(p) {
      var part = p.part, Btn = ui('Button'), Det = ui('Details'), ls = R().useState({}), local = ls[0], setLocal = ls[1], er = R().useState(null), err = er[0], setErr = er[1], WORD = { pass: 'Checked', fixed: 'Fixed', ask: 'Needs you' };
      return h`<div className="pf" data-part="preflight"><p className="cp-q">${part.summary}</p>
        ${(function () { var passed = part.rows.filter(function (r) { return r.status === 'pass'; }); return passed.length && Det ? h`<${Det} summary=${passed.length + ' other ' + (passed.length === 1 ? 'check' : 'checks') + ' passed'}><ul className="pf-l">${passed.map(function (r, i) { return h`<li key=${i} className="pf-r is-pass" data-status="pass"><span className="pf-s is-pass">Checked</span><span className="pf-t"><b>${r.label}</b> ${r.detail}</span></li>`; })}</ul><//>` : null; })()}
        <ul className="pf-l">${part.rows.map(function (r, i) { if (r.status === 'pass' && Det) return null;
          var key = 'pf' + i, undone = (p.turn && p.turn.resolved && p.turn.resolved[key]) || local[key];
          function undo() { var x = runAct(r.undo); if (!x.ok) { setErr(x.error); return; } setErr(null); var o = {}; o[key] = 'undone'; setLocal(assign({}, local, o)); resolveTurn(p, key, 'undone'); }
          return h`<li key=${i} className=${cx('pf-r', 'is-' + r.status)} data-check=${r.id} data-status=${r.status}><span className=${cx('pf-s', 'is-' + r.status)}>${undone ? 'Undone' : WORD[r.status]}</span><span className="pf-t"><b>${r.label}</b> ${r.detail}</span>
            ${r.status === 'fixed' && r.undo && !undone && Btn ? h`<${Btn} size="sm" kind="secondary" className="pf-undo" onClick=${undo} aria-label=${'Undo: ' + r.label}>Undo<//>` : null}</li>`; })}</ul>
        ${err ? h`<p className="rv-msg is-crit" role="alert">${err}</p>` : null}</div>`;
    });
    CP.register('plan', function PlanPart(p) {
      return h`<dl className="pp" data-part="plan">${p.part.lines.map(function (l, i) { return h`<div key=${i}><dt>${l.label}</dt><dd>${l.value}</dd></div>`; })}</dl>`;
    });
    // quiet footer in the pane: how many nudges are left (hidden until one has been used)
    CP.footer = function BudgetFooter() {
      var b = MC.moments ? MC.moments.budget() : null;
      if (!b || !b.max || b.used === 0) return null;
      return h`<p className="cp-budget" id="cp-budget" role="status">${b.left} of ${b.max} nudges left today</p>`;
    };
  }
  registerParts();

  /* ======================= desk ======================= */
  // Lane Q: the first tab is the agent inbox (questions, reviews and notifications in one triage list). The per-person notification settings and
  // digest stay in Settings -> Notifications (the old Inbox page). #inbox and ?ap=inbox open this tab.
  var TABS = ['inbox', 'decisions', 'rules'];
  function tabFromAddress() {
    try {
      var t = new URL(window.location.href).searchParams.get('ap');
      return TABS.indexOf(t) >= 0 ? t : 'inbox';
    } catch (e) { return 'inbox'; }
  }
  function tabToAddress(t) {
    try { var u = new URL(window.location.href); if (t === 'inbox') u.searchParams.delete('ap'); else u.searchParams.set('ap', t); window.history.replaceState(window.history.state, '', u.toString()); } catch (e) { /* no history */ }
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
    var nInbox = 0; try { nInbox = inboxItems(w, who).length; } catch (e0) { nInbox = 0; }
    var tabs = [{ id: 'inbox', label: 'Inbox', count: nInbox || undefined, countTone: nInbox ? 'agent' : null }, { id: 'decisions', label: 'Decisions', count: nDec || undefined, countTone: nDec ? 'agent' : null }   /* P8-A: the tab counts decisions, like the rail; suggestions are labelled in the page */, { id: 'rules', label: 'Rules and cover' }];
    var Det = ui('Details');
    var barEl = VS && all.length > 1 ? h`<div className="desk-bar"><${VS.Bar} list="approvals" spec=${spec} rows=${all} shown=${shown} state=${vs} label="decisions" onState=${setVs} />
            <span className="desk-sort"><label htmlFor="desk-sort" className="rv-hint">Sort</label>
              <${Sel} id="desk-sort" size="sm" value=${sort} options=${[{ value: '', label: 'Oldest first' }, { value: 'tick:desc', label: 'Newest first' }, { value: 'affects:desc', label: 'Most people affected' }, { value: 'spend:desc', label: 'Biggest spend change' }, { value: 'name:asc', label: 'Name' }]} onChange=${setSort} /></span></div>` : null;
    // P8-A: on a phone the filters sit behind one line so the first decision is on screen without scrolling past them
    var barOut = barEl && Det ? h`<${Det} id="desk-filter-d" summary="Filter and sort" open=${filtered ? true : undefined}>${barEl}<//>` : barEl;
    return h`<div className="desk">
      ${Tabs ? h`<${Tabs} id="desk-tabs" label="Inbox" tabs=${tabs} value=${tab} onChange=${go} panelId="desk-panel" />` : null}
      <div id="desk-panel" role="tabpanel" aria-labelledby=${'desk-tabs-' + tab}>
        ${tab === 'inbox' ? h`<${AgentInbox} />` : null}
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
