/* Marketing Cloud - MC.deliverability: one verdict on whether email is landing, and the next thing to do (Phase 7, lane N5).
   Signals are what mailbox providers report (Google Postmaster Tools, Yahoo Sender Hub, or your sending provider): spam-complaint rate, bounce rate.
   The sample world does not model complaints, so there are none until someone enters them; nothing here is invented. Targets follow Google's
   sender guidance: complaints under 0.1%, never 0.3% or more (check it at https://support.google.com/a/answer/14229414 before quoting it).
   world.deliverability = { ver, signals: { spamRate, bounceRate, source, asOf }, warmup: { on, startDay, startVol }, throttle: { dailyCap, reason, tick } | null }
     deliverability/signals  {spamRate, bounceRate?, source}   what the provider shows (rates are 0 to 1)
     deliverability/warmup   {on, startVol?}                   a new domain starts small and grows ~40% a day to full volume
     deliverability/throttle {dailyCap|null, reason}           a daily cap on email for the whole workspace (agents may propose it; it is reviewed)
   The send path (sim.js) holds email once the day's cap is used; held people go the next day. Pure functions of the world. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var D = MC.deliverability = MC.deliverability || {};

  D.TARGET = 0.001; D.LIMIT = 0.003; D.BOUNCE_LIMIT = 0.02; D.GROWTH = 1.4; D.FULL = 50000;
  function isNum(x) { return typeof x === 'number' && isFinite(x); }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function pctText(x) { return (Math.round(x * 10000) / 100) + '%'; }
  function slice(w) { return (w && w.deliverability) || { ver: 0, signals: null, warmup: { on: false }, throttle: null }; }
  D.state = slice;
  D.pct = pctText;

  // Email sent per day over the last `days` complete days (all campaigns).
  D.dailyEmail = function (w, days) {
    var f = MC.F, today = Math.floor(w.meta.tick / 24), out = [];
    if (!f || !w.metrics || !w.metrics.days) return out;
    w.metrics.days.forEach(function (e) {
      if (e.day >= today || e.day < today - days) return;
      var n = 0;
      Object.keys(e.c || {}).forEach(function (cid) { var x = e.c[cid] && e.c[cid].ch && e.c[cid].ch.email; if (x) n += x[f.SENT]; });
      out.push({ day: e.day, sent: n });
    });
    return out;
  };
  D.avgDaily = function (w) {
    var d = D.dailyEmail(w, 7).filter(function (x) { return x.sent > 0; });
    return d.length ? Math.round(d.reduce(function (a, x) { return a + x.sent; }, 0) / d.length) : 0;
  };
  // The warm-up plan: start small, grow, until the full volume. Returns [{ day, cap }] for the first `n` days.
  D.warmupPlan = function (startVol, n, target) {
    var out = [], v = startVol || 200, full = target || D.FULL;
    for (var i = 0; i < (n || 14); i++) { out.push({ day: i + 1, cap: Math.min(full, Math.round(v)) }); v *= D.GROWTH; }
    return out;
  };
  // Today's email cap for the whole workspace, or null for none. The stricter of the warm-up plan and a throttle.
  D.capToday = function (w, day) {
    var s = slice(w), cap = null;
    if (s.warmup && s.warmup.on) {
      var k = Math.max(0, day - (isNum(s.warmup.startDay) ? s.warmup.startDay : day));
      cap = D.warmupPlan(s.warmup.startVol, k + 1)[k].cap;
    }
    if (s.throttle && isNum(s.throttle.dailyCap)) cap = cap === null ? s.throttle.dailyCap : Math.min(cap, s.throttle.dailyCap);
    return cap;
  };
  // The send path calls this for each email it is about to send: true while today's cap has room (and counts it).
  D.take = function (w, day) {
    var cap = D.capToday(w, day);
    if (cap === null) return true;
    var c = w._dvSent;
    if (!c || c.day !== day) c = w._dvSent = { day: day, n: 0 };
    if (c.n >= cap) return false;
    c.n++; return true;
  };
  D.sentToday = function (w, day) { var c = w._dvSent; return c && c.day === day ? c.n : 0; };

  // authStatus: { spf, dkim, dmarc } each true | false | null (unknown), from the sending provider (Settings → sending domains) or entered.
  // Returns { word: 'Healthy'|'At risk'|'Stop sending', tone: 'good'|'warn'|'crit', reason, next, rows: [...] }.
  D.verdict = function (w, auth) {
    var s = slice(w), sg = s.signals, rows = [], word = 'Healthy', tone = 'good', reason = '', next = '';
    function worse(newWord, newTone, why, fix) {
      var rank = { good: 0, warn: 1, crit: 2 };
      if (rank[newTone] > rank[tone] || !reason) { word = newWord; tone = newTone; reason = why; next = fix; }
    }
    if (sg && isNum(sg.spamRate)) {
      var lvl = sg.spamRate >= D.LIMIT ? 'crit' : sg.spamRate >= D.TARGET ? 'warn' : 'good';
      rows.push({ id: 'complaints', label: 'Spam complaints', value: pctText(sg.spamRate), status: lvl, note: 'Target under ' + pctText(D.TARGET) + ', never ' + pctText(D.LIMIT) + ' or more.' });
      if (lvl === 'crit') worse('Stop sending', 'crit', 'Spam complaints are at ' + pctText(sg.spamRate) + ', past the ' + pctText(D.LIMIT) + ' limit mailbox providers act on.', 'Pause promotional email and send only to people who opened recently.');
      else if (lvl === 'warn') worse('At risk', 'warn', 'Spam complaints are at ' + pctText(sg.spamRate) + ', above the ' + pctText(D.TARGET) + ' target.', 'Slow down: cap daily email and send to your most engaged people first.');
    } else rows.push({ id: 'complaints', label: 'Spam complaints', value: 'Not entered', status: 'unknown', note: 'Enter the rate from Google Postmaster Tools or your sending provider.' });
    if (sg && isNum(sg.bounceRate)) {
      var bl = sg.bounceRate >= D.BOUNCE_LIMIT ? 'warn' : 'good';
      rows.push({ id: 'bounces', label: 'Bounces', value: pctText(sg.bounceRate), status: bl, note: 'Keep under ' + pctText(D.BOUNCE_LIMIT) + '.' });
      if (bl === 'warn') worse('At risk', 'warn', 'Bounces are at ' + pctText(sg.bounceRate) + '.', 'Remove addresses that bounced and check how the list was collected.');
    }
    ['spf', 'dkim', 'dmarc'].forEach(function (k) {
      var v = auth ? auth[k] : null, label = k.toUpperCase();
      rows.push({ id: k, label: label, value: v === true ? 'Passing' : v === false ? 'Not set up' : 'Not checked', status: v === true ? 'good' : v === false ? 'warn' : 'unknown',
        note: k === 'spf' ? 'Says which servers may send as you.' : k === 'dkim' ? 'Signs each message so it can’t be altered.' : 'Tells providers what to do with mail that fails the other two.' });
      if (v === false) worse('At risk', 'warn', label + ' is not set up, so providers may treat your mail as suspect.', 'Add the ' + label + ' record for your sending domain (Settings → Compliance and sending → Sending domains).');
    });
    if (s.warmup && s.warmup.on) {
      var cap = D.capToday(w, Math.floor(w.meta.tick / 24));
      rows.push({ id: 'warmup', label: 'Warm-up', value: cap === null ? '–' : cap + ' emails today', status: 'good', note: 'Volume grows about 40% a day until full volume.' });
    }
    if (s.throttle && isNum(s.throttle.dailyCap)) rows.push({ id: 'throttle', label: 'Throttle', value: s.throttle.dailyCap + ' emails a day', status: 'warn', note: s.throttle.reason || 'Set by hand.' });
    if (tone === 'good') {
      reason = sg && isNum(sg.spamRate) ? 'Complaints are ' + pctText(sg.spamRate) + ', under the ' + pctText(D.TARGET) + ' target.' : 'No problems found. No complaint data has been entered yet.';
      next = sg && isNum(sg.spamRate) ? 'Nothing to do.' : 'Enter your spam-complaint rate so this page can warn you early.';
    }
    return { word: word, tone: tone, reason: reason, next: next, rows: rows };
  };
  // The throttle an agent would propose for the current signals (null when none is called for).
  D.proposeThrottle = function (w) {
    var s = slice(w), sg = s.signals;
    if (!sg || !isNum(sg.spamRate) || sg.spamRate < D.TARGET) return null;
    var avg = D.avgDaily(w), stop = sg.spamRate >= D.LIMIT, cap = Math.max(100, Math.round(avg * (stop ? 0.25 : 0.5)));
    if (s.throttle && isNum(s.throttle.dailyCap) && s.throttle.dailyCap <= cap) return null;   // already throttled at least this hard
    return { dailyCap: cap, avg: avg, severity: stop ? 'stop' : 'risk', avoided: Math.round(Math.max(0, avg - cap) * sg.spamRate * 3 * 10) / 10,
      reason: 'Spam complaints are ' + pctText(sg.spamRate) + (stop ? ', past the ' + pctText(D.LIMIT) + ' limit' : ', above the ' + pctText(D.TARGET) + ' target') + '. Sending ' + cap + ' emails a day, ' + (avg ? 'down from about ' + avg : 'to start') + ', gives the list time to recover.' };
  };

  function defineActions() {
    var C = MC.catalog;
    if (!C || !C.define || C.get('deliverability/signals')) return;
    function put(w, patch) { var cur = slice(w); w.deliverability = Object.assign({}, cur, patch, { ver: (cur.ver || 0) + 1 }); }
    C.define('deliverability/signals', {
      by: ['user'], label: 'Enter deliverability signals', entity: function () { return null; },
      validate: function (w, p) {
        if (!isNum(p.spamRate) || p.spamRate < 0 || p.spamRate > 1) return 'The spam-complaint rate is between 0 and 1 (0.25% is 0.0025).';
        if (p.bounceRate !== undefined && (!isNum(p.bounceRate) || p.bounceRate < 0 || p.bounceRate > 1)) return 'The bounce rate is between 0 and 1.';
        if (['postmaster', 'provider', 'manual'].indexOf(p.source) < 0) return 'Say where the numbers came from.';
        return null;
      },
      reduce: function (w, p, ctx) { put(w, { signals: { spamRate: p.spamRate, bounceRate: isNum(p.bounceRate) ? p.bounceRate : null, source: p.source, asOf: ctx.tick } }); },
      inverse: function (w) { var s = slice(w).signals; return s ? [{ type: 'deliverability/signals', payload: { spamRate: s.spamRate, bounceRate: s.bounceRate === null ? undefined : s.bounceRate, source: s.source } }] : []; },
      describe: function (w, p) { return 'You entered a spam-complaint rate of ' + pctText(p.spamRate); }
    });
    C.define('deliverability/warmup', {
      by: ['user'], label: 'Warm-up', entity: function () { return null; },
      validate: function (w, p) {
        if (typeof p.on !== 'boolean') return 'Warm-up is on or off.';
        if (p.startVol !== undefined && !(isNum(p.startVol) && p.startVol >= 50 && p.startVol <= 10000)) return 'Start with 50 to 10,000 emails a day.';
        return null;
      },
      reduce: function (w, p, ctx) { put(w, { warmup: p.on ? { on: true, startDay: Math.floor(ctx.tick / 24), startVol: p.startVol || 200 } : { on: false } }); },
      inverse: function (w) { var x = slice(w).warmup || { on: false }; return [{ type: 'deliverability/warmup', payload: { on: !!x.on, startVol: x.startVol } }]; },
      describe: function (w, p) { return p.on ? 'You started a domain warm-up' : 'You ended the domain warm-up'; }
    });
    C.define('deliverability/throttle', {
      by: ['user', 'agent:*'], label: 'Throttle email', entity: function () { return null; },
      validate: function (w, p) {
        if (p.dailyCap !== null && !(isNum(p.dailyCap) && Math.floor(p.dailyCap) === p.dailyCap && p.dailyCap >= 50 && p.dailyCap <= 1000000)) return 'The daily cap is a whole number from 50 up, or none.';
        if (p.reason !== undefined && typeof p.reason !== 'string') return 'The reason is text.';
        return null;
      },
      reduce: function (w, p, ctx) { put(w, { throttle: p.dailyCap === null ? null : { dailyCap: p.dailyCap, reason: (p.reason || '').slice(0, 240), tick: ctx.tick } }); },
      inverse: function (w) { var t = slice(w).throttle; return [{ type: 'deliverability/throttle', payload: { dailyCap: t ? t.dailyCap : null, reason: t ? t.reason : '' } }]; },
      describe: function (w, p) { return p.dailyCap === null ? 'You lifted the email throttle' : 'Email is capped at ' + p.dailyCap + ' a day'; }
    });
  }
  defineActions();
})();
