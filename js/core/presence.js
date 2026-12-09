/* Marketing Cloud - MC.presence (Lane U): what the agents are doing this moment, and what they handed each other.
   Both are read from real engine state; nothing here is staged (rule 9).
   now(world) -> [{ id, agentId, roleId, text, link: {route, focus}|{pane}|{studio}, kind }]   (pure of the world, plus the UI-only live store of MC.threads)
     sources: goal steps being worked or claimable now, an agent writing in a thread (Claude call or a delegated task), campaigns that are sending,
     and the steward watching those sends.
   handoffs(world) -> [{ ref, goalId, info, from, to, text, steps, link, tick }]   derived from goal plans and experiments, newest last.
   sync() dispatches one logged thread/handoff per hand-off not yet in its thread (idempotent by ref; replay is exact because the turn comes from the log). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var P = MC.presence = MC.presence || {};
  function T() { return MC.threads; }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function cap(s, n) { s = str(s); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; }
  function lcf(s) { s = str(s); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function report(e) { if (window.console && console.error) console.error(e); }
  function roleOfAgent(agentId) {
    var R = (MC.ask && MC.ask.ROLES) || [];
    for (var i = 0; i < R.length; i++) if (R[i].agent === agentId) return R[i].id;
    return null;
  }
  P.roleOfAgent = roleOfAgent;
  function who(roleId, agentId) { return roleId && T() ? T().shortRole(roleId) : (MC.lead && MC.lead.agentName ? MC.lead.agentName(agentId) : agentId); }
  var VERB = { goal: 'is planning', audience: 'is finding the audience for', campaign: 'is drafting the campaign for', copy: 'is writing the messages for', guard: 'is checking who has heard too much for',
    sendtime: 'is choosing send times for', pacer: 'is splitting the budget for', handoff: 'is handing the draft over for', monitor: 'is setting up daily tracking for', extend: 'is extending the run for',
    widen: 'is widening the audience for', offer: 'is changing the offer for', rewrite: 'is rewriting the messages for' };
  var CHW = { email: 'email', sms: 'SMS', push: 'push', social: 'social ads', web: 'web ads', inapp: 'in-app' };
  function listWords(a) { return a.length < 2 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function depsDone(m, st) { return (st.needs || []).every(function (n) { var d = m.plan.filter(function (x) { return x.id === n; })[0]; return !d || d.status === 'done' || d.status === 'skipped'; }); }

  P.now = function (w) {
    var out = [];
    if (!w || !w.missions || !T()) return out;
    // 1. goal steps being worked on, or claimable on the next pulse
    (w.missions.order || []).forEach(function (id) {
      var m = w.missions.byId[id];
      if (!m || (m.status !== 'running' && m.status !== 'planning')) return;
      var blocked = false; try { blocked = MC.missions.blockedBy(w, m).length > 0; } catch (e) { blocked = false; }
      (m.plan || []).forEach(function (st) {
        var going = st.status === 'working' || (st.status === 'queued' && !st.held && !blocked && depsDone(m, st));
        if (!going) return;
        var role = roleOfAgent(st.agentId);
        out.push({ id: 'step:' + m.id + ':' + st.id, kind: 'step', agentId: st.agentId, roleId: role, text: who(role, st.agentId) + ' ' + (VERB[st.kind] || 'is working on') + ' ' + cap(m.title || m.goalText, 52), link: { route: 'missions', focus: m.id } });
      });
    });
    // 2. an agent writing in a thread right now (a Claude call, or a delegated task in a builder)
    var live = T().live();
    Object.keys(live).forEach(function (tid) {
      var th = T().get(w, tid), lv = live[tid];
      if (!th) return;
      var role = lv.roleId || th.roleId, nm = T().shortRole(role);
      out.push({ id: 'live:' + tid, kind: 'live', agentId: T().agentOf(role), roleId: role, text: nm + ' is ' + (lv.task ? lv.task.now || 'writing' : (lv.text === 'brief' ? 'writing your brief' : 'working on')) + (lv.text === 'brief' ? '' : ' ' + cap(th.label, 48)), link: { pane: th.route === 'home' ? 'home' : null, thread: tid } });
    });
    // 3. campaigns that are sending today, and the steward watching them
    var tick = w.meta ? w.meta.tick : 0, flagged = 0;
    try { flagged = MC.golive && MC.golive.flagged ? MC.golive.flagged(w).length : 0; } catch (e) { flagged = 0; }
    var liveC = Object.keys((w.campaigns && w.campaigns.byId) || {}).map(function (k) { return w.campaigns.byId[k]; }).filter(function (c) { return c && c.status === 'live' && c.startTick <= tick && (c.endTick === undefined || c.endTick === null || c.endTick >= tick); }).sort(function (a, b) { return a.id < b.id ? -1 : 1; }).slice(0, 2);
    liveC.forEach(function (c) {
      var chs = (c.channels || []).map(function (k) { return CHW[k] || k; });
      out.push({ id: 'send:' + c.id, kind: 'send', agentId: 'planner', roleId: 'planner', text: 'Campaigns is sending “' + cap(c.name, 34) + '” by ' + listWords(chs), link: { route: 'campaigns', focus: c.id } });
      out.push({ id: 'watch:' + c.id, kind: 'watch', agentId: 'steward', roleId: 'steward', text: 'Data is watching “' + cap(c.name, 30) + '”' + (flagged ? ': a send needs you' : ': within limits'), link: { route: 'campaigns', focus: c.id } });
    });
    return out;
  };

  /* ======================= hand-offs ======================= */
  function segWords(w, id) { var s = w.segments && w.segments.byId && w.segments.byId[id]; return s ? { name: s.name, n: typeof s.count === 'number' ? s.count : 0 } : null; }
  function whatOf(w, d) {
    var a = d.artifact || {};
    if (a.kind === 'segment') { var s = segWords(w, a.id), c = /(\d[\d,]*)\s+(members|lapsed|people|customers)/i.exec(d.note || ''); var cnt = s && s.n ? s.n : (c ? +c[1].replace(/,/g, '') : 0); return { text: s ? '“' + s.name + (cnt ? ', ' + cnt.toLocaleString('en-US') + ' people' : '') + '”' : 'the audience', link: { route: 'audiences', focus: a.id } }; }
    if (a.kind === 'campaign') { var cc = w.campaigns && w.campaigns.byId[a.id]; return { text: cc ? '“' + cc.name + '”' : 'the campaign', link: { route: 'campaigns', focus: a.id } }; }
    return /^\d/.test(str(d.note)) ? { text: lcf(str(d.note).replace(/\.$/, '')), link: null } : null;   /* only things with a count or a name are worth a hand-off line */
  }
  P.handoffs = function (w) {
    var out = [];
    if (!w || !w.missions || !T() || !T().get) return out;
    (w.missions.order || []).forEach(function (id) {
      var m = w.missions.byId[id]; if (!m) return;
      var info = MC.moments.goalInfo(m), seenH = {};
      (m.plan || []).forEach(function (st) {
        if (st.status === 'queued' || !st.startedTick) return;
        (st.needs || []).forEach(function (n) {
          var d = m.plan.filter(function (x) { return x.id === n; })[0];
          if (!d || d.status !== 'done' || d.agentId === st.agentId) return;
          var from = roleOfAgent(d.agentId), to = roleOfAgent(st.agentId);
          if (!from || !to) return;
          var wh = whatOf(w, d), dk = m.id + '|' + d.id + '|' + to;
          if (!wh || seenH[dk]) return;
          seenH[dk] = 1;
          out.push({ ref: 'h:' + m.id + ':' + d.id + '>' + st.id, goalId: m.id, info: info, from: from, to: to, tick: st.startedTick,
            text: T().shortRole(from) + ' handed me ' + wh.text + '.', steps: ['Took ' + wh.text + ' from ' + T().shortRole(from), 'Started: ' + lcf(st.title)], link: wh.link || { route: 'missions', focus: m.id }, linkLabel: wh.link ? 'Open ' + (wh.link.route === 'audiences' ? 'the audience' : 'the campaign') : 'Open the goal' });
        });
      });
      // the analyst's finding that made the lead re-plan
      (m.log || []).forEach(function (b) {
        if (b.kind !== 'replan') return;
        out.push({ ref: 'h:' + m.id + ':replan@' + b.tick, goalId: m.id, info: info, from: 'analyst', to: 'lead', tick: b.tick, text: 'Analyst handed me a finding, and I re-planned: ' + cap(str(b.text), 150), steps: ['Took the Analyst’s check of the goal', 'Reviewed the plan against it'], link: { route: 'missions', focus: m.id }, linkLabel: 'Open the goal' });
      });
    });
    // copy's versions become the experiments lead's test
    var ex = w.experiments || { order: [], byId: {} };
    (ex.order || []).forEach(function (id) {
      var x = ex.byId[id]; if (!x || !x.target || !x.target.campaignId || str(x.createdBy) !== 'agent:optimizer') return;
      var c = w.campaigns.byId[x.target.campaignId]; if (!c) return;
      var info = { route: 'campaigns', object: { kind: 'campaign', id: c.id }, part: '', label: '“' + cap(c.name, 50) + '”', roleId: 'experiments', builder: null };
      out.push({ ref: 'h:x:' + x.id, goalId: null, info: info, from: 'copy', to: 'experiments', tick: x.createdTick || 0, text: 'Copy handed me ' + (x.variants || []).length + ' ' + (CHW[x.target.channel] || 'message') + ' versions for “' + cap(c.name, 40) + '”.',
        steps: ['Took the versions Copy wrote', 'Set up the test: ' + lcf(cap(x.question, 90))], link: { route: 'campaigns', focus: c.id }, linkLabel: 'Open the campaign' });
    });
    return out.sort(function (a, b) { return (a.tick - b.tick) || (a.ref < b.ref ? -1 : 1); });
  };
  var WINDOW = 168, MAXPASS = 6, syncing = false;
  P.sync = function () {
    if (syncing || !MC.store || !T()) return 0;
    var w = MC.store.getState(); if (!w || !w.meta) return 0;
    syncing = true; var n = 0;
    try {
      var have = {};
      T().list(w).forEach(function (th) { th.turns.forEach(function (t) { if (t.handoff && t.handoff.ref) have[t.handoff.ref] = 1; }); });
      var todo = P.handoffs(w).filter(function (h) { return !have[h.ref] && h.tick >= w.meta.tick - WINDOW; }).slice(-MAXPASS);
      todo.forEach(function (h) {
        var i = h.info;
        var r = MC.store.dispatch({ type: 'thread/handoff', payload: { key: T().key(i), route: i.route, object: i.object, part: i.part || '', label: i.label, roleId: i.roleId, ref: h.ref, from: h.from, to: h.to, text: h.text, steps: h.steps, link: h.link, linkLabel: h.linkLabel } });
        if (r && r.ok) n++;
      });
    } catch (e) { report(e); }
    syncing = false;
    return n;
  };
})();
