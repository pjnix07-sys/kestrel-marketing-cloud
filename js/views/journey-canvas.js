/* Marketing Cloud - the journey canvas and its depth (P7B-W3; docs/GAPS-PLAN.md F5, F13; docs/research/lifecycle-audiences.md 14, 15).
   MC.ui.JourneyCanvas {steps, stats, selectedId, onSelect(id), onChange(steps), readOnly, tags, comments:{stepId:n}, campaignId}
     Free-form canvas: drag a step, drag from a step's round handle to another step to connect, zoom and pan, minimap, tidy up, copy and paste
     steps between journeys. Every drag has a keyboard path (see the help line under the canvas). Positions live on the step (step.pos), so they are
     saved, versioned and undone with the journey.
   MC.ui.JourneyDepth {campaign, steps, onChange(steps), selectedId, stats}
     Comments on the selected step (MC.collab, anchor step:<id>), version history with the live-version diff, an A/B test at any link, goal and exit
     events. Each part is a plain sentence with the controls in MC.ui.Details.
   MC.ui.ProgramDepth {campaign}   frequency rule, re-entry analytics and the simulation on last month, for always-on programs.
   MC.ui.JourneySimulation {campaign, steps}   "What would have happened last month": computed from logged events, labelled an estimate, no animation.
   The Lifecycle Manager owns this area: its journey gate reviews every change, and it can be asked "simulate this on last month". */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  function R() { return window.React; }
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function J() { return MC.journey; }
  function num(n) { return MC.fmt ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : b); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function clamp(x, lo, hi) { return x < lo ? lo : (x > hi ? hi : x); }
  function trunc(s, n) { s = s == null ? '' : String(s); return s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s; }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  function stepTitle(s) { return J().title(s).replace(/^an? /, function (m) { return s.label ? m : ''; }); }

  var NW = 184, NH = 70, GRID = 20, MINZ = 0.4, MAXZ = 2, READ = 0.9;   /* READ: the smallest zoom a fit may choose, so node text stays at 12px or more on screen */

  /* ======================= the canvas ======================= */
  function Canvas(p) {
    var React = R(), steps = p.steps || [], ro = !!p.readOnly, Jn = J();
    var pos = React.useMemo(function () { return Jn.positions(steps); }, [steps]);
    var vs = React.useState({ k: 1, x: 0, y: 0 }), view = vs[0], setView = vs[1];
    var ds = React.useState(null), drag = ds[0], setDrag = ds[1];          // { id, x, y }: where a dragged step is right now
    var cs = React.useState(null), conn = cs[0], setConn = cs[1];          // { from, key, x, y }: a link being drawn or chosen with the keyboard
    var ms = React.useState({}), multi = ms[0], setMulti = ms[1];
    var ns = React.useState(''), note = ns[0], setNote = ns[1];
    var ref = React.useRef(null), box = React.useRef({ w: 720, h: 440 });
    var sizeS = React.useState(720), W = sizeS[0], setW = sizeS[1];
    React.useEffect(function () {
      var el = ref.current; if (!el) return;
      function m() { var w = el.clientWidth || 720; box.current.w = w; setW(w); }
      m();
      if (window.ResizeObserver) { var ro2 = new window.ResizeObserver(m); ro2.observe(el); return function () { ro2.disconnect(); }; }
      window.addEventListener('resize', m); return function () { window.removeEventListener('resize', m); };
    }, []);
    /* Lane R: "Walk me through Sam" lights the step it is on (MC.walkthrough, UI only) and reads the steps on screen */
    var wkS = React.useState(0), wkBump = wkS[1];
    React.useEffect(function () { return MC.walkthrough ? MC.walkthrough.subscribe(function () { wkBump(function (n) { return n + 1; }); }) : undefined; }, []);
    if (MC.walkthrough && p.campaignId) MC.walkthrough.setSteps(p.campaignId, steps);
    var walkId = MC.walkthrough ? MC.walkthrough.highlight() : null;
    var byId = Jn.byId(steps);
    /* round 5: the step the walk is on is lit and brought into view (only when it is off screen) */
    React.useEffect(function () {
      if (!walkId || !pos[walkId]) return;
      var q = pos[walkId];
      setView(function (v) {
        var l = q.x * v.k + v.x, r = (q.x + NW) * v.k + v.x, t = q.y * v.k + v.y, b2 = (q.y + NH) * v.k + v.y;
        if (l >= 8 && r <= W - 8 && t >= 8 && b2 <= H - 8) return v;
        return { k: v.k, x: W / 2 - (q.x + NW / 2) * v.k, y: Math.min(12, H / 2 - (q.y + NH / 2) * v.k) };
      });
    }, [walkId]);
    function at(id) { return drag && drag.id === id ? { x: drag.x, y: drag.y } : pos[id] || { x: 0, y: 0 }; }
    var bounds = React.useMemo(function () {
      var x1 = 0, y1 = 0; steps.forEach(function (s) { var q = pos[s.id]; x1 = Math.max(x1, q.x + NW); y1 = Math.max(y1, q.y + NH); });
      return { w: x1 + 80, h: y1 + 80 };
    }, [steps, pos]);
    /* P9-D (N-10): the stage is as tall as the journey needs at the zoom that fits its width (260 to 520 px), so no half-empty frame */
    var fk = clamp(Math.min((W - 24) / bounds.w, 1), READ, 1), H = Math.max(260, Math.min(520, Math.ceil(bounds.h * fk) + 24));
    function announce(t) { setNote(t); }
    var fitted = React.useRef(false);
    React.useEffect(function () {   // a journey wider than the stage opens zoomed to fit, once
      if (fitted.current || !steps.length) return;
      fitted.current = true;
      setView({ k: clamp(Math.min((W - 24) / bounds.w, (H - 24) / bounds.h, 1), READ, 1), x: 12, y: 12 });
    }, [W, steps.length]);
    function toWorld(ev) {
      var r = ref.current.getBoundingClientRect();
      return { x: (ev.clientX - r.left - view.x) / view.k, y: (ev.clientY - r.top - view.y) / view.k };
    }
    function zoomAt(k2, cx0, cy0) {
      k2 = clamp(k2, MINZ, MAXZ);
      setView(function (v) { var wx = (cx0 - v.x) / v.k, wy = (cy0 - v.y) / v.k; return { k: k2, x: cx0 - wx * k2, y: cy0 - wy * k2 }; });
    }
    function fit() {
      var k = clamp(Math.min((W - 24) / bounds.w, (H - 24) / bounds.h, 1), READ, 1);
      setView({ k: k, x: 12, y: 12 }); announce('Zoom ' + Math.round(k * 100) + '%.');
    }
    function pan(dx, dy) { setView(function (v) { return { k: v.k, x: v.x + dx, y: v.y + dy }; }); }
    function change(next) { if (!ro && p.onChange) p.onChange(next); }

    /* ---- pointer: drag a step, drag the background, draw a link ---- */
    function onNodeDown(ev, id) {
      if (ev.button !== undefined && ev.button !== 0) return;
      ev.stopPropagation();
      if (ev.shiftKey) { var m = Object.assign({}, multi); if (m[id]) delete m[id]; else m[id] = true; setMulti(m); p.onSelect && p.onSelect(id); return; }
      p.onSelect && p.onSelect(id);
      if (ro) return;
      var start = toWorld(ev), o = pos[id], moved = false, el = ev.currentTarget;
      try { el.setPointerCapture(ev.pointerId); } catch (e) { /* older browsers */ }
      function mv(e2) {
        var q = toWorld(e2), dx = q.x - start.x, dy = q.y - start.y;
        if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
        moved = true; setDrag({ id: id, x: Math.max(0, o.x + dx), y: Math.max(0, o.y + dy) });
      }
      function up(e2) {
        el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        if (moved) { var q = toWorld(e2); change(Jn.setPos(steps, id, Math.max(0, o.x + q.x - start.x), Math.max(0, o.y + q.y - start.y))); }
        setDrag(null);
      }
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    }
    function onBgDown(ev) {
      if (ev.button !== undefined && ev.button !== 0) return;
      var sx = ev.clientX, sy = ev.clientY, v0 = view, el = ev.currentTarget;
      try { el.setPointerCapture(ev.pointerId); } catch (e) { /* ok */ }
      function mv(e2) { setView({ k: v0.k, x: v0.x + e2.clientX - sx, y: v0.y + e2.clientY - sy }); }
      function up() { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); }
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      if (Object.keys(multi).length) setMulti({});
    }
    function hit(ev) {
      var el = document.elementFromPoint(ev.clientX, ev.clientY), g = el && el.closest ? el.closest('[data-step]') : null;
      return g ? g.getAttribute('data-step') : null;
    }
    function onPortDown(ev, id, key) {
      if (ro) return;
      ev.stopPropagation(); ev.preventDefault();
      var el = ev.currentTarget;
      try { el.setPointerCapture(ev.pointerId); } catch (e) { /* ok */ }
      var q0 = toWorld(ev); setConn({ from: id, key: key, x: q0.x, y: q0.y });
      function mv(e2) { var q = toWorld(e2); setConn({ from: id, key: key, x: q.x, y: q.y }); }
      function up(e2) {
        el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
        var to = hit(e2); setConn(null);
        if (to && to !== id) { change(Jn.connect(steps, id, key, to)); announce('Connected ' + stepTitle(byId[id]) + ' to ' + stepTitle(byId[to]) + '.'); }
      }
      el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    }
    function onWheel(ev) {
      if (!(ev.ctrlKey || ev.metaKey)) return;
      ev.preventDefault();
      var r = ref.current.getBoundingClientRect();
      zoomAt(view.k * (ev.deltaY < 0 ? 1.1 : 0.9), ev.clientX - r.left, ev.clientY - r.top);
    }
    React.useEffect(function () {
      var el = ref.current; if (!el) return;
      function wh(e) { onWheel(e); }
      el.addEventListener('wheel', wh, { passive: false });
      return function () { el.removeEventListener('wheel', wh); };
    });

    /* ---- clipboard ---- */
    function chosenIds() { var ids = Object.keys(multi); if (p.selectedId && ids.indexOf(p.selectedId) < 0) ids.push(p.selectedId); return ids; }
    function doCopy() {
      var clip = Jn.copySteps(steps, chosenIds());
      if (!clip.steps.length) { announce('Select a step to copy. The start step can’t be copied.'); return; }
      Jn.clipboard = clip; setClipN(clip.steps.length); announce('Copied ' + plural(clip.steps.length, 'step', 'steps') + '. Open any journey and paste.');
    }
    var cn = React.useState(Jn.clipboard ? Jn.clipboard.steps.length : 0), clipN = cn[0], setClipN = cn[1];
    function doPaste() {
      if (ro) return;
      if (!Jn.clipboard) { announce('Nothing copied yet.'); return; }
      var c0 = { x: (60 - view.x) / view.k, y: (60 - view.y) / view.k };
      var res = Jn.pasteSteps(steps, Jn.clipboard, c0.x + 20, c0.y + 20);
      change(res.steps); if (res.ids.length) p.onSelect && p.onSelect(res.ids[0]);
      setMulti(res.ids.reduce(function (a, i) { a[i] = true; return a; }, {}));
      announce('Pasted ' + plural(res.ids.length, 'step', 'steps') + '. They are not linked to anything yet.');
    }
    function doRemove() {
      var ids = chosenIds().filter(function (i) { return byId[i] && byId[i].type !== 'entry'; }); if (!ids.length || ro) return;
      var next = steps; ids.forEach(function (i) { next = Jn.removeStep(next, i); });
      change(next); setMulti({}); p.onSelect && p.onSelect(null); announce('Removed ' + plural(ids.length, 'step', 'steps') + '.');
    }
    function addFree(type) {
      if (!type || ro) return;
      var res = Jn.addLoose(steps, type, (80 - view.x) / view.k, (bounds.h - 40), {});
      change(res.steps); p.onSelect && p.onSelect(res.id); announce('Added ' + Jn.describe(res.steps[res.steps.length - 1]) + ' at the bottom. Connect it from another step.');
    }

    /* ---- keyboard on a step ---- */
    function neighbour(id, dx, dy) {
      var a = pos[id], best = null, bd = Infinity;
      steps.forEach(function (s) {
        if (s.id === id) return;
        var b = pos[s.id], vx = b.x - a.x, vy = b.y - a.y;
        if ((dx > 0 && vx <= 0) || (dx < 0 && vx >= 0) || (dy > 0 && vy <= 0) || (dy < 0 && vy >= 0)) return;
        var d = (dx ? Math.abs(vx) + 2 * Math.abs(vy) : Math.abs(vy) + 2 * Math.abs(vx));
        if (d < bd) { bd = d; best = s.id; }
      });
      return best;
    }
    function focusStep(id) { var el = ref.current && ref.current.querySelector('[data-step="' + id + '"]'); if (el && el.focus) el.focus(); }
    function onKey(ev, id) {
      var k = ev.key, s = byId[id], mod = ev.metaKey || ev.ctrlKey;
      var dir = k === 'ArrowRight' ? [1, 0] : k === 'ArrowLeft' ? [-1, 0] : k === 'ArrowDown' ? [0, 1] : k === 'ArrowUp' ? [0, -1] : null;
      if (dir && (ev.altKey || ev.shiftKey && false)) {   // Alt + arrow: move the step one grid square
        ev.preventDefault(); if (ro) return;
        var q = pos[id]; change(Jn.setPos(steps, id, q.x + dir[0] * GRID, q.y + dir[1] * GRID)); announce('Moved ' + stepTitle(s) + '.'); return;
      }
      if (dir) { ev.preventDefault(); var nb = neighbour(id, dir[0], dir[1]); if (nb) { focusStep(nb); p.onSelect && p.onSelect(nb); } return; }
      if (k === 'Enter' || k === ' ') {
        ev.preventDefault();
        if (conn && conn.keyboard && conn.from !== id) { change(Jn.connect(steps, conn.from, conn.key, id)); announce('Connected ' + stepTitle(byId[conn.from]) + ' to ' + stepTitle(s) + '.'); setConn(null); return; }
        p.onSelect && p.onSelect(id); return;
      }
      if (k === 'Escape' && conn) { setConn(null); announce('Link cancelled.'); return; }
      if ((k === 'c' || k === 'C') && !mod) {   // c: start a link from this step (press again for its next link); Enter on another step finishes it
        ev.preventDefault(); if (ro) return;
        var es = Jn.edges(s); if (!es.length) { announce('This step has no links.'); return; }
        var openAt = es.map(function (x) { return x.to ? 1 : 0; }).indexOf(0), keys = es.map(function (x) { return x.key; });
        var i0 = conn && conn.keyboard && conn.from === id ? keys.indexOf(conn.key) + 1 : (openAt >= 0 ? openAt : 0);
        var e = es[i0 % es.length];
        setConn({ from: id, key: e.key, keyboard: true });
        announce('Linking “' + (e.label || 'next') + '” of ' + stepTitle(s) + '. Move to another step and press Enter. Press c to pick the next link, Escape to stop.'); return;
      }
      if ((k === 'd' || k === 'D') && !mod && conn && conn.keyboard) { ev.preventDefault(); change(Jn.connect(steps, conn.from, conn.key, '')); announce('Link removed.'); setConn(null); return; }
      if (mod && (k === 'c' || k === 'C')) { ev.preventDefault(); doCopy(); return; }
      if (mod && (k === 'v' || k === 'V')) { ev.preventDefault(); doPaste(); return; }
      if (k === 'Delete' || k === 'Backspace') { ev.preventDefault(); doRemove(); return; }
    }

    /* ---- drawing ---- */
    function port(id, e, i, n) { var a = at(id); return { x: a.x + NW, y: a.y + (n === 1 ? NH / 2 : 14 + i * (NH - 28) / (n - 1)) }; }
    var edgeEls = [], labelEls = [], portEls = [];
    steps.forEach(function (s) {
      var es = Jn.edges(s), a = at(s.id);
      if (s.type === 'exit') return;
      es.forEach(function (e, i) {
        var pt = port(s.id, e, i, es.length), drawn = !!e.to && !(s.type === 'waitUntil' && e.key === 'timeout' && (s.timeout === undefined || s.timeout === s.next));
        if (e.to && byId[e.to] && drawn) {
          var b = at(e.to), tx = b.x - 2, ty = b.y + NH / 2, dx = Math.max(40, Math.abs(tx - pt.x) / 2), back = tx < pt.x;
          var d = 'M' + pt.x + ' ' + pt.y + 'C' + (pt.x + dx) + ' ' + pt.y + ' ' + (tx - dx) + ' ' + ty + ' ' + tx + ' ' + ty;
          edgeEls.push(h`<g key=${s.id + '>' + e.key} className="jc-edge"><path d=${d} fill="none" strokeWidth="1.5" strokeDasharray=${back ? '4 3' : null} style=${{ stroke: 'var(--line-strong)' }} />
            <path d=${'M' + (tx - 7) + ' ' + (ty - 4) + 'L' + tx + ' ' + ty + 'L' + (tx - 7) + ' ' + (ty + 4) + 'Z'} style=${{ fill: 'var(--line-strong)' }} /></g>`);
          if (e.label) {
            var txt = trunc(e.label, 22), lw = txt.length * 6.2 + 12, lx = (pt.x + tx) / 2, ly = (pt.y + ty) / 2;
            labelEls.push(h`<g key=${'l-' + s.id + e.key} pointerEvents="none"><rect x=${lx - lw / 2} y=${ly - 9} width=${lw} height="18" rx="9" style=${{ fill: 'var(--surface)', stroke: 'var(--line)' }} />
              <text x=${lx} y=${ly} textAnchor="middle" dominantBaseline="central" style=${{ fill: 'var(--ink-2)', fontSize: 12 }}>${txt}</text></g>`);
          }
        }
        var active = conn && conn.from === s.id && conn.key === e.key;
        portEls.push(h`<g key=${'p-' + s.id + e.key} className=${cx('jc-port', !e.to && 'is-open', active && 'is-active')} onPointerDown=${function (ev) { onPortDown(ev, s.id, e.key); }}
            style=${{ cursor: ro ? 'default' : 'crosshair' }}>
          <title>${(e.label || 'Next') + (e.to ? ': goes to ' + stepTitle(byId[e.to] || {}) : ': not linked yet. Drag to a step to link it.')}</title>
          <circle cx=${pt.x} cy=${pt.y} r="12" fill="transparent" />
          <circle cx=${pt.x} cy=${pt.y} r="5" strokeWidth="2" style=${{ fill: e.to ? 'var(--accent)' : 'var(--surface)', stroke: active ? 'var(--warn)' : (e.to ? 'var(--accent)' : 'var(--ink-3)') }} /></g>`);
      });
      void a;
    });
    var liveLine = null;
    if (conn && !conn.keyboard && fin(conn.x)) {
      var from = byId[conn.from], es0 = Jn.edges(from), ix = es0.map(function (e) { return e.key; }).indexOf(conn.key), pp = port(conn.from, es0[ix], Math.max(0, ix), es0.length);
      liveLine = h`<path d=${'M' + pp.x + ' ' + pp.y + 'L' + conn.x + ' ' + conn.y} strokeWidth="2" strokeDasharray="5 4" fill="none" style=${{ stroke: 'var(--accent)' }} pointerEvents="none" />`;
    }
    var nodeEls = steps.map(function (s) {
      var a = at(s.id), st = (p.stats || {})[s.id] || {}, isSel = p.selectedId === s.id || multi[s.id], tag = (p.tags || {})[s.id], cm = (p.comments || {})[s.id] || 0, ab = Jn.isAb(s);
      var stat = fin(st.entered) && st.entered > 0 ? (st.inStep > 0 ? num(st.inStep) + ' here, ' + num(st.entered) + ' through' : num(st.entered) + ' went through') : (fin(st.inStep) ? num(st.inStep) + ' in step' : ''), kick = ab ? 'A/B test' : Jn.kicker(s), title = s.label || stepTitle(s);
      var label = Jn.kicker(s) + ', ' + title + (stat ? '. ' + stat : '') + (cm ? '. ' + plural(cm, 'open comment', 'open comments') : '') + (tag ? '. ' + tag.text : '') + '. Arrow keys move between steps, Alt and arrow moves this step, c starts a link.';
      return h`<g key=${s.id} data-step=${s.id} className=${cx('jc-node', isSel && 'is-selected', ab && 'is-ab', drag && drag.id === s.id && 'is-drag', walkId === s.id && 'is-walk')} role="button" tabIndex="0" aria-pressed=${isSel ? 'true' : 'false'} aria-label=${label}
          onPointerDown=${function (ev) { onNodeDown(ev, s.id); }} onKeyDown=${function (ev) { onKey(ev, s.id); }} onFocus=${function () { if (p.selectedId !== s.id && false) p.onSelect(s.id); }}
          style=${{ cursor: ro ? 'pointer' : 'grab' }}>
        <rect x=${a.x} y=${a.y} width=${NW} height=${NH} rx="6" strokeWidth=${isSel ? 2 : 1} style=${{ fill: isSel ? 'var(--accent-soft)' : 'var(--surface)', stroke: isSel ? 'var(--accent)' : (tag ? 'var(--agent)' : 'var(--line-strong)') }} />
        <text x=${a.x + 12} y=${a.y + 19} style=${{ fill: 'var(--ink-3)', fontSize: 14, fontWeight: 500 }}>${trunc(kick, 20)}</text>
        <text x=${a.x + 12} y=${a.y + 39} style=${{ fill: 'var(--ink)', fontSize: 15, fontWeight: 600 }}>${trunc(title, 17)}</text>
        ${stat ? h`<text x=${a.x + 12} y=${a.y + 58} style=${{ fill: 'var(--ink-2)', fontSize: 14 }}>${stat}</text>` : null}
        ${cm ? h`<g><rect x=${a.x + NW - 30} y=${a.y - 9} width="30" height="18" rx="9" style=${{ fill: 'var(--accent)' }} /><text x=${a.x + NW - 15} y=${a.y} textAnchor="middle" dominantBaseline="central" style=${{ fill: 'var(--on-accent)', fontSize: 11, fontWeight: 600 }}>${cm}</text></g>` : null}
        ${tag ? h`<text x=${a.x} y=${a.y - 6} style=${{ fill: 'var(--agent)', fontSize: 10, fontWeight: 600 }}>${trunc(tag.text, 30)}</text>` : null}
        <title>${label}</title>
      </g>`;
    });
    var minimap = null;
    (function () {
      var mw = 150, mh0 = 96, sc = Math.min(mw / bounds.w, mh0 / bounds.h), mh = Math.max(24, Math.ceil(bounds.h * sc)), vw = W / view.k * sc, vh = H / view.k * sc, vx = -view.x / view.k * sc, vy = -view.y / view.k * sc;
      function jump(ev) {
        var r = ev.currentTarget.getBoundingClientRect(), wx = (ev.clientX - r.left) / sc, wy = (ev.clientY - r.top) / sc;
        setView({ k: view.k, x: W / 2 - wx * view.k, y: H / 2 - wy * view.k });
      }
      minimap = h`<svg className="jc-mini" width=${mw} height=${mh} viewBox=${'0 0 ' + mw + ' ' + mh} role="img" aria-label="Minimap of the whole journey. Click to move the view." onClick=${jump}>
        ${steps.map(function (s) { var a = at(s.id); return h`<rect key=${s.id} x=${a.x * sc} y=${a.y * sc} width=${NW * sc} height=${NH * sc} rx="1" style=${{ fill: p.selectedId === s.id ? 'var(--accent)' : 'var(--line-strong)' }} />`; })}
        <rect x=${clamp(vx, -mw, mw)} y=${clamp(vy, -mh, mh)} width=${Math.min(vw, mw * 2)} height=${Math.min(vh, mh * 2)} fill="none" strokeWidth="1.5" style=${{ stroke: 'var(--accent)' }} />
      </svg>`;
    })();
    var Sel = ui('Select');
    return h`<div className="jc" id="jc-canvas">
      <div className="jc-bar" role="toolbar" aria-label="Canvas tools">
        <${Btn} kind="secondary" size="sm" id="jc-zoom-out" onClick=${function () { zoomAt(view.k / 1.25, W / 2, H / 2); }} aria-label="Zoom out">−<//>
        <span className="jc-zoom num" id="jc-zoom" aria-live="polite">${Math.round(view.k * 100)}%</span>
        <${Btn} kind="secondary" size="sm" id="jc-zoom-in" onClick=${function () { zoomAt(view.k * 1.25, W / 2, H / 2); }} aria-label="Zoom in">+<//>
        <${Btn} kind="ghost" size="sm" id="jc-fit" onClick=${fit}>Fit<//>
        <${Btn} kind="ghost" size="sm" id="jc-pan-l" onClick=${function () { pan(80, 0); }} aria-label="Pan left">←<//>
        <${Btn} kind="ghost" size="sm" id="jc-pan-r" onClick=${function () { pan(-80, 0); }} aria-label="Pan right">→<//>
        <${Btn} kind="ghost" size="sm" id="jc-pan-u" onClick=${function () { pan(0, 80); }} aria-label="Pan up">↑<//>
        <${Btn} kind="ghost" size="sm" id="jc-pan-d" onClick=${function () { pan(0, -80); }} aria-label="Pan down">↓<//>
        ${ro ? null : h`<span className="jc-sep" aria-hidden="true"></span>
          <${Btn} kind="secondary" size="sm" id="jc-tidy" onClick=${function () { change(Jn.tidy(steps)); announce('Tidied up.'); fit(); }}>Tidy up<//>
          <${Btn} kind="secondary" size="sm" id="jc-copy" onClick=${doCopy}>Copy<//>
          <${Btn} kind="secondary" size="sm" id="jc-paste" disabled=${!clipN && !Jn.clipboard} onClick=${doPaste}>Paste${clipN ? ' (' + clipN + ')' : ''}<//>
          <${Sel} id="jc-add" size="sm" label="Add a free step" value="" placeholder="Add a step…" allowEmpty=${true} options=${Jn.TYPES.filter(function (x) { return x.type !== 'exit' || true; }).map(function (x) { return { value: x.type, label: x.label }; })} onChange=${addFree} />`}
      </div>
      <div className="jc-stage" ref=${ref} style=${{ height: H }}>
        <svg className="jc-svg" width="100%" height=${H} role="group" aria-label=${'Journey canvas with ' + steps.length + ' steps'} onPointerDown=${onBgDown}>
          <defs><pattern id="jc-dots" width=${GRID * view.k} height=${GRID * view.k} patternUnits="userSpaceOnUse" x=${view.x} y=${view.y}><circle cx="1" cy="1" r="1" style=${{ fill: 'var(--chart-grid, var(--line))' }} /></pattern></defs>
          <rect width="100%" height="100%" fill="url(#jc-dots)" />
          <g transform=${'translate(' + view.x + ' ' + view.y + ') scale(' + view.k + ')'}>${edgeEls}${liveLine}${labelEls}${nodeEls}${portEls}</g>
        </svg>
      </div>
      <div className="jc-mini-wrap">${minimap}</div>
      <p className="jc-help" id="jc-help">${ro ? 'This journey is read-only.' : 'Drag a step to move it, or drag from its round handle to another step to link them. With the keyboard: arrows move between steps, Alt and arrows move a step, c then Enter on another step links them, Delete removes, Ctrl C and Ctrl V copy and paste. Ctrl and scroll zooms.'}</p>
      <p className="jc-note" id="jc-note" role="status" aria-live="polite">${note}</p>
    </div>`;
  }
  MC.ui.JourneyCanvas = Canvas;

  /* ======================= comments on a step ======================= */
  function stepComments(w, cid) {
    var CB = MC.collab, out = {};
    if (!CB) return out;
    CB.thread(w, CB.ref('campaign', cid)).forEach(function (c) { if (!c.parent && !c.resolved && c.anchor && c.anchor.indexOf('step:') === 0) out[c.anchor.slice(5)] = (out[c.anchor.slice(5)] || 0) + 1; });
    return out;
  }
  MC.ui.journeyComments = stepComments;
  function StepComments(p) {
    var React = R(), CB = MC.collab, w = MC.store.getState(), o = CB.ref('campaign', p.campaignId);
    var ts = React.useState(''), txt = ts[0], setTxt = ts[1], es = React.useState(null), err = es[0], setErr = es[1];
    var th = CB.thread(w, o).filter(function (c) { return c.anchor === 'step:' + p.stepId || (c.parent && CB.thread(w, o).some(function (t) { return t.id === c.parent && t.anchor === 'step:' + p.stepId; })); });
    function send() {
      var r = dispatch('collab/comment', { obj: o, text: txt, anchor: 'step:' + p.stepId });
      if (r.ok) { setTxt(''); setErr(null); } else setErr(r.error || 'Could not comment.');
    }
    var TI = ui('TextInput');
    return h`<div className="jd-comments" id="jd-comments">
      ${th.length ? h`<ul className="jd-thread" aria-label="Comments on this step">${th.map(function (c) {
        return h`<li key=${c.id} className=${cx(c.parent && 'is-reply', c.resolved && 'is-done')}><span className="jd-who">${CB.who(c.by)}</span> <span className="jd-when">${MC.fmt.stamp(c.tick)}</span>
          <p>${c.text}</p>${!c.parent && !c.resolved ? h`<button type="button" className="jd-link" onClick=${function () { dispatch('collab/resolve', { commentId: c.id, resolved: true }); }}>Resolve</button>` : null}</li>`; })}</ul>`
        : h`<p className="jd-muted">No comments on this step yet.</p>`}
      <div className="jd-row"><${TI} id="jd-comment-text" label="Comment on this step" value=${txt} placeholder="Say what you noticed, or @mention a colleague" onChange=${setTxt} />
        <${Btn} kind="secondary" size="sm" id="jd-comment-send" disabled=${!txt.trim()} onClick=${send}>Comment<//></div>
      ${err ? h`<p className="jd-err" role="alert">${err}</p>` : null}
    </div>`;
  }

  /* ======================= simulation ======================= */
  function SimTable(p) {
    var sim = p.sim;
    if (!sim.ok) return h`<p className="jd-muted">${sim.reason || 'Not enough data yet.'}</p>`;
    return h`<div><p className="jd-line" id=${p.id + '-sentence'}>${MC.programs.simulateSentence(sim)}</p>
      <table className="jd-table"><caption className="jd-cap">${p.caption}</caption><thead><tr><th scope="col">Step</th><th scope="col">People reaching it</th><th scope="col">Messages</th></tr></thead>
      <tbody>${sim.rows.filter(function (r) { return r.type !== 'entry'; }).map(function (r) {
        return h`<tr key=${r.id}><th scope="row">${r.title}</th><td className="num">${r.enter ? (r.enter.lo === r.enter.hi ? '~' + num(r.enter.mid) : num(r.enter.lo) + ' to ' + num(r.enter.hi)) : 'Not enough data yet'}</td><td className="num">${r.sends ? '~' + num(r.sends.mid) : ''}</td></tr>`; })}</tbody></table></div>`;
  }
  function JourneySimulation(p) {
    var React = R(), c = p.campaign, ss = React.useState(null), res = ss[0], setRes = ss[1];
    function run() {
      var w = MC.store.getState(), cur = (w.campaigns.byId[c.id] || c), live = cur.journey.steps, draft = p.steps || live;
      var a = MC.programs.simulate(w, cur, draft, {}), changed = JSON.stringify(Jn().stripPos(draft)) !== JSON.stringify(Jn().stripPos(live)), b = changed ? MC.programs.simulate(w, cur, live, {}) : null;
      setRes({ draft: a, live: b, changed: changed, tick: w.meta.tick });
    }
    function Jn() { return J(); }
    var delta = res && res.live && res.draft.ok && res.live.ok ? (function () {
      var sum = function (s) { return Object.keys(s.sends).reduce(function (n, k) { return n + s.sends[k]; }, 0); };
      var d = sum(res.draft) - sum(res.live);
      return d === 0 ? 'The change would not have changed how many messages went out.' : 'The change would have sent about ' + num(Math.abs(d)) + (d > 0 ? ' more' : ' fewer') + (Math.abs(d) === 1 ? ' message' : ' messages') + ' than the live version.';
    })() : null;
    return h`<div className="jd-sim" id="jd-sim">
      <p className="jd-muted">Walks the people who triggered this over the last 30 days through ${p.steps ? 'the journey as it is on screen' : 'the journey'}, using your own past opens, clicks and orders. It is computed once when you ask, not played back.</p>
      <${Btn} kind="secondary" id="jd-sim-run" onClick=${run}>Simulate on last month<//>
      ${res ? h`<div className="jd-sim-out">${res.changed ? h`<p className="jd-line" id="jd-sim-delta">${delta || (res.draft.ok ? '' : res.draft.reason)}</p>` : null}
        <${SimTable} sim=${res.draft} id="jd-sim-draft" caption=${res.changed ? 'With your changes' : 'As it is now'} />
        ${res.live && res.live.ok ? h`<${SimTable} sim=${res.live} id="jd-sim-live" caption="Live version" />` : null}</div>` : null}
    </div>`;
  }
  MC.ui.JourneySimulation = JourneySimulation;

  /* ======================= depth under the canvas ======================= */
  function linkOptions(steps) {
    var Jn = J(), out = [];
    steps.forEach(function (s) {
      if (s.type === 'exit' || Jn.isAb(s)) return;
      Jn.edges(s).forEach(function (e) { if (e.to) out.push({ value: s.id + '|' + e.key, label: 'After “' + (s.label || Jn.describe(s)) + '”' + (e.label ? ' (' + e.label + ')' : '') }); });
    });
    return out;
  }
  function Versions(p) {
    var c = p.campaign, w = MC.store.getState(), Jn = J(), vs = Jn.versions(w, c.id).slice().reverse(), React = R();
    var os = React.useState(null), open = os[0], setOpen = os[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var live = c.journey.steps, draftLines = p.steps ? Jn.diff(live, p.steps) : [];
    function restore(v) {
      var r = dispatch('campaign/setJourney', { id: c.id, steps: v.steps, exitOnOrder: !!(v.rules && v.rules.exitOnOrder), goal: (v.rules && v.rules.goal) || null, exitOn: (v.rules && v.rules.exitOn) || [] });
      setMsg(r.ok ? { tone: 'good', text: 'Version ' + v.n + ' is live again, saved as a new version.' } : { tone: 'crit', text: r.error });
      if (r.ok && p.onRestore) p.onRestore(v.steps);
    }
    return h`<div id="jd-versions">
      <p className="jd-line" id="jd-draft-diff">${draftLines.length ? 'Your unsaved changes against the live version: ' + Jn.diffSummary(draftLines) + '.' : 'Nothing unsaved: the canvas matches the live version.'}</p>
      ${draftLines.length ? h`<ul className="jd-diff">${draftLines.map(function (l, i) { return h`<li key=${i} className=${'is-' + l.op}>${l.text}</li>`; })}</ul>` : null}
      ${vs.length ? h`<ul className="jd-versions" aria-label="Saved versions, newest first">${vs.map(function (v, idx) {
        var lines = Jn.diff(v.steps, live), isLive = JSON.stringify(Jn.stripPos(v.steps)) === JSON.stringify(Jn.stripPos(live)) && idx === 0;
        return h`<li key=${v.n} className="jd-ver" id=${'jd-ver-' + v.n}><div className="jd-row"><strong>Version ${v.n}</strong>${isLive ? h` <span className="jd-badge">Live</span>` : null}
          <span className="jd-muted">${MC.collab ? MC.collab.who(v.by) : v.by}, ${MC.fmt.stamp(v.tick)}, ${plural(v.steps.length, 'step', 'steps')}</span></div>
          <p className="jd-muted">${isLive ? 'This is the live version.' : 'Against the live version: ' + Jn.diffSummary(lines) + '.'}</p>
          <div className="jd-row">${isLive ? null : h`<${Btn} kind="ghost" size="sm" onClick=${function () { setOpen(open === v.n ? null : v.n); }}>${open === v.n ? 'Hide changes' : 'Show changes'}<//>
            <${Btn} kind="secondary" size="sm" id=${'jd-restore-' + v.n} disabled=${c.status === 'completed'} onClick=${function () { restore(v); }}>Restore this version<//>`}</div>
          ${open === v.n ? h`<ul className="jd-diff">${lines.map(function (l, i) { return h`<li key=${i} className=${'is-' + l.op}>${l.text}</li>`; })}</ul>` : null}</li>`; })}</ul>`
        : h`<p className="jd-muted">Every save becomes a version. None yet: save the journey once.</p>`}
      ${msg ? h`<p className=${cx('jd-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}
    </div>`;
  }
  function AbTests(p) {
    var React = R(), Jn = J(), steps = p.steps || [], Sel = ui('Select'), as = React.useState(''), at = as[0], setAt = as[1];
    var opts = linkOptions(steps), tests = steps.filter(Jn.isAb);
    function add() {
      if (!at) return;
      var pr = at.split('|'), res = Jn.abInsert(steps, pr[0], pr.slice(1).join('|'), 'A/B test ' + (tests.length + 1));
      if (res.id) { p.onChange(res.steps); p.onSelect && p.onSelect(res.id); setAt(''); }
    }
    return h`<div id="jd-ab">
      <p className="jd-muted">Splits people into two paths by chance and counts who orders on each. Path B starts as a copy of the next message, so you change the copy of B. A result is shown only when each path has about ${Jn.AB_MIN} people.</p>
      ${p.readOnly ? null : h`<div className="jd-row"><${Sel} id="jd-ab-at" label="Where to test" value=${at} placeholder="Choose a link…" options=${opts} onChange=${setAt} />
        <${Btn} kind="secondary" id="jd-ab-add" disabled=${!at} onClick=${add}>Add an A/B test<//></div>`}
      ${tests.map(function (s) {
        var rd = Jn.abReadout(steps, s.id, p.stats);
        return h`<div key=${s.id} className="jd-test" id=${'jd-test-' + s.id}><h4 className="jd-h4">${s.label || 'A/B test'}</h4>
          <p className="jd-line">${rd.text}</p>
          ${rd.paths.length ? h`<table className="jd-table"><caption className="jd-cap">People and orders on each path</caption><thead><tr><th scope="col">Path</th><th scope="col">People</th><th scope="col">Ordered</th><th scope="col">Rate</th></tr></thead>
            <tbody>${rd.paths.map(function (q) { return h`<tr key=${q.id}><th scope="row">${q.label}${rd.leader === q.id ? ' (ahead)' : ''}</th><td className="num">${num(q.n)}</td><td className="num">${num(q.conv)}</td><td className="num">${q.rate === null ? '–' : (q.rate * 100).toFixed(1) + '%'}</td></tr>`; })}</tbody></table>` : null}</div>`;
      })}
    </div>`;
  }
  function Rules(p) {
    var React = R(), c = p.campaign, Jn = J(), j = c.journey || {}, Sel = ui('Select'), Check = ui('Checkbox');
    var gs = React.useState(Jn.goalOf(j)), goal = gs[0], setGoal = gs[1], xs = React.useState(Jn.exitOnOf(j)), ex = xs[0], setEx = xs[1], ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    function tog(e) { setEx(function (l) { return l.indexOf(e) >= 0 ? l.filter(function (x) { return x !== e; }) : l.concat([e]); }); }
    function save() {
      var r = dispatch('campaign/setJourney', { id: c.id, steps: j.steps, exitOnOrder: ex.indexOf('order') >= 0, goal: { event: goal }, exitOn: ex.filter(function (e) { return e !== 'order'; }) });
      setMsg(r.ok ? { tone: 'good', text: 'Saved. ' + Jn.rulesText(MC.store.getState().campaigns.byId[c.id].journey) } : { tone: 'crit', text: r.error });
    }
    var ro = c.status === 'completed';
    return h`<div id="jd-rules"><p className="jd-line" id="jd-rules-now">${Jn.rulesText(j)}</p>
      <div className="jd-grid">
        <div><label className="k-label" htmlFor="jd-goal">Goal event</label><${Sel} id="jd-goal" value=${goal} disabled=${ro} options=${Jn.GOAL_EVENTS.map(function (g) { return { value: g.id, label: g.label }; })} onChange=${setGoal} /></div>
        <fieldset className="jd-fs"><legend className="k-label">People leave the journey when they</legend>
          ${Jn.GOAL_EVENTS.map(function (g) { return h`<${Check} key=${g.id} id=${'jd-exit-' + g.id} label=${g.id === 'order' ? 'Place an order' : g.id === 'click' ? 'Click a message' : 'Open a message'} checked=${ex.indexOf(g.id) >= 0} disabled=${ro} onChange=${function () { tog(g.id); }} />`; })}</fieldset>
      </div>
      <p className="jd-muted">Orders are what the journey measures as its result. Leaving on a click or an open ends the journey for that person, without counting an order.</p>
      <${Btn} kind="secondary" id="jd-rules-save" disabled=${ro} onClick=${save}>Save goal and exit events<//>
      ${msg ? h`<p className=${cx('jd-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}</div>`;
  }

  function JourneyDepth(p) {
    var c = p.campaign, D = ui('Details');
    MC.hooks.useSelect(function (w) { return w ? [w.jver, w.collab, w.campaigns] : null; }, function (a, b) { return !!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2]; });
    var w = MC.store.getState(), cur = w.campaigns.byId[c.id] || c, sel = (p.steps || []).filter(function (s) { return s.id === p.selectedId; })[0];
    var vers = J().versions(w, c.id).length;
    if (MC.walkthrough) MC.walkthrough.setSteps(c.id, p.steps);
    return h`<div className="jd" id="jd">
      ${MC.ui.PageMoment ? h`<${MC.ui.PageMoment} id="page-journey" args=${{ campaignId: c.id }} />` : null}
      ${/* Lane R: walk a real customer through it, flag dead ends and double sends before publishing */ MC.ui.PageAgent && MC.pageAgents ? h`<${MC.ui.PageAgent} id="journey" route="campaigns" part="journey" object=${{ kind: 'campaign', id: c.id }} label=${'the journey “' + c.name + '”'} roleId="lifecycle" entry="Ask about this journey"
        intro=${function (w2) { return MC.pageAgents.intro.journey(w2, w2.campaigns.byId[c.id]); }} />` : null}
      <${D} id="jd-comments-d" summary=${sel ? 'Comments on “' + (sel.label || J().describe(sel)) + '”' : 'Comments on a step'}>
        ${sel ? h`<${StepComments} key=${sel.id} campaignId=${c.id} stepId=${sel.id} />` : h`<p className="jd-muted">Select a step to read or write comments on it. A badge on a step shows its open comments.</p>`}<//>
      <${D} id="jd-versions-d" summary=${'Versions and what changed' + (vers ? ' (' + vers + ')' : '')}><${Versions} campaign=${cur} steps=${p.steps} onRestore=${p.onRestore} /><//>
      <${D} id="jd-ab-d" summary="A/B test a step"><${AbTests} steps=${p.steps} stats=${p.stats} onChange=${p.onChange} onSelect=${p.onSelect} readOnly=${c.status === 'completed'} /><//>
      <${D} id="jd-rules-d" summary="Goal and exit events"><${Rules} campaign=${cur} /><//>
      <${D} id="jd-sim-d" summary="What would have happened last month"><${JourneySimulation} campaign=${cur} steps=${p.steps} /><//>
    </div>`;
  }
  MC.ui.JourneyDepth = JourneyDepth;

  /* ======================= program depth: frequency rule, re-entry analytics ======================= */
  function ProgramDepth(p) {
    var React = R(), c = p.campaign, Jn = J();
    MC.hooks.useSelect(function (w) { return w ? [w.campaigns, w.ledger] : null; }, function (a, b) { return !!a && !!b && a[0] === b[0] && a[1] === b[1]; });
    var w = MC.store.getState(), cur = w.campaigns.byId[c.id] || c, f = MC.programs.norm(cur.program).freq;
    var ms = React.useState(f ? f.max : 0), max = ms[0], setMax = ms[1], ds = React.useState(f ? f.days : 7), days = ds[0], setDays = ds[1], es = React.useState(null), msg = es[0], setMsg = es[1];
    var NI = ui('NumberInput'), Sel = ui('Select'), D = ui('Details'), re = MC.programs.reentryStats(w, cur);
    function save() {
      var r = dispatch('campaign/setProgram', { id: c.id, patch: { freq: max >= 1 ? { max: max, days: days } : null } });
      setMsg(r.ok ? { tone: 'good', text: 'Saved. ' + MC.programs.freqText(MC.store.getState().campaigns.byId[c.id].program) } : { tone: 'crit', text: r.error });
    }
    void Jn;
    return h`<div className="jd" id=${'pd-' + c.id}>
      <${D} id=${'pd-freq-' + c.id} summary="Frequency rule for this program">
        <p className="jd-line" id=${'pd-freq-now-' + c.id}>${MC.programs.freqText(cur.program)}</p>
        <div className="jd-row"><div><label className="k-label" htmlFor=${'pd-fmax-' + c.id}>Most messages (0 for no rule)</label><${NI} id=${'pd-fmax-' + c.id} value=${max} min=${0} max=${8} onChange=${function (v) { setMax(v == null ? 0 : v); }} /></div>
          <div><label className="k-label" htmlFor=${'pd-fdays-' + c.id}>In</label><${Sel} id=${'pd-fdays-' + c.id} value=${String(days)} options=${MC.programs.FREQ_DAYS.map(function (d) { return { value: String(d), label: d === 1 ? '1 day' : d + ' days' }; })} onChange=${function (v) { setDays(+v); }} /></div></div>
        <${Btn} kind="secondary" id=${'pd-fsave-' + c.id} onClick=${save}>Save the rule<//>
        ${msg ? h`<p className=${cx('jd-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}
      <//>
      <${D} id=${'pd-re-' + c.id} summary="Who comes back (re-entry)"><p className="jd-line" id=${'pd-re-line-' + c.id}>${re.sentence}</p><//>
      <${D} id=${'pd-sim-' + c.id} summary="What would have happened last month"><${JourneySimulation} campaign=${cur} /><//>
    </div>`;
  }
  MC.ui.ProgramDepth = ProgramDepth;
})();
