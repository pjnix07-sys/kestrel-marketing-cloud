/* Marketing Cloud - MC.api: the client for the real-workspace backend (docs/BACKEND.md), and the workspace list.
   The sample workspace (Fernway) never touches this file's network code; it is the default and needs no backend.

   Workspaces (this browser only): the list lives in localStorage 'mc.workspaces.v1' as [{id, name, created}]; each owner/editor/
   viewer token lives under 'mc.ws.<id>.token' and nowhere else (never logged, never in a URL, never shown again). The active workspace
   id is 'sample' or a listed id; it is mirrored into MC.uiStore as `workspace` so views can subscribe with MC.hooks.useUi.

   Requests: MC.api.request(method, path, opts) always resolves {ok, status, data, error}. MC.api.get/post/patch/del(path, ...) resolve
   the parsed JSON and throw an Error (with .status and .data) on failure, for use with await/try. Base URL: MC.config.apiBase (default the
   Render service). The first request to a sleeping free-plan server can take about a minute: `MC.api.waking()` is true while a request has
   been outstanding for more than 3 seconds, and MC.api.subscribe(fn) tells views to re-render. Nothing here retries a write. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var cfg = MC.config = MC.config || MC.CONFIG || {};
  if (!MC.CONFIG) MC.CONFIG = cfg;
  if (!cfg.apiBase) cfg.apiBase = 'https://kestrel-marketing-cloud.onrender.com';

  var LIST_KEY = 'mc.workspaces.v1', ACTIVE_KEY = 'mc.ws.active', SAMPLE = 'sample';
  var WAKE_AFTER_MS = 3000, COLD_TIMEOUT_MS = 70000, WARM_TIMEOUT_MS = 25000;
  var A = MC.api = MC.api || {};

  function ls() { try { return window.localStorage || null; } catch (e) { return null; } }
  function readJson(k, d) { try { var s = ls() && ls().getItem(k); return s ? JSON.parse(s) : d; } catch (e) { return d; } }
  function write(k, v) { try { if (ls()) ls().setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }
  function drop(k) { try { if (ls()) ls().removeItem(k); } catch (e) { /* ignore */ } }

  /* ---------------- state + subscribe ---------------- */
  var subs = [], inflight = 0, waking = false, wakeTimer = null, warm = false, lastError = null;
  function emit() { subs.slice().forEach(function (fn) { try { fn(); } catch (e) { if (window.console) console.error(e); } }); }
  A.subscribe = function (fn) { subs.push(fn); return function () { var i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); }; };
  A.waking = function () { return waking; };
  A.busy = function () { return inflight > 0; };
  A.lastError = function () { return lastError; };
  function begin() {
    inflight++;
    if (!wakeTimer && !warm) wakeTimer = setTimeout(function () { wakeTimer = null; if (inflight > 0) { waking = true; emit(); } }, WAKE_AFTER_MS);
  }
  function end(ok) {
    inflight = Math.max(0, inflight - 1);
    if (ok) warm = true;
    if (inflight === 0) { if (wakeTimer) { clearTimeout(wakeTimer); wakeTimer = null; } if (waking) { waking = false; emit(); } }
  }

  /* ---------------- workspaces ---------------- */
  A.SAMPLE = SAMPLE;
  A.base = function () { return String(cfg.apiBase || '').replace(/\/+$/, ''); };
  A.workspaces = function () {
    var l = readJson(LIST_KEY, []);
    return Array.isArray(l) ? l.filter(function (w) { return w && typeof w.id === 'string' && /^[0-9a-f-]{36}$/i.test(w.id); }) : [];
  };
  A.active = function () {
    var id = ls() && ls().getItem(ACTIVE_KEY);
    if (id && id !== SAMPLE && A.workspaces().some(function (w) { return w.id === id; }) && A.token(id)) return id;
    return SAMPLE;
  };
  A.isReal = function () { return A.active() !== SAMPLE; };
  A.activeWorkspace = function () {
    var id = A.active();
    if (id === SAMPLE) return { id: SAMPLE, kind: 'sample', name: 'Fernway Outfitters' };
    var w = A.workspaces().filter(function (x) { return x.id === id; })[0];
    return { id: id, kind: 'real', name: w ? w.name : 'Your workspace' };
  };
  A.token = function (id) { return (ls() && ls().getItem('mc.ws.' + id + '.token')) || null; };
  A.setActive = function (id) {
    var next = id && id !== SAMPLE && A.workspaces().some(function (w) { return w.id === id; }) && A.token(id) ? id : SAMPLE;
    write(ACTIVE_KEY, next);
    if (MC.uiStore && MC.uiStore.set) MC.uiStore.set({ workspace: next });
    emit();
    return next;
  };
  A.addWorkspace = function (w, token) {
    var list = A.workspaces().filter(function (x) { return x.id !== w.id; });
    list.push({ id: w.id, name: String(w.name || 'Your workspace').slice(0, 120), created: w.created || new Date().toISOString() });
    write(LIST_KEY, list);
    if (token) write('mc.ws.' + w.id + '.token', token);
    emit();
  };
  A.renameWorkspace = function (id, name) {
    write(LIST_KEY, A.workspaces().map(function (x) { return x.id === id ? { id: x.id, name: String(name).slice(0, 120), created: x.created } : x; }));
    emit();
  };
  // Forgets a workspace in this browser only (the data stays on the server; the token is dropped).
  A.forgetWorkspace = function (id) {
    write(LIST_KEY, A.workspaces().filter(function (x) { return x.id !== id; }));
    drop('mc.ws.' + id + '.token'); drop('mc.ws.' + id + '.brand'); drop('mc.ws.' + id + '.siteHost');
    if (ls() && ls().getItem(ACTIVE_KEY) === id) A.setActive(SAMPLE); else emit();
  };
  // Per-workspace browser-side extras (brand proposal the person accepted, interview progress).
  A.local = function (id, key, value) {
    var k = 'mc.ws.' + id + '.' + key;
    if (value === undefined) return readJson(k, null);
    if (value === null) drop(k); else write(k, value);
    return value;
  };

  /* ---------------- requests ---------------- */
  function qs(q) {
    if (!q) return '';
    var parts = Object.keys(q).filter(function (k) { return q[k] !== undefined && q[k] !== null && q[k] !== ''; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(q[k]); });
    return parts.length ? '?' + parts.join('&') : '';
  }
  function describe(status, data) {
    if (status === 401) return 'This browser no longer has access to that workspace.';
    if (data && typeof data.error === 'string' && status !== 404 && status < 500) return data.error;
    if (status === 403) return 'Your role can’t do that.';
    if (status === 404) return 'The backend doesn’t have that yet.';
    if (status === 413) return 'That is too large to send at once.';
    if (status === 429) return 'Too many requests. Wait a moment and try again.';
    if (status >= 500) return 'The backend had a problem. Try again in a moment.';
    return 'The request didn’t go through.';
  }
  // opts: {body, query, workspace (id; default active), noAuth, timeout (ms), signal}
  A.request = function (method, path, opts) {
    opts = opts || {};
    var ws = opts.workspace || A.active();
    var headers = { Accept: 'application/json' };
    if (!opts.noAuth) {
      var tok = ws && ws !== SAMPLE ? A.token(ws) : null;
      if (!tok) return Promise.resolve({ ok: false, status: 0, data: null, error: 'Open your workspace first.', code: 'no-workspace' });
      headers.Authorization = 'Bearer ' + tok;
    }
    var init = { method: method, headers: headers, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' };
    if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.body); }
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    if (ctl) init.signal = opts.signal || ctl.signal;
    var ms = opts.timeout || (warm ? WARM_TIMEOUT_MS : COLD_TIMEOUT_MS);
    var timedOut = false, timer = ctl ? setTimeout(function () { timedOut = true; ctl.abort(); }, ms) : null;
    begin();
    return fetch(A.base() + path + qs(opts.query), init).then(function (res) {
      return res.text().then(function (t) {
        var data = null;
        if (t) { try { data = JSON.parse(t); } catch (e) { data = { text: t.slice(0, 400) }; } }
        return { res: res, data: data };
      });
    }).then(function (r) {
      var ok = r.res.ok;
      lastError = ok ? null : describe(r.res.status, r.data);
      return { ok: ok, status: r.res.status, data: r.data, error: ok ? null : lastError, headers: r.res.headers };
    }, function (e) {
      lastError = timedOut ? 'The backend took too long to answer. It may be waking up; try again.' : 'Couldn’t reach the backend. Check your connection and try again.';
      return { ok: false, status: 0, data: null, error: lastError, code: timedOut ? 'timeout' : 'network' };
    }).then(function (out) { if (timer) clearTimeout(timer); end(out.ok); emit(); return out; });
  };
  function unwrap(p) {
    return p.then(function (r) {
      if (r.ok) return r.data;
      var e = new Error(r.error || 'The request didn’t go through.');
      e.status = r.status; e.data = r.data; e.code = r.code;
      throw e;
    });
  }
  A.get = function (path, query, opts) { return unwrap(A.request('GET', path, Object.assign({}, opts, { query: query }))); };
  A.post = function (path, body, opts) { return unwrap(A.request('POST', path, Object.assign({}, opts, { body: body === undefined ? {} : body }))); };
  A.patch = function (path, body, opts) { return unwrap(A.request('PATCH', path, Object.assign({}, opts, { body: body }))); };
  A.del = function (path, opts) { return unwrap(A.request('DELETE', path, opts)); };

  // Creates a workspace on the backend and keeps its owner token in this browser. Does not make it active.
  A.createWorkspace = function (name) {
    return A.request('POST', '/api/workspaces', { noAuth: true, body: { name: name } }).then(function (r) {
      if (!r.ok || !r.data || !r.data.workspace || !r.data.token) return { ok: false, error: r.error || 'The workspace wasn’t created.' };
      A.addWorkspace({ id: r.data.workspace.id, name: r.data.workspace.name }, r.data.token);
      return { ok: true, id: r.data.workspace.id, name: r.data.workspace.name };
    });
  };
  // Wakes the backend ahead of need (free plan sleeps). Fire and forget.
  A.wake = function () { return A.request('GET', '/health', { noAuth: true, timeout: COLD_TIMEOUT_MS }); };

  /* ---------------- boot: mirror the active workspace into the ui store ---------------- */
  function sync() { if (MC.uiStore && MC.uiStore.set) MC.uiStore.set({ workspace: A.active() }); }
  sync();
  try { window.addEventListener('storage', function (e) { if (e.key === ACTIVE_KEY || e.key === LIST_KEY) { sync(); emit(); } }); } catch (e) { /* no window events */ }
})();
