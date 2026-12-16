/* Marketing Cloud - MC.decisions: where agents disagree, what the daily brief says, and the plain-rules answers behind the active work surfaces
   (lane Q of the active-agents round: docs/NEXT-AGENTIC.md G5, G6, G8). Pure functions of the world, no clock and no randomness, so the same
   world always gives the same answer. Nothing here changes state except the one logged action it defines, decision/resolve.

   DECISION CARDS (G8). D.find(w) looks at the agents' pending proposals and returns one card for each real conflict:
     overmessage      two campaign drafts for the same people, on the same channels in the same days, that together go over the frequency cap
     budget-extend    a budget shift and an extension on the same campaign (the extension changes the days the shift is spread over)
     pause-send       a pause on a campaign channel and a change that sends more on it
   A card = { key, kind, title, tick, ids:[a,b], risk, positions:[{proposalId, agentId, roleId, name, stance, text}], evidence:[{label,value}],
              recommendation:{ pick, text }, options:[{ id, label, primary?, approve:[ids], dismiss:[ids] }] }.
   decision/resolve (logged, one action) approves and holds the proposals the chosen option names, so both proposals are resolved at once.
   Each approved change keeps its own Undo (proposal/undo).

   THE BRIEF (G6). D.brief(w) builds the Home brief: what changed, what the team did (D.done: the most recent agent actions, each with Undo while the
   window is open), and the two decisions worth your time (a decision card first, then goal questions, then low-risk suggestions). D.recap(w) is the
   end-of-day recap. D.shownKeys(turn) lists the decisions a brief turn already shows, so Home does not list them twice.

   GOALS. D.replan(w, m, text) is the diff a steer would make (steps added, dropped, moved), from the Lead's own steer rules. D.premortem(w, m) lists what
   would make the goal miss, from the goal's real numbers, each with a step that guards against it.

   LAUNCH. D.preflight(w, c) reads the launch checklist and says what an agent may fix itself and what needs you. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var D = MC.decisions = MC.decisions || {};
  var assign = Object.assign;
  var T = function () { return MC.threads; };
  var C = function () { return MC.catalog; };

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function cap(s, n) { s = str(s); return s.length > n ? MC.util.balanceQuotes(s.slice(0, n - 1) + '…') : s; }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function money(n) { try { return MC.fmt.money(n); } catch (e) { return '$' + Math.round(n); } }
  function num(n) { try { return MC.fmt.num(Math.round(n)); } catch (e) { return String(Math.round(n)); } }
  function agentName(id) { try { return MC.lead.agentName(id); } catch (e) { return id; } }
  function roleOf(agentId) {
    var rs = (MC.ask && MC.ask.ROLES) || [];
    for (var i = 0; i < rs.length; i++) if (rs[i].agent === agentId || rs[i].id === agentId) return rs[i].id;
    return agentId === 'guard' ? 'steward' : 'lead';
  }
  function firstSentence(s) { s = str(s).replace(/\s+/g, ' ').trim().replace(/^(.+?) \(([^)]+)\) is /, function (m, name, par) { var n = name.toLowerCase(); return par.toLowerCase().split(/\s+/).every(function (w) { return n.indexOf(w.replace(/^a$/, '')) >= 0; }) ? name + ' is ' : m; }); return MC.util.firstSentence(s, 220); }
  function lc1(s) { s = str(s); return /^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function chLabel(ch) { try { return MC.CH.LABEL[ch] || ch; } catch (e) { return ch; } }
  function owned() { try { return MC.CH.OWNED; } catch (e) { return ['email', 'sms', 'push']; } }

  /* ======================= decision cards ======================= */
  function pending(w) {
    var P = w && w.proposals;
    if (!P || !Array.isArray(P.open)) return [];
    return P.open.map(function (id) { return P.byId[id]; }).filter(function (x) { return x && x.status === 'pending' && !x.supersededBy; });
  }
  function draftOf(p) { var a = p.actions && p.actions[0]; return a && a.type === 'campaign/create' && a.payload && a.payload.campaign ? a.payload.campaign : null; }
  function sendsIn(c, ch) { var n = 0; ((c.journey && c.journey.steps) || []).forEach(function (s) { if (s.type === 'send' && s.channel === ch) n++; }); return n || ((c.channels || []).indexOf(ch) >= 0 ? 1 : 0); }
  function plainName(p) { var d = draftOf(p); return d && d.name ? str(d.name) : str(p.title).replace(/^Draft:\s*/, '').replace(/\s*\(always-on\)\s*$/, ''); }
  // "Standard shipping cutoff campaign for email subscribers" -> "shipping cutoff"
  function shortName(p) {
    var n = plainName(p).replace(/\s+for\s+.*$/i, '').replace(/\b(campaign|standard)\b/ig, '').replace(/\s+/g, ' ').trim();
    return (n || plainName(p)).replace(/^./, function (c) { return c.toLowerCase(); });
  }
  function startVerb(p) { var d = draftOf(p); return d && d.endTick - d.startTick > 24 * 60 ? 'Start' : 'Send'; }
  function impactText(p) { var im = p.impact; return im && fin(im.lo) && fin(im.hi) && (im.lo || im.hi) ? '+' + money(im.lo) + ' to ' + money(im.hi) : ''; }
  function mid(p) { var im = p.impact; return im && fin(im.delta) ? im.delta : 0; }

  function position(p, stance) {
    return { proposalId: p.id, agentId: p.agentId, roleId: roleOf(p.agentId), name: agentName(p.agentId), stance: stance, text: firstSentence(p.rationale || p.title) };
  }
  function cardOf(kind, key, a, b, o) {
    var out = { key: 'dc:' + key, kind: kind, title: o.title, tick: Math.max(a.tick || 0, b.tick || 0), ids: [a.id, b.id], risk: a.risk === 'high' || b.risk === 'high' ? 'high' : (a.risk === 'medium' || b.risk === 'medium' ? 'medium' : 'low'),
      positions: [position(a, o.stanceA), position(b, o.stanceB)], evidence: o.evidence.slice(0, 6), recommendation: { pick: o.pick, text: o.reco }, options: [] };
    var na = o.fullA || o.shortA, nb = o.fullB || o.shortB, opts = [
      { id: 'a', label: o.labelA, detail: 'Approves ' + na + ' and holds ' + nb + ' for now. The held one comes back if its agent still wants it.', approve: [a.id], dismiss: [b.id] },
      { id: 'b', label: o.labelB, detail: 'Approves ' + nb + ' and holds ' + na + ' for now. The held one comes back if its agent still wants it.', approve: [b.id], dismiss: [a.id] }
    ];
    if (o.both !== false) opts.push({ id: 'both', label: 'Both', detail: 'Approves both. The frequency caps still apply, so the sends that would go over are held back.', approve: [a.id, b.id], dismiss: [] });
    opts.push({ id: 'none', label: 'Hold both', detail: 'Approves neither. Both agents may bring theirs back later.', approve: [], dismiss: [a.id, b.id] });
    // the recommended option first and primary
    opts.sort(function (x, y) { return (y.id === o.pick ? 1 : 0) - (x.id === o.pick ? 1 : 0); });
    opts.forEach(function (x) { if (x.id === o.pick) { x.primary = true; x.recommended = true; } });
    out.options = opts;
    return out;
  }

  // two campaign drafts for the same people on the same channels in the same days, over the frequency cap together
  function overmessage(w, ps) {
    var S = MC.segments, out = [], cap0 = (w.guardrails && w.guardrails.freqCap) || {};
    var drafts = ps.filter(function (p) { return p.kind === 'campaign-draft' && draftOf(p); });
    for (var i = 0; i < drafts.length; i++) for (var j = i + 1; j < drafts.length; j++) {
      var a = drafts[i], b = drafts[j], ca = draftOf(a), cb = draftOf(b);
      if (a.agentId === b.agentId || !S || !S.audienceOf) continue;
      var shared = (ca.channels || []).filter(function (ch) { return owned().indexOf(ch) >= 0 && (cb.channels || []).indexOf(ch) >= 0; });
      if (!shared.length) continue;
      if (!(ca.endTick > cb.startTick + 23 && cb.endTick > ca.startTick + 23)) continue;
      var ba, bb;
      try { ba = S.audienceOf(w, { segmentId: ca.segmentId, include: ca.include, suppress: ca.suppress }); bb = S.audienceOf(w, { segmentId: cb.segmentId, include: cb.include, suppress: cb.suppress }); } catch (e) { continue; }
      var both = 0, k;
      for (k = 0; k < ba.length; k++) if (ba[k] && bb[k]) both++;
      if (!both) continue;
      var rows = [], over = [], anyUrgent = ca.tone === 'urgent' || cb.tone === 'urgent';
      shared.forEach(function (ch) {
        var sa = sendsIn(ca, ch), sb = sendsIn(cb, ch), cp = cap0[ch] || 99;
        // over the cap together, or exactly at it while one of them is urgent (an urgent push takes the whole allowance)
        if (sa + sb > cp || (sa + sb === cp && anyUrgent)) over.push(ch);
        rows.push({ label: chLabel(ch) + ' per person', value: sa + ' + ' + sb + ' = ' + (sa + sb) + ' messages in the first week, against a cap of ' + cp + ' a week' });
      });
      if (!over.length) continue;
      var urgentA = ca.tone === 'urgent', urgentB = cb.tone === 'urgent';
      var first = urgentB && !urgentA ? b : a, second = first === a ? b : a;   // the urgent one is "first"
      var pick = mid(first) >= mid(second) ? 'a' : 'b';
      var A = first, B = second, ia = mid(A), ib = mid(B);
      var recoP = pick === 'a' ? A : B, otherP = pick === 'a' ? B : A;
      var ev = [{ label: 'People in both', value: num(both) + (both === Math.min(count(ba), count(bb)) ? ' (all of the smaller audience)' : ' of ' + num(Math.min(count(ba), count(bb))) + ' in the smaller audience') }].concat(rows);
      if (ia || ib) ev.push({ label: 'Expected revenue', value: plainName(A) + ' ' + (impactText(A) || 'not estimated') + '; ' + plainName(B) + ' ' + (impactText(B) || 'not estimated') });
      out.push(cardOf('overmessage', [A.id, B.id].sort().join('+'), A, B, {
        title: plainName(A) + ' and ' + plainName(B) + ' would message the same ' + num(both) + ' people',
        stanceA: (A === first && (draftOf(A).tone === 'urgent') ? 'Send it, the timing is urgent' : 'Send it'), stanceB: 'Also needs these people',
        evidence: ev, pick: pick, shortA: shortName(A), shortB: shortName(B), fullA: plainName(A), fullB: plainName(B), labelA: startVerb(A) + ' ' + shortName(A) + ' first', labelB: startVerb(B) + ' ' + shortName(B) + ' first',
        reco: 'Approve ' + plainName(recoP) + ' and hold ' + plainName(otherP) + ' for now: ' + (mid(recoP) > mid(otherP) ? (impactText(recoP) ? 'it is expected to bring ' + impactText(recoP) + ' and it runs for days, not for good.' : 'it is the one with an estimate.') : 'it started first, and the cap would hold back the later sends anyway.') + ' The held one comes back if the agent still wants it.'
      }));
    }
    return out;
  }
  function count(bits) { var n = 0; for (var i = 0; i < bits.length; i++) if (bits[i]) n++; return n; }
  function campName(w, id) { var c = w.campaigns && w.campaigns.byId[id]; return c ? c.name : 'the campaign'; }
  function sameCampaign(p, q) { return p.target && q.target && p.target.kind === 'campaign' && q.target.kind === 'campaign' && p.target.id === q.target.id; }

  // a budget shift and an extension on one campaign
  function budgetExtend(w, ps) {
    var out = [], shifts = ps.filter(function (p) { return p.kind === 'budget-shift' || p.kind === 'plan-shift'; }), exts = ps.filter(function (p) { return p.kind === 'extend-campaign'; });
    shifts.forEach(function (s) {
      exts.forEach(function (x) {
        if (!sameCampaign(s, x)) return;
        var name = campName(w, s.target.id), ev = [];
        (x.evidence || []).slice(0, 2).forEach(function (e) { ev.push({ label: 'Extension: ' + lc1(e.label), value: e.value }); });
        (s.evidence || []).slice(0, 2).forEach(function (e) { ev.push({ label: 'Shift: ' + lc1(e.label), value: e.value }); });
        ev.push({ label: 'Expected revenue', value: 'Shift ' + (impactText(s) || 'not estimated') + '; extension ' + (impactText(x) || 'not estimated') });
        var pick = mid(s) > mid(x) ? 'a' : 'b';
        out.push(cardOf('budget-extend', [s.id, x.id].sort().join('+'), s, x, {
          title: name + ': move the budget now or run longer?', stanceA: 'Move the money now', stanceB: 'Give it more days first',
          evidence: ev, pick: pick, shortA: 'the shift', shortB: 'the extension', labelA: 'Shift budget first', labelB: 'Extend first',
          reco: pick === 'a' ? 'Do the shift first: it is expected to add more (' + (impactText(s) || 'more') + ' against ' + (impactText(x) || 'less') + '). The extension can come back once the new split has results.'
            : 'Extend first: it is expected to add more (' + (impactText(x) || 'more') + ' against ' + (impactText(s) || 'less') + '). The shift changes with the extra days, so the Budget Pacer will redo it.'
        }));
      });
    });
    return out;
  }

  // a pause on a campaign channel and a change that sends more on it
  function pauseSend(w, ps) {
    var out = [], pauses = ps.filter(function (p) { return p.kind === 'pause-channel'; });
    pauses.forEach(function (z) {
      ps.forEach(function (o) {
        if (o === z || !(o.kind === 'extend-campaign' || o.kind === 'block-test' || o.kind === 'budget-shift')) return;
        if (!(sameCampaign(z, o) || (o.target && o.target.id === z.target.id))) return;
        var name = campName(w, z.target.id);
        out.push(cardOf('pause-send', [z.id, o.id].sort().join('+'), z, o, {
          title: name + ': pause ' + chLabel(z.target.channel || 'a channel') + ' or keep sending?', stanceA: 'Stop sending on it', stanceB: 'Keep going',
          evidence: [{ label: 'Pause', value: cap(z.title, 120) }, { label: 'Other change', value: cap(o.title, 120) }].concat((z.evidence || []).slice(0, 2).map(function (e) { return { label: e.label, value: e.value }; })),
          pick: 'a', shortA: 'the pause', shortB: 'the change', both: false, labelA: 'Pause first', labelB: 'Keep sending',
          reco: 'Approve the pause first: it protects people, and the other change can return when the pause ends.'
        }));
      });
    });
    return out;
  }

  D.find = function (w) {
    var ps = pending(w), out = [];
    try { out = out.concat(overmessage(w, ps)); } catch (e) { report(e); }
    try { out = out.concat(budgetExtend(w, ps)); } catch (e2) { report(e2); }
    try { out = out.concat(pauseSend(w, ps)); } catch (e3) { report(e3); }
    out.sort(function (x, y) { return (y.tick - x.tick) || (x.key < y.key ? -1 : 1); });
    return out;
  };
  D.get = function (w, key) { return D.find(w).filter(function (c) { return c.key === key; })[0] || null; };
  D.idsOf = function (w) { var o = {}; D.find(w).forEach(function (c) { c.ids.forEach(function (id) { o[id] = c.key; }); }); return o; };

  /* ---- resolving one: a logged action ---- */
  function optionOf(card, id) { return card.options.filter(function (o) { return o.id === id; })[0] || null; }
  D.resolve = function (card, optionId) {
    var o = optionOf(card, optionId);
    if (!o) return { ok: false, error: 'That option is gone.' };
    return MC.store.dispatch({ type: 'decision/resolve', payload: { key: card.key, option: o.id, label: cap(o.label, 120), ids: card.ids.slice(), approve: o.approve.slice(), dismiss: o.dismiss.slice() } });
  };
  if (C() && C().define) {
    C().define('decision/resolve', {
      by: ['user'], label: 'Decide between two agents', entity: function () { return undefined; },
      validate: function (w, p, ctx) {
        if (!isObj(p) || !str(p.key) || !Array.isArray(p.ids) || p.ids.length !== 2 || !Array.isArray(p.approve) || !Array.isArray(p.dismiss)) return 'Pick one of the options.';
        if (ctx.user && ctx.by && C().can && !C().can(ctx.by, 'approve')) return 'Your role can read this but not decide it.';
        var all = p.approve.concat(p.dismiss), P = w.proposals;
        if (all.length && all.some(function (id) { return p.ids.indexOf(id) < 0; })) return 'That option does not belong to this decision.';
        for (var i = 0; i < p.ids.length; i++) { var x = P && P.byId[p.ids[i]]; if (!x || x.status !== 'pending' || x.supersededBy) return 'One of these was already decided.'; }
        if (all.length !== p.ids.length) return 'Both proposals need an answer.';
        if (p.approve.some(function (id) { return P.byId[id].risk === 'high'; })) return 'A high-risk change needs two approvers, one at a time. Approve it from Approvals.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var meta = { origin: ctx.origin, tick: ctx.tick, by: ctx.by }, r;
        if (p.approve.length === 1) r = C().apply(world, { type: 'proposal/approve', payload: { id: p.approve[0] } }, meta);
        else if (p.approve.length > 1) r = C().apply(world, { type: 'proposal/approveMany', payload: { ids: p.approve.slice() } }, meta);
        if (r && !r.ok) return r.error || 'That did not go through.';
        p.dismiss.forEach(function (id) { C().apply(world, { type: 'proposal/reject', payload: { id: id, reason: 'not-now' } }, meta); });
        if (C().addFeed) C().addFeed(world, { tick: ctx.tick, kind: 'user', text: 'You decided between two agents: ' + cap(p.label, 120) + '.', tone: 'neutral', by: ctx.by || undefined });
      },
      // Undo of a decision puts every part back: each approved change is undone, each held one is waiting again.
      inverse: function (w, p) {
        var out = [];
        (p.approve || []).forEach(function (id) { var x = w.proposals && w.proposals.byId[id]; if (x && x.status === 'pending') out.push({ type: 'proposal/undo', payload: { id: id } }); });
        (p.dismiss || []).forEach(function (id) { var x = w.proposals && w.proposals.byId[id]; if (x && x.status === 'pending') out.push({ type: 'proposal/reopen', payload: { id: id } }); });
        return out;
      },
      describe: function (w, p) { return 'You decided between two agents: ' + cap(p && p.label, 80); }
    });
    if (C().UNDO_TABLE) C().UNDO_TABLE['decision/resolve'] = ['setting', 'holds nothing itself; each approved change keeps its own Undo'];
  }

  /* ======================= approve and dismiss one suggestion: the same words, toast and Undo on every surface ======================= */
  // tell(verb, id, title): says what just happened to a suggestion. Approved: "Approved: title" with Undo (it returns to waiting for you).
  // Dismissed: "Dismissed: title. The agent will wait ..." with Undo (it comes back). A first sign-off on a high-risk change says it needs a second approver.
  D.tell = function (verb, id, title, reason) {
    var w = MC.store.getState(), x = w.proposals && w.proposals.byId[id], t = cap(title || (x && x.title) || 'this suggestion', 80);
    var text, actions = [];
    if (verb === 'approve') {
      if (x && x.status === 'pending') text = 'Signed off: ' + t + '. It needs a second approver.';
      else { text = 'Approved: ' + t + '.'; actions = [{ label: 'Undo', kind: 'undo', proposalId: id }]; }
    } else {
      text = 'Dismissed: ' + t + '. ' + (reason === 'wrong' ? 'The agent will not suggest it again for a week.' : 'The agent will wait a day before suggesting it again.');
      actions = [{ label: 'Undo', kind: 'dispatch', action: { type: 'proposal/reopen', payload: { id: id } } }];
    }
    try { MC.uiStore.addToast({ text: text, tone: verb === 'approve' ? 'good' : 'neutral', actions: actions }); } catch (e) { /* shell not ready */ }
    return text;
  };
  D.approve = function (id) {
    var x = MC.store.getState().proposals.byId[id], title = x && x.title, r = MC.store.dispatch({ type: 'proposal/approve', payload: { id: id } });
    if (r && r.ok) D.tell('approve', id, title);
    return r;
  };
  D.dismiss = function (id, reason) {
    var x = MC.store.getState().proposals.byId[id], title = x && x.title, r = MC.store.dispatch({ type: 'proposal/reject', payload: { id: id, reason: reason || 'not-now' } });
    if (r && r.ok) D.tell('dismiss', id, title, reason || 'not-now');
    return r;
  };

  /* ======================= approving the low-risk ones together (the Inbox and the Decisions tab use exactly this) ======================= */
  // lowRisk(w, who) -> { ids, held:[{id, title, why}], drafts }: the low-risk suggestions that can be approved together right now, and the ones
  // that are held back with the reason (they are one half of a decision between two agents, you may not decide them, or a guardrail blocks them).
  D.lowRisk = function (w, who) {
    var CB = MC.collab, ids = [], held = [], inCard = {}, kinds = {};
    if (!w || !CB) return { ids: ids, held: held, drafts: false };
    D.find(w).forEach(function (c) { c.ids.forEach(function (id) { inCard[id] = true; }); });
    CB.decisions(w).forEach(function (d) {
      if (d.type !== 'proposal' || d.risk !== 'low') return;
      var why = null, p = w.proposals.byId[d.id];
      if (!p) return;
      if (inCard[d.id]) why = 'it conflicts with another suggestion, so you choose between them first';
      else {
        var can = CB.canDecide(w, who, d);
        if (!can.ok) why = can.why || 'it is not yours to decide';
        else if (C().approveCheck) why = C().approveCheck(w, d.id);
      }
      if (why) held.push({ id: d.id, title: str(d.title) || p.title, why: why });
      else { ids.push(d.id); kinds[p.kind] = 1; }
    });
    return { ids: ids, held: held, drafts: ids.length > 0 && Object.keys(kinds).every(function (k) { return k === 'campaign-draft'; }) };
  };
  function heldText(held) {
    return held.slice(0, 3).map(function (x) { return '“' + cap(x.title, 48) + '” (' + String(x.why).replace(/[.]+$/, '') + ')'; }).join('; ') + (held.length > 3 ? ' and ' + (held.length - 3) + ' more' : '');
  }
  // Runs a list of Undo actions, each its own logged action, and says plainly which could not be put back. Returns { ok, message?, error? }.
  D.undoActs = function (acts, noun) {
    var back = 0, fails = [], w = MC.store.getState();
    (acts || []).forEach(function (a) {
      var r = MC.store.dispatch(a), x = a && a.payload && w.proposals && w.proposals.byId[a.payload.id];
      if (r && r.ok !== false) back++;
      else fails.push({ title: x ? x.title : 'one change', why: String((r && r.error) || 'it no longer applies').replace(/^Couldn[’']t undo:\s*/, '').replace(/[.]+$/, '') });
    });
    if (!fails.length) return { ok: true, message: back === 1 ? 'Put back.' : 'Put back ' + back + ' ' + (noun || 'changes') + '.' };
    return { ok: false, partial: back > 0, error: (back ? 'Put back ' + back + ' of ' + (back + fails.length) + '. ' : '') + 'Still in place: ' + heldText(fails) + '.' };
  };
  // Approves the given low-risk suggestions and says what really happened: how many went through, which were held back and why. One Undo
  // reverses all that were approved (or names the ones that could not be). Returns { ok, text, approvedIds, held, error? }.
  D.approveLowRisk = function (ids, o) {
    o = o || {};
    var r = MC.store.dispatch({ type: 'proposal/approveMany', payload: { ids: ids.slice() } });
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'Those did not go through.', text: (r && r.error) || 'Those did not go through.' };
    var info = r.info || {}, done = info.approvedIds || [], held = info.held || [], n = done.length, noun = o.noun || 'suggestion';
    var text = n === ids.length ? 'Approved ' + plural(n, 'low-risk ' + noun, 'low-risk ' + noun + 's') + '.'
      : (n ? 'Approved ' + n + ' of ' + ids.length + '. ' : 'Nothing was approved. ') + 'Held back: ' + heldText(held) + '.';
    if (n && !o.quiet) {
      try { MC.uiStore.addToast({ text: text, tone: 'good', actions: [{ label: 'Undo', kind: 'run', run: function () { return D.undoActs(done.slice().reverse().map(function (id) { return { type: 'proposal/undo', payload: { id: id } }; }), 'suggestions'); } }] }); } catch (e) { /* shell not ready */ }
    }
    return { ok: n > 0, text: text, approvedIds: done, held: held, error: n ? null : text };
  };

  /* ======================= the team's recent work, with Undo ======================= */
  // The most recent changes agents made on their own, any age, newest first. `undo` is set only while the undo window is open.
  var PAST = { Pause: 'Paused', Shift: 'Shifted', Write: 'Wrote', Move: 'Moved', Extend: 'Extended', Draft: 'Drafted', Hold: 'Held', Rest: 'Rested', Test: 'Tested', Map: 'Mapped', Add: 'Added', Stop: 'Stopped', Send: 'Sent', Set: 'Set', Let: 'Let' };
  function pastTense(t) { return str(t).replace(/^([A-Z][a-z]+)\b/, function (m) { return PAST[m] || m; }); }
  D.OLD_NOTE = 'Older than 3 days, so these can’t be undone here.';
  D.done = function (w, max) {
    var P = w.proposals || { byId: {}, order: [] }, out = [];
    P.order.slice().reverse().forEach(function (id) {
      var p = P.byId[id];
      if (!p || p.status !== 'auto') return;
      var chk = null;
      try { chk = MC.runtime && MC.runtime.undoCheck ? MC.runtime.undoCheck(w, p.id) : null; } catch (e) { chk = null; }
      var can = !!(chk && chk.ok && Array.isArray(p.inverse) && p.inverse.length);
      out.push({ id: p.id, text: cap(pastTense(p.title), 160), agentId: p.agentId, tick: p.decidedTick || p.appliedTick || p.tick || 0, undo: can ? { type: 'proposal/undo', payload: { id: p.id } } : null, note: can ? '' : String((chk && chk.reason) || 'This can’t be undone here.') });
    });
    var open = out.filter(function (x) { return x.undo; });
    return (open.length ? open : out).slice(0, open.length ? (max || 5) : 3);
  };

  /* ======================= the daily brief ======================= */
  D.briefDecisions = function (w) {
    var out = [], cards = D.find(w);
    if (cards[0]) out.push({ kind: 'card', card: cards[0] });
    var covered = {};
    if (cards[0]) cards[0].ids.forEach(function (id) { covered[id] = 1; });
    T().briefDecisions(w).forEach(function (d) { if (out.length >= 2) return; if (d.kind === 'proposal' && d.opts[0] && d.opts[0].act && covered[d.opts[0].act.payload.id]) return; out.push(d); });
    return out.slice(0, 2);
  };
  function decisionPart(d) {
    if (d.kind === 'card') return assign({ type: 'decision' }, d.card);
    return { type: 'options', title: d.title, why: d.why, agentId: d.agentId, undo: d.undo, options: d.opts.filter(function (o) { return o.act; }) };
  }
  D.brief = function (w) {
    var base = T().brief(w), r = base.result, parts = (r.parts || []).filter(function (p) { return p.type === 'chart' || p.type === 'link'; });
    var done = D.done(w, 5), decs = D.briefDecisions(w), steps = (r.steps || []).slice(0, 2);
    parts = parts.filter(function (p) { return p.type === 'chart'; });
    try { var gl = MC.golive && MC.golive.briefPart ? MC.golive.briefPart(w) : null; if (gl) parts.push(gl); } catch (eg) { /* the brief goes on without it */ }   // Lane S: first real delivered, opened and clicked, one line
    if (done.length) parts.push({ type: 'done', quiet: done.some(function (x) { return x.undo; }) ? '' : (done[0].note || D.OLD_NOTE), title: done.some(function (x) { return x.undo; }) ? 'Done by the team, with Undo' : 'Done by the team', items: done.map(function (x) { return { text: x.text, agentId: x.agentId, undo: x.undo, note: x.note }; }) });
    decs.forEach(function (d) { parts.push(decisionPart(d)); });
    if (!decs.length && !done.length) parts.push({ type: 'link', label: 'See all goals', route: 'missions' });
    steps.push('Listed ' + plural(done.length, 'thing') + ' the team did', 'Picked the ' + (decs.length === 1 ? 'decision' : plural(decs.length, 'decision')) + ' worth your time');
    return { roleId: base.roleId, why: base.why, result: assign({}, r, { steps: steps, parts: parts }) };
  };
  // The decisions a brief turn already shows: { 'a:<mission>:<ask>': 1, 'p:<proposal>': 1 }.
  D.shownKeys = function (turn) {
    var o = {};
    ((turn && turn.result && turn.result.parts) || []).forEach(function (p) {
      if (p.type === 'decision') (p.ids || []).forEach(function (id) { o['p:' + id] = 1; });
      if (p.type === 'options') (p.options || []).forEach(function (op) {
        var a = op.act; if (!a || !a.payload) return;
        if (a.type === 'mission/answer') o['a:' + a.payload.id + ':' + a.payload.askId] = 1;
        else if (a.type === 'proposal/approve') o['p:' + a.payload.id] = 1;
      });
    });
    return o;
  };

  /* ======================= the end-of-day recap (free) ======================= */
  function dayOf(tick) { return Math.floor(tick / 24); }
  D.recap = function (w) {
    var today = dayOf(w.meta.tick), y = today - 1, start = y * 24, end = today * 24, P = w.proposals || { byId: {}, order: [] };
    var acted = P.order.map(function (id) { return P.byId[id]; }).filter(function (p) { var t = p && (p.decidedTick || p.appliedTick); return p && (p.status === 'auto' || p.status === 'applied') && t >= start && t < end; });
    var byTeam = acted.filter(function (p) { return p.status === 'auto'; }).length, byYou = acted.length - byTeam;
    var rev = null;
    try { var s = MC.select.series(w, { metric: 'revenue', from: y, to: y }); rev = s && s[0] && fin(s[0].value) ? s[0].value : null; } catch (e) { rev = null; }
    var goals = [], steps = 0;
    try { MC.missions.list(w).forEach(function (m) { if (m.status === 'stopped' || m.status === 'done') return; (m.plan || []).forEach(function (s) { if (s.status === 'done' && s.doneTick >= start && s.doneTick < end) steps++; }); var r = MC.metrics.mission(w, m.id); if (r && r.band === 'behind') goals.push(m); }); } catch (e2) { /* skip */ }
    var waiting = 0; try { waiting = MC.metrics.asks(w).count; } catch (e3) { waiting = 0; }
    var sentence = 'Yesterday: ' + (rev !== null ? money(rev) + ' in revenue, ' : '') + plural(byTeam, 'change') + ' by the team' + (byYou ? ', ' + plural(byYou, 'change') + ' approved by you' : '') + ', ' + plural(steps, 'goal step') + ' finished.';
    var tomorrow = waiting ? plural(waiting, 'thing') + ' wait' + (waiting === 1 ? 's' : '') + ' for you in the inbox.' : 'Nothing is waiting for you.';
    var parts = [];
    if (rev !== null) parts.push({ type: 'metric', label: 'revenue yesterday', value: money(rev) });
    var done = D.done(w, 3);
    if (done.length) parts.push({ type: 'done', quiet: done.some(function (x) { return x.undo; }) ? '' : (done[0].note || D.OLD_NOTE), title: 'Latest from the team', items: done.map(function (x) { return { text: x.text, agentId: x.agentId, undo: x.undo, note: x.note }; }) });
    parts.push({ type: 'link', label: 'Open the inbox', route: 'approvals' });
    return { roleId: 'lead', why: 'A new day started.', result: { text: cap(sentence + ' ' + tomorrow + (goals.length ? ' ' + plural(goals.length, 'goal is', 'goals are') + ' behind pace.' : ''), 400), steps: ['Read yesterday’s results', 'Counted what the team changed', 'Looked at what is waiting for you'], parts: parts } };
  };

  /* ======================= goals: the re-plan diff and the pre-mortem ======================= */
  var KIND_TITLE = function (k) { try { return MC.lead.KIND_TITLE[k] || k; } catch (e) { return k; } };
  // What a steer would change, from the Lead's own steer rules (pure). { ok, status, added:[{kind,title}], dropped:[{id,title}], moved:[{what,from,to}], constraints:[text], beats:[text], noop }
  D.replan = function (w, m, text) {
    var L = MC.lead, st;
    try { st = L.steer(m, str(text).trim(), undefined, w); } catch (e) { report(e); return { ok: false, error: 'I could not read that as a change.' }; }
    var out = { ok: true, text: str(text).trim(), status: st.status || null, added: [], dropped: [], moved: [], constraints: [], beats: [] };
    (st.added || []).forEach(function (s) { out.added.push({ kind: s.kind, title: s.title || KIND_TITLE(s.kind) }); });
    if (st.status === 'stopped') (m.plan || []).forEach(function (s) { if (s.status !== 'done' && s.status !== 'skipped') out.dropped.push({ id: s.id, title: s.title }); });
    (st.beats || []).forEach(function (b) { out.beats.push(b.text); (b.diff || []).forEach(function (d) { if (d.what) out.moved.push({ what: d.what, from: str(d.from), to: str(d.to) }); }); });
    (st.changed || []).forEach(function (c) { try { out.constraints.push(L.constraintLabel ? L.constraintLabel(c) : c.kind); } catch (e2) { /* skip */ } });
    if (st.status === 'paused') out.moved = out.moved.filter(function (x) { return x.what !== 'Mission' || true; });
    out.noop = !out.added.length && !out.dropped.length && !out.moved.length && !out.status && !out.constraints.length;
    return out;
  };
  var RISK_STEP = { widen: 'Widen the audience', pacer: 'Re-split the budget as results come in', guard: 'Rest over-messaged people', extend: 'Extend the campaign', monitor: 'Start tracking progress every day' };
  D.premortem = function (w, m) {
    var risks = [], r = null, o = m.objective || {}, plan = m.plan || [], today = dayOf(w.meta.tick);
    try { r = MC.metrics.mission(w, m.id); } catch (e) { r = null; }
    var kinds = {}; plan.forEach(function (s) { kinds[s.kind] = (kinds[s.kind] || 0) + 1; });
    function fm(v) { try { return MC.lead.fmtMetric(o.metric, v); } catch (e) { return num(v); } }
    function noun() { try { return MC.lead.metricNoun(o.metric); } catch (e) { return ''; } }
    function add(id, text, why, kind) { risks.push({ id: id, text: text, why: why, mitigation: kind ? { kind: kind, title: RISK_STEP[kind] || KIND_TITLE(kind) } : null }); }
    if (r && fin(r.value) && fin(r.target)) {
      var f = r.forecast && typeof r.forecast === 'object' ? r.forecast.value : r.forecast;
      if (fin(f) && f < r.target) add('pace', 'The pace is short of the target.', 'At this pace it ends near ' + fm(f) + ' ' + noun() + ' against ' + fm(r.target) + '.', kinds.widen ? 'extend' : 'widen');
      else add('pace', 'A slow week could put the target out of reach.', 'It is at ' + fm(r.value) + ' of ' + fm(r.target) + ' ' + noun() + (fin(o.by) ? ', ' + Math.max(0, o.by - today) + ' days to go' : '') + '.', 'pacer');
    }
    var open = (m.asks || []).filter(function (a) { return a.status === 'open' && a.blocking !== false; });
    if (open.length) { var held = plan.filter(function (s) { return s.status === 'blocked'; }).length; add('ask', 'A decision of yours is holding the plan.', plural(open.length, 'question is', 'questions are') + ' open' + (held ? ' and ' + plural(held, 'step is', 'steps are') + ' on hold' : '') + '.', null); }
    var aud = m.data && m.data.audience;
    var au = null;
    try { au = aud && aud.segmentId && MC.metrics && MC.metrics.audience ? MC.metrics.audience(w, aud.segmentId, { channel: aud.primary || 'email' }) : null; } catch (eau) { au = null; }
    if (!au && aud && fin(aud.size) && fin(aud.reach)) au = { size: aud.size, reachable: aud.reach };
    if (au && au.size > 0 && au.reachable / au.size < 0.8) add('reach', 'Many people in the audience cannot be reached.', num(au.reachable) + ' of ' + num(au.size) + ' people can get these messages.', 'widen');
    var cid = null; (m.artifacts || []).forEach(function (a) { if (a.kind === 'campaign' && !cid && w.campaigns.byId[a.id]) cid = a.id; });
    if (cid) {
      var cl = []; try { cl = MC.select.collisions(w, cid) || []; } catch (e2) { cl = []; }
      if (cl.length) add('overlap', 'Other campaigns reach the same people.', cl[0].otherName + ' shares ' + Math.round(cl[0].overlapPct) + '% of this audience on ' + chLabel(cl[0].channel) + '.', 'guard');
      var c = w.campaigns.byId[cid], g = w.guardrails || {}, days = Math.max(1, ((c.endTick || 0) - (c.startTick || 0)) / 24), total = (c.budget && c.budget.total) || 0;
      if (total > 0 && g.maxDailySpend && total / days > g.maxDailySpend * 0.8) add('budget', 'The daily spend is near its limit.', money(total / days) + ' a day against a cap of ' + money(g.maxDailySpend) + '.', 'pacer');
      if (fin(c.endTick) && fin(o.by) && Math.floor((c.endTick - 1) / 24) < o.by - 1 && !kinds.extend) add('end', 'The campaign stops before the goal’s deadline.', 'It ends ' + (MC.lead.dayShort ? MC.lead.dayShort(Math.floor((c.endTick - 1) / 24)) : '') + ' and the goal runs to ' + (MC.lead.dayShort ? MC.lead.dayShort(o.by) : '') + '.', 'extend');
    }
    if (!kinds.monitor && !risks.some(function (x) { return x.mitigation && x.mitigation.kind === 'monitor'; })) add('watch', 'Nothing would tell you early if it slips.', plan.length ? 'The plan has ' + plural(plan.length, 'step') + ' and no daily tracking.' : 'There is no plan yet.', 'monitor');
    // keep only mitigations the plan editor accepts (and none a step already covers)
    risks.forEach(function (x) {
      if (!x.mitigation) return;
      var ok = false;
      try { var pv = MC.missions.previewPlanEdit(w, m.id, { op: 'add', kind: x.mitigation.kind, title: x.mitigation.title }); ok = !!(pv && pv.ok); } catch (e3) { ok = false; }
      if (!ok) x.mitigation = null;
    });
    return risks.slice(0, 4);
  };

  /* ======================= launch: what an agent may fix, and what needs you ======================= */
  function quietHour(w, ch, hour) {
    var q = w.guardrails && w.guardrails.quiet; if (!q || (q.channels || []).indexOf(ch) < 0) return null;
    var s = q.start, e = q.end, inq = s > e ? (hour >= s || hour < e) : (hour >= s && hour < e);
    return inq ? e : null;
  }
  // { rows:[{id,label,status:'pass'|'fixed'|'ask'|'fail', detail}], fix:[{type,payload,text}], asks:[{id,question,options:[...]}], summary }
  D.preflight = function (w, c) {
    var rows = [], fix = [], asks = [], L = MC.launch, G = MC.guardrails, pf = [], ck = [];
    try { pf = G && G.preflight ? G.preflight(w, c) || [] : []; } catch (e) { pf = []; }
    try { ck = L && L.checks ? L.checks(w, c) || [] : []; } catch (e2) { ck = []; }
    pf.forEach(function (x) {
      if (x.status === 'pass') { rows.push({ id: x.id, label: x.label, status: 'pass', detail: cap(x.detail, 160) }); return; }
      if (x.id === 'quiet') {
        var fixes = [];
        Object.keys(c.sendHour || {}).sort().forEach(function (ch) { var nh = quietHour(w, ch, c.sendHour[ch]); if (nh !== null && (c.channels || []).indexOf(ch) >= 0) fixes.push({ type: 'campaign/setSendHour', payload: { id: c.id, channel: ch, hour: nh }, text: 'Moved the ' + chLabel(ch) + ' send from ' + c.sendHour[ch] + ':00 to ' + nh + ':00, outside quiet hours' }); });
        if (fixes.length) { fixes.forEach(function (f) { f.label = 'Quiet hours'; fix.push(f); }); return; }
      }
      if (x.status === 'fail') rows.push({ id: x.id, label: x.label, status: 'ask', detail: cap(x.detail, 200) });
      else rows.push({ id: x.id, label: x.label, status: 'pass', detail: cap(x.detail, 160), warn: true });
    });
    var pending = []; try { pending = L && L.pending ? L.pending(w, c).filter(function (x) { return x.to === 'done'; }) : []; } catch (e3) { pending = []; }
    if (pending.length) fix.push({ type: 'launch/runChecks', payload: { id: c.id }, label: 'Launch checklist', text: 'Ticked ' + plural(pending.length, 'launch check') + ' it could verify: ' + pending.map(function (x) { return str(x.check && x.check.label).replace(/\?$/, '').toLowerCase(); }).join(', ') });
    ck.forEach(function (x) {
      if (x.status === 'pass') { if (!pending.some(function (p) { return p.item === x.item; })) rows.push({ id: 'lc-' + x.item, label: str(x.label).replace(/\?$/, ''), status: 'pass', detail: cap(x.evidence, 160) }); return; }
      if (x.status === 'manual') return;
      rows.push({ id: 'lc-' + x.item, label: str(x.label).replace(/\?$/, ''), status: 'ask', detail: cap(x.detail, 200) });
      asks.push({ id: x.item, label: str(x.label).replace(/\?$/, ''), detail: cap(x.detail, 200), fix: x.fix, status: x.status });
    });
    pf.forEach(function (x) { if (x.status === 'fail' && x.id !== 'quiet') asks.push({ id: x.id, label: x.label, detail: cap(x.detail, 200), fix: null, status: 'fail' }); });
    var nAsk = rows.filter(function (r) { return r.status === 'ask'; }).length, nFix = fix.length;
    return { rows: rows, fix: fix, asks: asks, nAsk: nAsk, nFix: nFix, summary: nAsk ? plural(nAsk, 'thing needs', 'things need') + ' you before this can go out.' + (nFix ? ' I fixed ' + nFix + '.' : '') : 'Ready to go' + (nFix ? '. I fixed ' + nFix + ' on the way.' : '.') };
  };

  /* ======================= answers are components: the data side of the parts ======================= */
  function installParts() {
    var TP = T() && T().parts;
    if (!TP) return;
    function cleanAct(a) { return isObj(a) && typeof a.type === 'string' && a.type.length < 40 ? { type: a.type, payload: JSON.parse(JSON.stringify(isObj(a.payload) ? a.payload : {})) } : undefined; }
    TP.decision = function (p) {
      var pos = (Array.isArray(p.positions) ? p.positions : []).slice(0, 2).map(function (x) { return { proposalId: str(x.proposalId).slice(0, 60), agentId: str(x.agentId).slice(0, 20), roleId: str(x.roleId).slice(0, 20), name: cap(x.name, 60), stance: cap(x.stance, 80), text: cap(x.text, 240) }; });
      var opts = (Array.isArray(p.options) ? p.options : []).slice(0, 4).map(function (o) { return { id: str(o.id).slice(0, 12), label: cap(o.label, 120), primary: !!o.primary, recommended: !!o.recommended, detail: cap(o.detail, 260), approve: (o.approve || []).slice(0, 2).map(function (x) { return str(x).slice(0, 60); }), dismiss: (o.dismiss || []).slice(0, 2).map(function (x) { return str(x).slice(0, 60); }) }; });
      if (pos.length !== 2 || !opts.length || !str(p.key)) return null;
      return { type: 'decision', key: str(p.key).slice(0, 140), kind: str(p.kind).slice(0, 20), title: cap(p.title, 200), ids: (p.ids || []).slice(0, 2).map(function (x) { return str(x).slice(0, 60); }), positions: pos,
        evidence: (Array.isArray(p.evidence) ? p.evidence : []).slice(0, 6).map(function (e) { return { label: cap(e.label, 60), value: cap(e.value, 200) }; }),
        recommendation: { pick: str(p.recommendation && p.recommendation.pick).slice(0, 12), text: cap(p.recommendation && p.recommendation.text, 300) }, options: opts };
    };
    // the team's recent work, with Undo where the window is still open
    TP.done = function (p) {
      var items = (Array.isArray(p.items) ? p.items : []).slice(0, 5).map(function (x) { return { text: cap(x.text, 200), agentId: str(x.agentId).slice(0, 20), undo: cleanAct(x.undo), note: cap(x.note, 80) }; }).filter(function (x) { return x.text; });
      return items.length ? { type: 'done', title: cap(p.title, 80), quiet: cap(p.quiet, 120) || undefined, items: items } : null;
    };
    // a goal re-plan, drawn on the route before you accept it
    TP.replan = function (p) {
      if (!str(p.goalId) || !str(p.text)) return null;
      return { type: 'replan', goalId: str(p.goalId).slice(0, 40), text: cap(p.text, 300), status: str(p.status).slice(0, 12) || undefined,
        added: (Array.isArray(p.added) ? p.added : []).slice(0, 6).map(function (x) { return { kind: str(x.kind).slice(0, 20), title: cap(x.title, 120) }; }),
        dropped: (Array.isArray(p.dropped) ? p.dropped : []).slice(0, 8).map(function (x) { return { id: str(x.id).slice(0, 20), title: cap(x.title, 120) }; }),
        moved: (Array.isArray(p.moved) ? p.moved : []).slice(0, 6).map(function (x) { return { what: cap(x.what, 60), from: cap(x.from, 60), to: cap(x.to, 60) }; }),
        constraints: (Array.isArray(p.constraints) ? p.constraints : []).slice(0, 4).map(function (x) { return cap(x, 80); }) };
    };
    TP.premortem = function (p) {
      var risks = (Array.isArray(p.risks) ? p.risks : []).slice(0, 4).map(function (x) { return { id: str(x.id).slice(0, 20), text: cap(x.text, 160), why: cap(x.why, 240), mitigation: x.mitigation && str(x.mitigation.kind) ? { kind: str(x.mitigation.kind).slice(0, 20), title: cap(x.mitigation.title, 120) } : null }; }).filter(function (x) { return x.text; });
      return risks.length && str(p.goalId) ? { type: 'premortem', goalId: str(p.goalId).slice(0, 40), risks: risks } : null;
    };
    TP.preflight = function (p) {
      var rows = (Array.isArray(p.rows) ? p.rows : []).slice(0, 24).map(function (x) { return { id: str(x.id).slice(0, 30), label: cap(x.label, 60), status: ['pass', 'fixed', 'ask'].indexOf(x.status) >= 0 ? x.status : 'pass', detail: cap(x.detail, 220), undo: cleanAct(x.undo) }; });
      return rows.length ? { type: 'preflight', campaignId: str(p.campaignId).slice(0, 40), summary: cap(p.summary, 200), rows: rows } : null;
    };
    // a plan, as a few plain lines (the co-planning preview and the answer to "what would you do")
    TP.plan = function (p) {
      var lines = (Array.isArray(p.lines) ? p.lines : []).slice(0, 8).map(function (x) { return { label: cap(x.label, 40), value: cap(x.value, 200) }; }).filter(function (x) { return x.label; });
      return lines.length ? { type: 'plan', lines: lines } : null;
    };
  }
  installParts();

  /* ======================= replies in a thread: the rules brain for inbox, goal and launch threads ======================= */
  // The thing an inbox thread is about, found again from its key. { kind:'ask'|'proposal'|'review'|'card'|'note', d, card }
  D.itemOf = function (w, key) {
    key = str(key);
    if (key.indexOf('dc:') === 0) { var c = D.get(w, key); return c ? { kind: 'card', card: c } : null; }
    var d = null; try { d = MC.collab.decisions(w).filter(function (x) { return x.key === key; })[0] || null; } catch (e) { d = null; }
    return d ? { kind: d.type, d: d } : null;
  };
  function undoLine(w, d) { return d && d.reversible ? (d.reversible.label + '. ' + str(d.reversible.window)) : ''; }
  function optionsPart(title, opts) { return { type: 'options', title: title, options: opts }; }
  function inboxReply(w, ctx) {
    var t = str(ctx.text).toLowerCase(), it = D.itemOf(w, ctx.object && ctx.object.id);
    if (!it) return { kind: 'answer', text: 'That item was decided or has gone. Nothing is left to do on it.', steps: ['Looked for the item'] };
    if (it.kind === 'card') {
      var cd = it.card, rec = optionOf(cd, cd.recommendation.pick);
      if (/\b(why|reason|evidence|how come|explain)\b/.test(t)) return { kind: 'answer', text: cd.recommendation.text, steps: ['Read both proposals', 'Compared what each is expected to add', 'Checked the frequency caps'], parts: [{ type: 'decision', key: cd.key, kind: cd.kind, title: cd.title, ids: cd.ids, positions: cd.positions, evidence: cd.evidence, recommendation: cd.recommendation, options: cd.options }] };
      if (/\b(both|everything|all of)\b/.test(t)) { var bo = optionOf(cd, 'both'); if (bo) return { kind: 'answer', text: 'Approving both is allowed. ' + cd.evidence[cd.evidence.length > 1 ? 1 : 0].label + ': ' + cd.evidence[cd.evidence.length > 1 ? 1 : 0].value + '. The cap will hold back whichever sends second.', steps: ['Checked the cap'], parts: [optionsPart('Approve both?', [{ label: bo.label, primary: true, act: { type: 'decision/resolve', payload: { key: cd.key, option: bo.id, label: bo.label, ids: cd.ids, approve: bo.approve, dismiss: bo.dismiss } } }])] }; }
      return { kind: 'answer', text: 'My recommendation: ' + cd.recommendation.text, steps: ['Read both proposals'], parts: rec ? [optionsPart('Go with the recommendation?', [{ label: rec.label, primary: true, act: { type: 'decision/resolve', payload: { key: cd.key, option: rec.id, label: rec.label, ids: cd.ids, approve: rec.approve, dismiss: rec.dismiss } } }, { label: 'Not now', reply: 'Remind me later' }])] : [] };
    }
    var d = it.d;
    if (d.type === 'ask') {
      var opts = (d.options || []).map(function (o) { return { label: o, primary: o === d.defaultOption, act: { type: 'mission/answer', payload: { id: d.missionId, askId: d.id.split(':').pop(), answer: o } } }; });
      if (/\b(why|reason|how come|explain|what does|impact)\b/.test(t)) return { kind: 'answer', text: str(d.because) || 'It was the plan’s next choice.', steps: ['Read the question', 'Read the goal’s numbers'], parts: [optionsPart(d.title, opts)] };
      return { kind: 'answer', text: 'Noted. ' + (undoLine(w, d) || 'You can still answer from here.'), steps: ['Read your reply'], parts: [optionsPart(d.title, opts)] };
    }
    if (d.type === 'proposal') {
      var p = w.proposals.byId[d.id];
      if (/\b(why|reason|how come|explain|evidence|what is this)\b/.test(t)) return { kind: 'answer', text: str(d.because) || 'It follows from what I saw this week.', steps: ['Read the proposal', 'Read what it changes'], parts: [{ type: 'diff', items: (d.diff || []).slice(0, 4).map(function (x, i) { return { key: 'd' + i, label: x.label, before: x.before, after: x.after }; }) }].filter(function (x) { return x.items.length; }).concat([optionsPart('Approve it?', [{ label: 'Approve', primary: true, act: { type: 'proposal/approve', payload: { id: d.id } } }])]) };
      if (/\b(later|not now|wait|skip|no\b|don.?t|dismiss|reject)\b/.test(t)) return { kind: 'answer', text: 'I will hold it. I will not suggest it again for a day.', steps: ['Read your reply'], parts: [optionsPart('Hold this suggestion', [{ label: 'Not now', primary: true, act: { type: 'proposal/reject', payload: { id: d.id, reason: 'not-now' } } }])] };
      return { kind: 'answer', text: (p && p.risk === 'high' ? 'This one is high risk, so it needs two people. ' : 'Ready when you are. ') + (undoLine(w, d) || ''), steps: ['Read your reply'], parts: [optionsPart('Approve it?', [{ label: 'Approve', primary: true, act: { type: 'proposal/approve', payload: { id: d.id } } }, { label: 'Not now', act: { type: 'proposal/reject', payload: { id: d.id, reason: 'not-now' } } }])] };
    }
    return { kind: 'answer', text: str(d.because) || 'Open it to see the whole item.', steps: ['Read the item'], parts: d.obj ? [] : [] };
  }
  function goalOf(w, ctx) { return ctx.object && ctx.object.kind === 'goal' ? (w.missions && w.missions.byId[ctx.object.id]) || null : null; }
  function goalReply(w, ctx) {
    var m = goalOf(w, ctx), t = str(ctx.text), low = t.toLowerCase();
    if (!m) return { kind: 'answer', text: 'That goal is gone.', steps: ['Looked for the goal'] };
    if (/pre-?mortem|what (would|could|might) make (this|it) miss|what could go wrong|how (could|might) (this|it) (fail|miss)|\brisks?\b/.test(low)) {
      var risks = D.premortem(w, m);
      return { kind: 'answer', text: risks.length ? 'Here is what would make this miss, from your numbers. Each has a step that guards against it.' : 'I do not see a specific risk in your numbers.', steps: ['Read the pace and the deadline', 'Read the audience and budget', 'Checked who else messages these people', 'Matched each risk to a step'], parts: risks.length ? [{ type: 'premortem', goalId: m.id, risks: risks }] : [] };
    }
    if (/^(why|how|where|what('| i)?s|status|how is|how are)\b/.test(low) || /\?\s*$/.test(low) && !/\b(skip|pause|stop|keep|limit|extend|move|cap|no |drop|add)\b/.test(low)) {
      var r = null; try { r = MC.metrics.mission(w, m.id); } catch (e) { r = null; }
      var vt = ''; try { var f = r && r.forecast && typeof r.forecast === 'object' ? r.forecast.value : (r && r.forecast); vt = MC.lead.voice.verdict(m, { verdict: r.verdict, value: r.value, target: r.target, lo: r.lo, hi: r.hi, forecast: f }); } catch (e2) { vt = r ? str(r.text) : ''; }
      return { kind: 'answer', text: vt || 'It is running. Nothing needs you right now.', steps: ['Read the goal’s progress', 'Read the forecast'], parts: [{ type: 'link', label: 'Open the plan', route: 'missions', focus: m.id }, { type: 'options', options: [{ label: 'What would make this miss?', reply: 'What would make this miss?' }] }] };
    }
    var rp = D.replan(w, m, t);
    if (!rp.ok || rp.noop) return { kind: 'answer', text: 'I could not turn that into a change to the plan. Try a limit, a deadline or a channel.', steps: ['Read your reply', 'Looked for a limit, a deadline, a channel or a pause'], parts: [{ type: 'options', options: [{ label: 'Keep the discount under 10%', reply: 'Keep the discount under 10%' }, { label: 'No SMS', reply: 'No SMS' }, { label: 'Pause this goal', reply: 'Pause this goal' }] }] };
    var bits = [];
    if (rp.added.length) bits.push(plural(rp.added.length, 'step') + ' added');
    if (rp.dropped.length) bits.push(plural(rp.dropped.length, 'step') + ' dropped');
    if (rp.moved.length) bits.push(rp.moved.map(function (x) { return lc1(x.what); }).join(' and ') + ' changes');
    return { kind: 'draft', text: 'Here is what that changes on the route: ' + (bits.join(', ') || 'the goal’s status') + '. Nothing changes until you accept.', steps: ['Read your reply', 'Worked out what it changes', 'Drew it on the route'], parts: [{ type: 'replan', goalId: m.id, text: rp.text, status: rp.status, added: rp.added, dropped: rp.dropped, moved: rp.moved, constraints: rp.constraints }] };
  }
  function registerSkills() {
    var A = MC.ask;
    if (!A || !A.skill || !A.ROLES) return;
    A.ROLES.forEach(function (r) {
      A.skill(r.id, { id: 'inbox-reply', label: 'Answer your reply in the inbox', match: function (t, ctx) { return ctx && ctx.route === 'inbox' ? 0.97 : 0; }, run: function (w, ctx) { return inboxReply(w, ctx); }, claude: true });
    });
    A.skill('lead', { id: 'goal-thread', label: 'Steer a goal by replying', match: function (t, ctx) { return ctx && ctx.route === 'goal' ? 0.97 : 0; }, run: function (w, ctx) { return goalReply(w, ctx); }, claude: true });
    A.skill('planner', { id: 'goal-thread-planner', label: 'Steer a goal by replying', match: function (t, ctx) { return ctx && ctx.route === 'goal' && ctx.roleId === 'planner' ? 0.98 : 0; }, run: function (w, ctx) { return goalReply(w, ctx); } });
  }
  registerSkills();
  D._inboxReply = inboxReply; D._goalReply = goalReply;
})();
