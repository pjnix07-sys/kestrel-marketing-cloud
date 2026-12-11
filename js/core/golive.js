/* Marketing Cloud - MC.golive: the team takes the first real send live, and reacts to what comes back (Lane S, agents-live-send round).
   Two jobs, one state slice (world.golive, rebuilt from logged actions only, so replay is exact):
     1. GO LIVE. A checklist the Data steward walks you through (js/ui/golive.js draws it): sender connected, SPF/DKIM/DMARC, test addresses, a test
        of this campaign to those addresses, then a decision to switch to live that says exactly who the next send would reach. The checklist reads
        live server state; in the sample workspace the same path is a walk-through that never pretends to send.
     2. REACT. Every real send keeps its delivery counts (sent, delivered, opened, clicked, bounced, complained) per outbox item, fed from
        /api/outcomes by real/ingest (js/core/real.js). When bounces or complaints on a send cross the limits (bounce rate over 2%, complaints over
        0.1% of what was sent) the steward pauses that send's remaining batches (send/hold, logged and undoable) and asks in the inbox.
        The sample world drives the SAME code from simulated statuses (golive/practice, an action you ask for in the walk-through).
   State: world.golive = { v, sends: {ref: {ref, c, ch, t, sent, failed, delivered, opened, clicked, bounced, complained, test, practice}},
                           held: {ref: {ref, campaignId, channel, reason, tick}}, handled: {ref: 1}, seen: {key: level} }.
   Actions: send/hold {ref, campaignId?, channel?, held, reason?}, golive/practice {ref, campaignId, channel, counts} (sample only).
   A safety stop is not one of the three uninvited nudges a session may use (MC.moments): holding back bad mail cannot wait for a budget. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var G = MC.golive = MC.golive || {};
  var assign = Object.assign;

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function str(x) { return typeof x === 'string' ? x : ''; }
  function cap(s, n) { s = str(s); return s.length > n ? MC.util.balanceQuotes(s.slice(0, n - 1) + '…') : s; }
  function num(n) { return MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function pctText(x) { var v = x * 100; return (v >= 10 ? v.toFixed(0) : v.toFixed(1)).replace(/\.0$/, '') + '%'; }
  function chWord(ch) { return ({ email: 'email', sms: 'SMS', push: 'push' })[ch] || ch; }

  /* ======================= the limits ======================= */
  // Bounces: over 2% of what was sent, once at least 20 were sent and 2 bounced (a tiny send cannot be judged). Complaints: over 0.1% of what was
  // sent, once at least 10 were sent (the line mailbox providers draw). Both are plain numbers a person can check.
  G.LIMITS = { bounce: 0.02, complaint: 0.001, minSentBounce: 20, minBounced: 2, minSentComplaint: 10 };

  /* ======================= state ======================= */
  function blank() { return { v: 0, sends: {}, held: {}, handled: {}, seen: {} }; }
  function slice(w) { var g = w && w.golive; return g && g.sends ? g : blank(); }
  function put(w, patch) { var g = slice(w); w.golive = assign({}, g, patch, { v: g.v + 1 }); }
  G.state = slice;
  G.sends = function (w) {
    var s = slice(w).sends;
    return Object.keys(s).map(function (k) { return s[k]; }).sort(function (a, b) { return (b.t - a.t) || (a.ref < b.ref ? -1 : 1); });
  };
  G.held = function (w) { var h = slice(w).held; return Object.keys(h).sort().map(function (k) { return h[k]; }); };
  // Is this outbox item (or send record) held back? Any hold on the same campaign and channel holds the rest of it and the sends that follow.
  G.isHeld = function (w, it) {
    var h = slice(w).held, k;
    if (!it) return false;
    if (h[it.id || it.ref]) return true;
    var cid = it.campaignId || it.c, ch = it.channel || it.ch;
    for (k in h) if (h[k].campaignId === cid && h[k].channel === ch) return true;
    return false;
  };

  function recOf(g, ref, meta, tick) {
    var r = g.sends[ref] || { ref: ref, c: meta.c || null, ch: meta.ch || null, t: tick || 0, sent: 0, failed: 0, delivered: 0, opened: 0, clicked: 0, bounced: 0, complained: 0, test: false, practice: false };
    return assign({}, r);
  }
  function setRec(w, rec, extra) {
    var g = slice(w), sends = assign({}, g.sends); sends[rec.ref] = rec;
    var keys = Object.keys(sends);
    if (keys.length > 60) {   // keep the 60 newest sends; held and flagged ones are never dropped
      keys.sort(function (a, b) { return (sends[a].t - sends[b].t) || (a < b ? -1 : 1); });
      for (var i = 0; i < keys.length - 60; i++) if (!g.held[keys[i]] && !g.handled[keys[i]]) delete sends[keys[i]];
    }
    put(w, assign({ sends: sends }, extra || {}));
  }
  // real/sent: what one outbox item sent. testOnly: it went only to the test addresses (the results of those say nothing about your list).
  G.addSent = function (w, ref, meta, sent, failed, testOnly, tick) {
    if (!ref) return;
    var rec = recOf(slice(w), ref, meta || {}, tick);
    rec.sent += Math.max(0, sent | 0); rec.failed += Math.max(0, failed | 0); rec.test = !!testOnly;
    if (meta && meta.c) rec.c = meta.c; if (meta && meta.ch) rec.ch = meta.ch;
    setRec(w, rec);
  };
  var LV = { delivered: 1, opened: 2, clicked: 3 };
  // real/ingest: the delivery statuses that came back. Each person counts once per step (opened includes delivered); a bounce or a complaint once.
  G.note = function (w, updates, tick) {
    var g = slice(w), refs = (w.real && w.real.refs) || {}, touched = {}, seen = g.seen;
    (updates || []).forEach(function (u) {
      var ref = str(u && u.messageRef), pid = str(u && u.profileId); if (!ref || !pid) return;
      var meta = refs[ref] || (g.sends[ref] ? { c: g.sends[ref].c, ch: g.sends[ref].ch } : null); if (!meta) return;
      var rec = touched[ref] || recOf(slice(w), ref, meta, tick), st = str(u.status), k = ref + '|' + pid;
      if (LV[st]) {
        var prev = seen[k] || 0, to = LV[st];
        if (to > prev) { seen[k] = to; for (var s = prev + 1; s <= to; s++) rec[['delivered', 'opened', 'clicked'][s - 1]]++; }
      } else if (st === 'bounced') { if (!seen['b|' + k]) { seen['b|' + k] = 1; rec.bounced++; } }
      else if (st === 'complained') { if (!seen['c|' + k]) { seen['c|' + k] = 1; rec.complained++; } }
      else return;
      touched[ref] = rec;
    });
    var refsTouched = Object.keys(touched);
    if (!refsTouched.length) return;
    var sends = assign({}, g.sends); refsTouched.forEach(function (r) { sends[r] = touched[r]; });
    put(w, { sends: sends });
  };

  /* ======================= reading the numbers ======================= */
  G.rates = function (rec) { var n = Math.max(1, rec.sent || 0); return { bounce: (rec.bounced || 0) / n, complaint: (rec.complained || 0) / n }; };
  // -> { kind: 'complaint'|'bounce'|null, rate, limit, n, of }
  G.assess = function (rec) {
    var L = G.LIMITS, r = G.rates(rec);
    if (!rec || rec.test) return { kind: null };
    if ((rec.sent || 0) >= L.minSentComplaint && (rec.complained || 0) >= 1 && r.complaint > L.complaint) return { kind: 'complaint', rate: r.complaint, limit: L.complaint, n: rec.complained, of: rec.sent };
    if ((rec.sent || 0) >= L.minSentBounce && (rec.bounced || 0) >= L.minBounced && r.bounce > L.bounce) return { kind: 'bounce', rate: r.bounce, limit: L.bounce, n: rec.bounced, of: rec.sent };
    return { kind: null, rate: Math.max(r.bounce, r.complaint) };
  };
  // The sends that need the steward now: over a limit, not held and not already dealt with.
  G.flagged = function (w) {
    var g = slice(w);
    return G.sends(w).filter(function (rec) { return !g.handled[rec.ref] && !G.isHeld(w, rec) && G.assess(rec).kind; });
  };
  function nameOf(w, rec) { var c = rec && w.campaigns && w.campaigns.byId[rec.c]; return c ? c.name : 'a send'; }
  G.sendName = nameOf;

  /* ======================= actions ======================= */
  function define() {
    var C = MC.catalog;
    if (!C || !C.define || C.get('send/hold')) return;
    C.define('send/hold', {
      by: ['user', 'agent:*'], label: 'Pause or resume a send', entity: function () { return undefined; },
      validate: function (w, p) {
        if (!isObj(p) || !str(p.ref) || p.ref.length > 80) return 'Say which send.';
        if (typeof p.held !== 'boolean') return 'Say whether to pause or resume it.';
        var g = slice(w), rec = g.sends[p.ref];
        if (p.held && !rec && !str(p.campaignId)) return 'That send is not known.';
        if (!p.held && !g.held[p.ref]) return 'That send is not paused.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var g = slice(w), held = assign({}, g.held), handled = assign({}, g.handled), rec = g.sends[p.ref];
        if (p.held) {
          held[p.ref] = { ref: p.ref, campaignId: str(p.campaignId) || (rec && rec.c) || null, channel: str(p.channel) || (rec && rec.ch) || null, reason: cap(p.reason, 200), tick: ctx.tick, by: ctx.agent ? ctx.agentId : 'you' };
          handled[p.ref] = 1;
        } else delete held[p.ref];
        put(w, { held: held, handled: handled });
        MC.util.bump(w, 'metrics');
      },
      inverse: function (w, p) {
        var g = slice(w), cur = g.held[p.ref];
        if (p.held) return g.held[p.ref] ? [] : [{ type: 'send/hold', payload: { ref: p.ref, held: false } }];
        return cur ? [{ type: 'send/hold', payload: { ref: p.ref, campaignId: cur.campaignId, channel: cur.channel, held: true, reason: cur.reason } }] : [];
      },
      describe: function (w, p) {
        var rec = slice(w).sends[p && p.ref], name = rec ? nameOf(w, rec) : 'a send';
        return p && p.held ? 'Paused the rest of ' + name : 'Resumed ' + name;
      }
    });
    // Sample workspace only: a practice send with made-up delivery results, so the same watcher and the same pause can be seen working.
    C.define('golive/practice', {
      by: ['user'], label: 'Practice a send that goes badly', entity: function () { return undefined; },
      validate: function (w, p) {
        if (w.meta && w.meta.real) return 'Practice sends are only for the sample workspace.';
        if (!isObj(p) || !str(p.ref) || !isObj(p.counts)) return 'Malformed practice send.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var rec = recOf(slice(w), p.ref, { c: str(p.campaignId), ch: str(p.channel) || 'email' }, ctx.tick), c = p.counts;
        ['sent', 'delivered', 'opened', 'clicked', 'bounced', 'complained'].forEach(function (k) { rec[k] = Math.max(0, c[k] | 0); });
        rec.practice = true; rec.test = false; rec.t = ctx.tick;
        setRec(w, rec);
      },
      inverse: function () { return []; },
      describe: function () { return 'Practised a send that goes badly'; }
    });
    if (C.UNDO_TABLE) {
      C.UNDO_TABLE['send/hold'] = ['hold', 'puts the send back as it was'];
      C.UNDO_TABLE['golive/practice'] = ['setting', 'only records a practice send'];
    }
  }
  define();

  /* ======================= the next send: exactly who would get it ======================= */
  // -> { campaign, name, startTick, status, rows: [{channel, label, sendable, audience}], total } or null. Reads the same "who gets this" funnel the campaign page shows.
  G.nextSend = function (w) {
    var list = (w.campaigns && w.campaigns.order ? w.campaigns.order : []).map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) { return c && !c.program && (c.status === 'scheduled' || c.status === 'live'); });
    list.sort(function (a, b) { return ((a.status === 'live' ? 0 : 1) - (b.status === 'live' ? 0 : 1)) || (a.startTick - b.startTick) || (a.id < b.id ? -1 : 1); });
    var c = list[0]; if (!c) return null;
    var rows = [];
    (c.channels || []).forEach(function (ch) {
      if (ch !== 'email' && ch !== 'sms') return;
      var f = null; try { f = MC.eligibility && MC.eligibility.funnel(w, { campaignId: c.id, channel: ch }); } catch (e) { f = null; }
      if (f && f.ok) rows.push({ channel: ch, label: f.channelLabel || chWord(ch), sendable: f.sendable, audience: f.audience });
    });
    if (rows.some(function (r) { return r.sendable > 0; })) rows = rows.filter(function (r) { return r.sendable > 0; });   // a channel nobody can be reached on is not worth a line
    var seg = c.segmentId && w.segments && w.segments.byId[c.segmentId];
    return { campaign: c.id, name: c.name, status: c.status, startTick: c.startTick, audienceName: seg ? seg.name : null, rows: rows, total: rows.reduce(function (n, r) { return n + r.sendable; }, 0) };
  };
  // One plain sentence for the decision: who gets the next send once sending is live.
  G.nextSentence = function (w, sample) {
    var n = G.nextSend(w);
    if (!n) return 'Nothing is scheduled yet. When you schedule a campaign, it goes to the people in its audience who agreed to hear from you, and to nobody else.';
    var who = n.rows.length ? n.rows.map(function (r) { return plural(r.sendable, 'person', 'people') + ' by ' + r.label; }).join(' and ') : 'its audience';
    return 'The next send is “' + n.name + '”' + (n.audienceName ? ' to ' + n.audienceName : '') + ': ' + who + ', everyone who agreed to hear from you and is not suppressed. Nobody else.';
  };

  /* ======================= text messages: the same walk, for SMS ======================= */
  // How many people agreed to get texts and have not stopped them (the same consent and unsubscribe bits the funnel uses). Pure, from the world.
  G.smsConsent = function (w) {
    var P = w && w.profiles, bit = MC.CH && MC.CH.BIT && MC.CH.BIT.sms, n = 0;
    if (!P || !bit) return { people: 0, total: 0 };
    for (var i = 0; i < P.n; i++) if ((P.consent[i] & bit) && !(P.unsub[i] & bit)) n++;
    return { people: n, total: P.n };
  };
  var KIND_WORDS = { tollfree: 'a toll-free number', longcode: 'a local number (10DLC)', shortcode: 'a short code', service: 'a Twilio messaging service', unknown: 'a sender number' };
  G.smsKindWords = function (kind) { return KIND_WORDS[kind] || KIND_WORDS.unknown; };
  // registration: { status: approved|pending|rejected|not_registered|unknown, detail } as the server read it from Twilio. Plain words, and whether it blocks going live.
  G.smsRegistration = function (reg, kind) {
    var st = reg && reg.status || 'unknown', what = kind === 'tollfree' ? 'Toll-free verification' : (kind === 'longcode' || kind === 'service' ? '10DLC registration' : 'Registration');
    var blocks = st === 'pending' || st === 'rejected' || st === 'not_registered';
    var word = st === 'approved' ? what + ' is approved. Carriers will deliver your texts.'
      : st === 'pending' ? what + ' is not finished yet. Until carriers approve it, they may block your texts.'
      : st === 'rejected' ? what + ' was rejected' + (reg && reg.detail ? ': ' + reg.detail : '.') + ' Fix it in Twilio before sending.'
      : st === 'not_registered' ? what + ' has not been submitted. US carriers block texts from an unregistered number.'
      : 'I could not read the registration from Twilio. Check it in the Twilio console before you go live.';
    var who = kind === 'tollfree' ? 'Your toll-free number' : kind === 'longcode' ? 'Your local number' : kind === 'shortcode' ? 'Your short code' : kind === 'service' ? 'Your messaging service' : 'Your number';
    var label = st === 'approved' ? who + ' is approved by carriers' : st === 'pending' ? who + ' is waiting for carrier approval' : st === 'rejected' ? 'Carriers rejected ' + who.charAt(0).toLowerCase() + who.slice(1)
      : st === 'not_registered' ? who + ' is not registered with carriers' : 'Twilio is connected, but I could not read the registration';
    return { status: st, blocks: blocks, text: word, label: label, chip: ({ approved: 'Approved', pending: 'In review', rejected: 'Rejected', not_registered: 'Not registered' })[st] || 'Not checked' };
  };
  G.STOP_WORDS = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT'];

  /* ======================= the moments ======================= */
  function M() { return MC.moments; }
  function T() { return MC.threads; }
  var sayKey = {};
  // Claude-first wording (Haiku): the rules turn is logged and shown at once; when Claude is connected it rewrites the sentence from the same facts and the result is logged
  // (thread/result). Numbers must match the facts or the rules text stays. Never called on replay: only right after the turn was spoken.
  function worded(sp, facts) {
    try { if (sp && sp.ok && MC.pageAgents && MC.pageAgents.polish && T().claudeOn()) MC.pageAgents.polish(sp.threadId, sp.turnId, { facts: facts }); } catch (e) { report(e); }
    return sp;
  }
  G.worded = worded;
  // The inbox thread for one send's safety stop.
  G.sendInfo = function (rec, w) { return M().itemInfo('send-health:' + rec.ref, 'a paused send: ' + nameOf(w || world(), rec), 'steward'); };
  function reasonOf(w, rec, a) {
    var name = nameOf(w, rec), how = a.kind === 'complaint' ? plural(a.n, 'complaint') + ' on ' + num(a.of) + ' sent (' + pctText(a.rate) + ', over the ' + pctText(a.limit) + ' limit)'
      : num(a.n) + ' of ' + num(a.of) + ' bounced (' + pctText(a.rate) + ', over the ' + pctText(a.limit) + ' limit)';
    return { name: name, how: how };
  }
  // send-health: a send crossed a limit. The steward pauses its remaining batches (logged, undoable) and tells you in the inbox. Once per send.
  function defineMoments() {
    if (!M() || !M().define || G._momentsDefined) return;
    G._momentsDefined = true;
    // The campaign launch pane: right after the pre-flight turn, the steward says what is left before this campaign can reach people.
    if (M().subscribe) M().subscribe(function (m) {
      try { if (m && m.id === 'preflight') { var th = T().get(world(), m.threadId); if (th && th.object && th.object.kind === 'campaign') G.launchTurn(th.object.id); } } catch (e) { report(e); }
    });
    M().define('send-health', function (info, args) {
      args = args || {};
      var w = world(), g = slice(w), rec = g.sends[args.ref], a = rec ? G.assess(rec) : { kind: null };
      if (!rec || !a.kind || g.handled[rec.ref] || sayKey[rec.ref]) return { ok: true, shown: false, reason: 'nothing' };
      sayKey[rec.ref] = true;
      var why = reasonOf(w, rec, a), act = { type: 'send/hold', payload: { ref: rec.ref, campaignId: rec.c, channel: rec.ch, held: true, reason: cap(why.how, 150) } }, inv = [];
      try { inv = MC.catalog.inverse(w, act) || []; } catch (e) { inv = []; }
      var r = MC.store.dispatch(act);
      if (!r || !r.ok) { delete sayKey[rec.ref]; return { ok: false, shown: false, reason: (r && r.error) || 'failed' }; }
      var undo = inv[0] ? { type: inv[0].type, payload: inv[0].payload } : { type: 'send/hold', payload: { ref: rec.ref, held: false } };
      var text = 'I paused “' + why.name + '” (' + chWord(rec.ch) + '): ' + why.how + '. The rest of it stays held until you decide.';
      var res = T().clean({ text: text, steps: ['Read the delivery results for the send', a.kind === 'complaint' ? 'Compared complaints with the 0.1% line' : 'Compared bounces with the 2% line', 'Paused the batches that had not gone yet'],
        parts: [{ type: 'did', title: 'Done by the Data & Deliverability Steward, with Undo', items: [{ text: 'Paused the rest of “' + why.name + '” (' + chWord(rec.ch) + ').', agentId: 'steward', undo: undo }] },
          { type: 'options', title: 'Resume it, or leave it held?', options: [{ label: 'Resume sending', act: { type: 'send/hold', payload: { ref: rec.ref, held: false } } }, { label: 'Why did you stop it?', reply: 'Why did you stop it?' }], undo: 'Nothing already delivered can be recalled.' },
          { type: 'link', label: 'Open deliverability', route: 'settings', focus: 'deliverability' }] });
      var i = G.sendInfo(rec, world()), sp = T().speak(i, 'steward', res, { id: 'send-health', why: 'Bounces or complaints on this send crossed the limit, and more mail would hurt your sender reputation.', uninvited: true });
      worded(sp, ['The send is paused and nothing already delivered can be recalled.']);
      return sp.ok ? { ok: true, shown: true, threadId: sp.threadId, turnId: sp.turnId } : { ok: false, shown: false, reason: sp.error };
    });
  }
  // The watcher: when the numbers change, look at every send that has not been dealt with. Runs after a store change, so it never blocks one.
  var lastV = -1, busy = false;
  G.check = function () {
    var w = world(); if (!w || busy) return [];
    var g = slice(w); if (g.v === lastV) return [];
    lastV = g.v; busy = true;
    var out = [];
    try { G.flagged(w).forEach(function (rec) { out.push(M().fire('send-health', G.sendInfo(rec, w), { ref: rec.ref })); }); }
    catch (e) { report(e); } finally { busy = false; }
    return out;
  };
  G.start = function () {
    if (G._started || !MC.store || !MC.store.subscribe) return false;
    G._started = true; defineMoments();
    MC.store.subscribe(function () { try { G.check(); } catch (e) { report(e); } });
    return true;
  };

  /* ---- go live: the steward's turns ---- */
  G.settingsInfo = function () { return { route: 'settings', object: { kind: 'sending', id: 'golive' }, part: 'sending', label: 'going live', roleId: 'steward', builder: null, ctx: { roleId: 'steward' } }; };
  // The first turn: one plain sentence and the checklist. Sample or real, the same sentence shape.
  G.intro = function (w) {
    var real = !!(w && w.meta && w.meta.real), live = real && w.meta.real.sendMode === 'live';
    var text = real ? (live ? 'Sending is live. I watch every send, and I pause one if it bounces or draws complaints.'
      : 'Nothing has gone to a customer yet. Here is what is left before the first real email.')
      : 'This walk-through shows how I take the first email live. Nothing here is sent from the sample workspace.';
    return { text: text, steps: ['Read your connections and sending domain', 'Listed what is left before the first send'], parts: [{ type: 'golive', mode: 'settings' }] };
  };
  // A decision turn once the checklist is done: who exactly would get the next send. The approval is yours; only an owner can switch sending to live.
  G.decisionResult = function (w) {
    var real = !!(w && w.meta && w.meta.real), sentence = G.nextSentence(w);
    return { text: real ? 'Ready to go live? ' + sentence : 'In your own workspace I would ask you this now. ' + sentence,
      steps: ['Checked the sender, the domain and your test addresses', 'Counted who would get the next send'], parts: [{ type: 'golivedec', mode: real ? 'real' : 'sample' }] };
  };
  G.speakDecision = function (info) {
    var w = world(), res = T().clean(G.decisionResult(w));
    return worded(T().speak(info || G.settingsInfo(), 'steward', res, { id: 'go-live', why: 'Everything on the checklist is done.', uninvited: false }), ['Only an owner can switch sending to live.']);
  };
  // The launch pane: after the pre-flight turn, the steward says what is left before this campaign can reach people.
  G.launchTurn = function (campaignId) {
    var w = world(), c = w && w.campaigns && w.campaigns.byId[campaignId]; if (!c) return { ok: true, shown: false, reason: 'nothing' };
    var real = !!(w.meta && w.meta.real), live = real && w.meta.real.sendMode === 'live';
    if (live) return { ok: true, shown: false, reason: 'live' };
    var info = M().launchInfo(c), key = T().key(info), th = T().byKey(w, key);
    if (th && th.turns.some(function (t) { return t.moment && t.moment.id === 'go-live'; })) return { ok: true, shown: false, reason: 'already' };
    var text = real ? '“' + cap(c.name, 50) + '” is set up, but this workspace is still in test sending: it would reach only your test addresses. Here is what is left.'
      : 'In your own workspace I would also walk you through going live for “' + cap(c.name, 50) + '”. This is how.';
    var res = T().clean({ text: text, steps: ['Read the sender, the domain and the test addresses'], parts: [{ type: 'golive', mode: 'launch', campaignId: c.id }] });
    return worded(T().speak(info, 'steward', res, { id: 'go-live', why: 'You are about to schedule a campaign.', uninvited: false }), ['The checklist below lists what is left.']);
  };

  /* ======================= data side of the parts ======================= */
  function installParts() {
    var TP = MC.threads && MC.threads.parts; if (!TP || TP.golive) return;
    TP.golive = function (p) { return { type: 'golive', mode: p.mode === 'launch' ? 'launch' : 'settings', campaignId: str(p.campaignId).slice(0, 40) || undefined }; };
    TP.golivedec = function (p) { return { type: 'golivedec', mode: p.mode === 'real' ? 'real' : 'sample' }; };
  }
  installParts();

  /* ======================= replies: the steward in these threads ======================= */
  function registerSkills() {
    var A = MC.ask; if (!A || !A.skill || G._skills) return; G._skills = true;
    A.skill('steward', { id: 'golive-reply', label: 'Walk you through going live', claude: false,
      match: function (t, ctx) { return ctx && ctx.route === 'settings' && ctx.object && ctx.object.kind === 'sending' ? 0.99 : 0; },
      run: function (w, ctx) {
        var low = str(ctx.text).toLowerCase(), real = !!(w.meta && w.meta.real);
        if (/\b(who|next send|reach|recipients?)\b/.test(low)) return { kind: 'answer', text: G.nextSentence(w), steps: ['Read the next scheduled send', 'Counted the people who can be messaged'], parts: [] };
        if (/\b(why|dmarc|spf|dkim)\b/.test(low)) return { kind: 'answer', text: 'SPF and DKIM prove the mail really comes from you, and DMARC tells mailbox providers what to do when it does not. Without them, mail goes to spam or is refused, and that hurts every later send.', steps: ['Read what each record is for'], parts: [{ type: 'golive', mode: 'settings' }] };
        if (/\b(test|try|check)\b/.test(low)) return { kind: 'answer', text: real ? 'Use “Send me a test” on the checklist. It goes only to your test addresses.' : 'In your own workspace “Send me a test” goes only to your test addresses.', steps: ['Read the checklist'], parts: [{ type: 'golive', mode: 'settings' }] };
        return { kind: 'answer', text: real ? 'Here is what is left before the first real email.' : 'Here is the checklist, as it would look in your own workspace.', steps: ['Read the checklist'], parts: [{ type: 'golive', mode: 'settings' }] };
      } });
    A.skill('steward', { id: 'send-health-reply', label: 'Explain why a send was paused', claude: false,
      match: function (t, ctx) { return ctx && ctx.route === 'inbox' && ctx.object && ctx.object.kind === 'inbox' && /^send-health:/.test(str(ctx.object.id)) ? 0.99 : 0; },
      run: function (w, ctx) {
        var ref = str(ctx.object.id).slice('send-health:'.length), rec = slice(w).sends[ref];
        if (!rec) return { kind: 'answer', text: 'That send is gone.', steps: ['Looked for the send'], parts: [] };
        var a = G.assess(rec), r = G.rates(rec), isHeld = !!slice(w).held[ref];
        var text = 'Out of ' + num(rec.sent) + ' sent, ' + num(rec.bounced) + ' bounced (' + pctText(r.bounce) + ') and ' + num(rec.complained) + ' complained (' + pctText(r.complaint) + '). The lines are ' + pctText(G.LIMITS.bounce) + ' and ' + pctText(G.LIMITS.complaint) + '. Mailbox providers judge your sender reputation on these, and a bad send lowers where your later mail lands.';
        return { kind: 'answer', text: text, steps: ['Read the delivery results for the send'], parts: [{ type: 'options', title: isHeld ? 'It is held. Resume it?' : 'It is not held.', options: isHeld ? [{ label: 'Resume sending', act: { type: 'send/hold', payload: { ref: ref, held: false } } }] : [{ label: 'Pause it again', act: { type: 'send/hold', payload: { ref: ref, campaignId: rec.c, channel: rec.ch, held: true, reason: a.kind ? 'Over the limit' : 'Paused by you' } } }] }] };
      } });
  }
  registerSkills();

  /* ======================= the Home brief: one line ======================= */
  // The most recent real send that has results: "Your first real send" while it is the only one, otherwise "Latest send". Sample practice sends are labelled.
  G.briefPart = function (w) {
    var list = G.sends(w).filter(function (r) { return !r.test && r.delivered > 0; }); if (!list.length) return null;
    var rec = list[0], firstOnly = G.sends(w).filter(function (r) { return !r.test; }).length === 1, name = nameOf(w, rec);
    return { type: 'metric', label: (rec.practice ? 'Practice send' : (firstOnly ? 'Your first real send' : 'Latest send')) + ': ' + cap(name, 40) + ' (' + chWord(rec.ch) + ')', value: num(rec.delivered) + ' delivered',
      note: num(rec.opened) + ' opened, ' + num(rec.clicked) + ' clicked' + (rec.bounced ? ', ' + num(rec.bounced) + ' bounced' : '') };
  };

  /* ======================= the practice send (sample walk-through) ======================= */
  // Deterministic: 400 sent, 21 bounced (5.25%, over the 2% line). Targets the campaign that would send next, or the first email campaign.
  G.practice = function () {
    var w = world(); if (!w || (w.meta && w.meta.real)) return { ok: false, error: 'Practice sends are only for the sample workspace.' };
    var n = G.nextSend(w), cid = n ? n.campaign : null;
    if (!cid) { var ids = (w.campaigns.order || []).filter(function (id) { var c = w.campaigns.byId[id]; return c && (c.channels || []).indexOf('email') >= 0; }); cid = ids[0]; }
    if (!cid) return { ok: false, error: 'There is no email campaign to practise with.' };
    return MC.store.dispatch({ type: 'golive/practice', payload: { ref: 'practice-1', campaignId: cid, channel: 'email', counts: { sent: 400, delivered: 379, opened: 131, clicked: 24, bounced: 21, complained: 0 } } });
  };

  G.start();
  if (!G._started && typeof window.addEventListener === 'function') window.addEventListener('load', function () { try { G.start(); } catch (e) { report(e); } });
})();
