/* Marketing Cloud - MC.consent: the consent ledger and preference choices (Phase 7, lane N5, F16).
   Consent is a record, not a checkbox: per person, channel and purpose, with the source and the proof, and every change is a logged action.
   world.consent = { ver, log: [{ id, person, channel, purpose, state, source, proof, tick, by }], prefs: { personId: { topics: {id: bool}, freq: {channel: 'all'|'weekly'|'monthly'} } },
                     settings: { doubleOptIn, topics: [{ id, label }] } }
   The columns P.consent / P.unsub stay the one thing every send reads; consent/record writes them AND appends the ledger entry, so what the
   send path checks always has a record behind it. People who have no entry (imported with the customer list) show as "on file" with the
   source "Imported with the customer list" until someone records proof.
     consent/record  {idx, channel, state: 'granted'|'withdrawn'|'none', source, proof}   source: manual | import | preference_centre | one_click | body_link | double_opt_in | undo
     consent/prefs   {idx, topics?: {id: bool}, freq?: {channel: 'all'|'weekly'|'monthly'}}
     consent/settings {patch: {doubleOptIn?, topics?}}
   Preferences apply at send time (sim.js): a topic switched off skips marketing messages of that topic; a frequency of weekly or monthly allows one message
   per channel in that window. Transactional messages are never held back by preferences. Pure functions of the world. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var CS = MC.consent = MC.consent || {};

  var CHANNELS = ['email', 'sms', 'push'], SOURCES = ['manual', 'import', 'preference_centre', 'one_click', 'body_link', 'double_opt_in', 'sms_stop', 'undo', 'form' /* P8-C */];
  var STATES = ['granted', 'withdrawn', 'none'], MAX_LOG = 5000, FREQ = { all: 0, weekly: 168, monthly: 720 };
  CS.CHANNELS = CHANNELS; CS.SOURCES = SOURCES;
  CS.SOURCE_TEXT = { manual: 'Edited by hand', import: 'Imported with proof', preference_centre: 'Preference page', one_click: 'One-click unsubscribe', body_link: 'Unsubscribe link in a message',
    double_opt_in: 'Confirmed by email', sms_stop: 'Replied STOP', form: 'Signed up on a form' /* P8-C */, undo: 'Change reversed', onfile: 'Imported with the customer list' };
  CS.DEFAULT_TOPICS = [{ id: 'offers', label: 'Offers and sales' }, { id: 'new', label: 'New arrivals' }, { id: 'stories', label: 'Stories and guides' }];
  CS.FREQ = [{ id: 'all', label: 'Every message' }, { id: 'weekly', label: 'At most one a week' }, { id: 'monthly', label: 'At most one a month' }];

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function sliceOf(w) { return (w && w.consent) || { ver: 0, log: [], prefs: {}, settings: {} }; }
  CS.settings = function (w) {
    var s = sliceOf(w).settings || {};
    return { doubleOptIn: !!s.doubleOptIn, topics: Array.isArray(s.topics) && s.topics.length ? s.topics : CS.DEFAULT_TOPICS };
  };
  function stateOf(P, i, ch) {
    var bit = MC.CH.BIT[ch];
    if (!(P.consent[i] & bit)) return 'none';
    return (P.unsub[i] & bit) ? 'withdrawn' : 'granted';
  }
  CS.stateOf = function (w, i, ch) { return stateOf(w.profiles, i, ch); };
  // The newest ledger entry for a person and channel at or before `tick` (default: now), or null.
  CS.entryFor = function (w, i, ch, tick) {
    var log = sliceOf(w).log, id = w.profiles.id[i], lim = tick === undefined ? Infinity : tick;
    for (var k = log.length - 1; k >= 0; k--) if (log[k].person === id && log[k].channel === ch && log[k].tick <= lim) return log[k];
    return null;
  };
  // The consent record behind a person's channel right now (or at `tick`): the ledger entry, else "on file" from the import.
  CS.recordFor = function (w, i, ch, tick) {
    var st = stateOf(w.profiles, i, ch), e = CS.entryFor(w, i, ch, tick);
    if (e) return { state: e.state, source: e.source, sourceText: CS.SOURCE_TEXT[e.source] || e.source, proof: e.proof, tick: e.tick, by: e.by || null, basis: 'ledger', purpose: e.purpose };
    return { state: st, source: 'onfile', sourceText: CS.SOURCE_TEXT.onfile, proof: st === 'none' ? 'No consent on file.' : 'Consent flag from the customer list. No separate proof recorded.', tick: null, by: null, basis: 'on-file', purpose: 'marketing' };
  };
  // Every ledger entry for one person, newest first.
  CS.history = function (w, i) {
    var log = sliceOf(w).log, id = w.profiles.id[i], out = [];
    for (var k = log.length - 1; k >= 0; k--) if (log[k].person === id) out.push(log[k]);
    return out;
  };
  // Who can be messaged on a channel, and how many of them have a recorded proof (the rest rest on the customer list's flag).
  CS.coverage = function (w) {
    var P = w.profiles, out = {}, log = sliceOf(w).log, proven = {};
    log.forEach(function (e) { proven[e.person + '|' + e.channel] = e.state; });
    CHANNELS.forEach(function (ch) {
      var n = 0, withProof = 0, bit = MC.CH.BIT[ch];
      for (var i = 0; i < P.n; i++) {
        if (!((P.consent[i] & bit) && !(P.unsub[i] & bit))) continue;
        n++; if (proven[P.id[i] + '|' + ch] === 'granted') withProof++;
      }
      out[ch] = { consented: n, withProof: withProof, onFileOnly: n - withProof };
    });
    return out;
  };
  // A send, traced to its consent record: the person's own consent state at the moment of the send.
  CS.traceSend = function (w, i, ch, tick) { return CS.recordFor(w, i, ch, tick); };

  /* ---------------- preferences at send time ---------------- */
  CS.prefsMap = function (w) { var p = sliceOf(w).prefs; return p && Object.keys(p).length ? p : null; };
  // The topic a campaign speaks about: its own, else offers for marketing; lifecycle and transactional messages have none.
  CS.topicOf = function (c, cls) { return (c && c.topic) || (cls === 'marketing' ? 'offers' : null); };
  // True when the person's choices hold this message back: a topic they switched off, or a frequency they asked for. `ctx` is the cap context.
  CS.holds = function (prefs, P, i, t, ci, ch, cls, topic, ctx) {
    if (!prefs || cls === 'transactional') return false;
    var pf = prefs[P.id[i]];
    if (!pf) return false;
    if (topic && pf.topics && pf.topics[topic] === false) return true;
    var f = pf.freq && pf.freq[ch];
    if (f && FREQ[f]) {
      var r = { chIdx: ci, type: 'any', max: 1, hours: FREQ[f] };
      return !!MC.guardrails.ruleHit(ctx, [r], P, i, t, ci);
    }
    return false;
  };

  // P8-C: a form submit records consent through the same ledger a person's own edit would (the proof is the wording they saw). Used by forms/submit.
  CS.applyRecord = function (w, i, ch, state, source, proof, tick, by) {
    var P = w.profiles, bit = MC.CH.BIT[ch], cur = sliceOf(w), log = cur.log.slice();
    if (state === 'granted') { P.consent[i] |= bit; P.unsub[i] &= ~bit; }
    else if (state === 'withdrawn') { P.consent[i] |= bit; P.unsub[i] |= bit; }
    else { P.consent[i] &= ~bit; P.unsub[i] &= ~bit; }
    log.push({ id: 'c' + ((cur.ver || 0) + 1), person: P.id[i], channel: ch, purpose: 'marketing', state: state, source: source, proof: String(proof || '').slice(0, 300) || CS.SOURCE_TEXT[source], tick: tick, by: by || null });
    if (log.length > MAX_LOG) log = log.slice(log.length - MAX_LOG);
    w.consent = Object.assign({}, cur, { log: log, ver: (cur.ver || 0) + 1 });
    if (MC.util && MC.util.bump) MC.util.bump(w, 'profiles');
  };

  /* ---------------- actions ---------------- */
  function defineActions() {
    var C = MC.catalog;
    if (!C || !C.define || C.get('consent/record')) return;
    function idxErr(w, p) {
      var n = w.profiles ? w.profiles.n : 0;
      if (!(typeof p.idx === 'number' && Math.floor(p.idx) === p.idx && p.idx >= 0 && p.idx < n)) return 'Pick a person who is in this workspace.';
      return null;
    }
    function grow(w, patch) {
      var cur = sliceOf(w);
      w.consent = Object.assign({}, cur, patch, { ver: (cur.ver || 0) + 1 });
    }
    C.define('consent/record', {
      by: ['user'], label: 'Record consent',
      entity: function () { return null; },
      validate: function (w, p, ctx) {
        var e = idxErr(w, p); if (e) return e;
        if (CHANNELS.indexOf(p.channel) < 0) return 'Consent is per channel: email, SMS or push.';
        if (STATES.indexOf(p.state) < 0) return 'Say whether consent is granted, withdrawn or cleared.';
        if (SOURCES.indexOf(p.source) < 0) return 'Say where this came from.';
        var needProof = p.source === 'manual' || p.source === 'import';
        if (needProof && !(typeof p.proof === 'string' && p.proof.trim().length >= 5)) return 'A manual change needs proof: say how you know (for example “signed up on the counter, form 214”).';
        if (p.proof !== undefined && typeof p.proof !== 'string') return 'Proof is text.';
        if (typeof p.proof === 'string' && p.proof.length > 300) return 'Proof is limited to 300 characters.';
        return null;
      },
      reduce: function (w, p, ctx) {
        var P = w.profiles, i = p.idx, bit = MC.CH.BIT[p.channel], cur = sliceOf(w), log = cur.log.slice();
        if (p.state === 'granted') { P.consent[i] |= bit; P.unsub[i] &= ~bit; }
        else if (p.state === 'withdrawn') { P.consent[i] |= bit; P.unsub[i] |= bit; }
        else { P.consent[i] &= ~bit; P.unsub[i] &= ~bit; }
        log.push({ id: 'c' + ((cur.ver || 0) + 1), person: P.id[i], channel: p.channel, purpose: 'marketing', state: p.state, source: p.source, proof: (p.proof || '').trim() || CS.SOURCE_TEXT[p.source], tick: ctx.tick, by: ctx.by || null });
        if (log.length > MAX_LOG) log = log.slice(log.length - MAX_LOG);
        grow(w, { log: log });
        MC.util.bump(w, 'profiles');
      },
      inverse: function (w, p) {
        if (idxErr(w, p)) return [];
        return [{ type: 'consent/record', payload: { idx: p.idx, channel: p.channel, state: stateOf(w.profiles, p.idx, p.channel), source: 'undo', proof: 'Reversed an earlier change' } }];
      },
      describe: function (w, p) { return 'You recorded ' + (p.state === 'granted' ? 'consent' : p.state === 'withdrawn' ? 'a withdrawal of consent' : 'no consent') + ' for one person on ' + p.channel; }
    });
    C.define('consent/prefs', {
      by: ['user'], label: 'Save preferences',
      entity: function () { return null; },
      validate: function (w, p) {
        var e = idxErr(w, p); if (e) return e;
        if (p.topics === undefined && p.freq === undefined) return 'Nothing to change.';
        if (p.topics !== undefined) {
          if (!isObj(p.topics)) return 'Topics are on or off per topic.';
          var ids = CS.settings(w).topics.map(function (t) { return t.id; });
          for (var k in p.topics) if (ids.indexOf(k) < 0 || typeof p.topics[k] !== 'boolean') return 'Unknown topic ' + k + '.';
        }
        if (p.freq !== undefined) {
          if (!isObj(p.freq)) return 'Frequency is per channel.';
          for (var c in p.freq) if (CHANNELS.indexOf(c) < 0 || FREQ[p.freq[c]] === undefined) return 'Frequency is every message, weekly or monthly, per channel.';
        }
        return null;
      },
      reduce: function (w, p) {
        var cur = sliceOf(w), prefs = Object.assign({}, cur.prefs), id = w.profiles.id[p.idx], was = prefs[id] || {};
        prefs[id] = { topics: Object.assign({}, was.topics, p.topics), freq: Object.assign({}, was.freq, p.freq) };
        grow(w, { prefs: prefs });
      },
      inverse: function (w, p) {
        var was = sliceOf(w).prefs[w.profiles.id[p.idx]] || {}, back = { idx: p.idx };
        if (p.topics) { back.topics = {}; Object.keys(p.topics).forEach(function (k) { back.topics[k] = !(was.topics && was.topics[k] === false); }); }
        if (p.freq) { back.freq = {}; Object.keys(p.freq).forEach(function (k) { back.freq[k] = (was.freq && was.freq[k]) || 'all'; }); }
        return [{ type: 'consent/prefs', payload: back }];
      },
      describe: function () { return 'You saved one person’s message preferences'; }
    });
    C.define('consent/settings', {
      by: ['user'], label: 'Consent settings',
      entity: function () { return null; },
      validate: function (w, p) {
        var d = p && p.patch;
        if (!isObj(d) || !Object.keys(d).length) return 'Nothing to change.';
        for (var k in d) {
          if (k === 'doubleOptIn') { if (typeof d[k] !== 'boolean') return 'Double opt-in is on or off.'; }
          else if (k === 'topics') {
            if (!Array.isArray(d.topics) || !d.topics.length || d.topics.length > 12) return 'Keep between 1 and 12 topics.';
            for (var q = 0; q < d.topics.length; q++) if (!d.topics[q] || !/^[a-z][a-z0-9_]{0,23}$/.test(d.topics[q].id) || typeof d.topics[q].label !== 'string' || !d.topics[q].label.trim()) return 'Each topic needs a short id and a label.';
          } else return 'Unknown setting ' + k + '.';
        }
        return null;
      },
      reduce: function (w, p) { grow(w, { settings: Object.assign({}, sliceOf(w).settings, JSON.parse(JSON.stringify(p.patch))) }); },
      inverse: function (w, p) {
        var s = CS.settings(w), back = {};
        Object.keys(p.patch).forEach(function (k) { back[k] = s[k]; });
        return [{ type: 'consent/settings', payload: { patch: back } }];
      },
      describe: function (w, p) { return 'You changed consent settings' + (p.patch.doubleOptIn !== undefined ? (p.patch.doubleOptIn ? ': double opt-in on' : ': double opt-in off') : ''); }
    });
  }
  defineActions();
})();
