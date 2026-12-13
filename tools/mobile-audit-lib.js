/* Phone standard audit (docs: MOBILE-BRIEF). `audit` runs inside the page and returns violation lists for the screen as it is now.
   Used by tools/e2e.js (group mobile-a) and by ad-hoc sweeps. Pure measurement: nothing is changed in the page. */
'use strict';
function audit(opts) {
  opts = opts || {};
  var vw = Math.min(window.innerWidth, window.visualViewport ? Math.round(window.visualViewport.width) : 1e9), vh = window.innerHeight;
  var out = { vw: vw, over: 0, small: [], gaps: [], fonts: [], body: [], inputs: [], fixedOverlap: [], covered: 0 };
  out.over = Math.max(0, document.documentElement.scrollWidth - vw);
  function vis(e) {
    var cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return false;
    var r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (var dq = e.parentElement; dq && dq !== document.body; dq = dq.parentElement) { if (dq.tagName === 'DETAILS' && !dq.open) { var sm = e.closest('summary'); if (!(sm && sm.parentElement === dq)) return false; } }   /* the content of a closed disclosure is not on screen */
    for (var p = e; p && p !== document.body; p = p.parentElement) { var c = getComputedStyle(p); if (c.display === 'none' || c.visibility === 'hidden' || p.hasAttribute('hidden') || p.getAttribute('aria-hidden') === 'true' && p.matches('.sr-only')) return false; }
    return true;
  }
  function inScroller(e, r) {   /* clipped away by a horizontally scrolling ancestor: not on screen */
    for (var p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      var cs = getComputedStyle(p);
      if (/(auto|scroll|hidden|clip)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 1) { var pr = p.getBoundingClientRect(); if (r.right < pr.left + 1 || r.left > pr.right - 1) return true; }
    }
    return false;
  }
  function ez(e) { var z = 1; for (var q = e; q && q.nodeType === 1; q = q.parentElement) { var v = parseFloat(getComputedStyle(q).zoom); if (v > 0) z *= v; } return z; }   /* computed font-size is unzoomed in Chromium: multiply by the zoom in effect */
  function fixedAnc(e) { for (var q = e; q && q !== document.body; q = q.parentElement) if (getComputedStyle(q).position === 'fixed') return q; return null; }
  function clipTo(e, r) { var L = r.left, T = r.top, R = r.right, B = r.bottom; for (var q = e.parentElement; q && q !== document.body; q = q.parentElement) { var cs = getComputedStyle(q); if (/(auto|scroll|hidden|clip)/.test(cs.overflowY + cs.overflowX) && (q.scrollHeight > q.clientHeight + 1 || q.scrollWidth > q.clientWidth + 1)) { var qr = q.getBoundingClientRect(); L = Math.max(L, qr.left); T = Math.max(T, qr.top); R = Math.min(R, qr.right); B = Math.min(B, qr.bottom); } } if (R - L < 1 || B - T < 1) return null; return { left: L, top: T, right: R, bottom: B, width: R - L, height: B - T }; }
  function hScroller(e) { for (var q = e.parentElement; q && q !== document.body; q = q.parentElement) { var o = getComputedStyle(q).overflowX; if (/(auto|scroll)/.test(o) && q.scrollWidth > q.clientWidth + 1) return q; } return null; }
  function inV(e) { for (var q = e.parentElement; q && q !== document.body; q = q.parentElement) { var o = getComputedStyle(q).overflowY; if (/(auto|scroll)/.test(o) && q.scrollHeight > q.clientHeight + 1 && q !== document.scrollingElement) return true; } return false; }
  function label(e) { var s = e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''); var t = (e.getAttribute('aria-label') || e.innerText || e.value || '').replace(/\s+/g, ' ').trim().slice(0, 18); return s + (t ? ' "' + t + '"' : ''); }
  var sel = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=switch], [tabindex="0"]';
  var els = Array.prototype.slice.call(document.querySelectorAll(sel)).filter(function (e) { return vis(e) && !e.closest('[inert]'); });
  var boxes = [];
  els.forEach(function (e) {
    var r = e.getBoundingClientRect();
    if (r.bottom < 0 || r.top > 20000 || inScroller(e, r)) return;
    /* an inline link inside running text is exempt (WCAG 2.5.8 inline exception) */
    if (e.tagName === 'A' && getComputedStyle(e).display === 'inline' && e.closest('p, li, td, dd, span.k-note')) return;
    /* a wrapped control (label around a native input): measure the label */
    if (e.tagName === 'INPUT' && /^(checkbox|radio)$/.test(e.type)) { var l = e.closest('label'); if (l) { var lr = l.getBoundingClientRect(); if (lr.width >= 44 && lr.height >= 44) return; } if (r.width < 1) return; }
    if (e.closest('svg')) return;   /* chart marks: the same numbers are in the View as table next to every chart */
    var cr = clipTo(e, r); if (!cr) return;
    boxes.push({ e: e, r: cr, full: r });
    if (r.width < 43.5 || r.height < 43.5) out.small.push(label(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  });
  /* spacing: adjacent targets closer than 8 px (not nested, not the same row of one segmented control that touches by design) */
  for (var i = 0; i < boxes.length && i < 400; i++) for (var j = i + 1; j < boxes.length && j < 400; j++) {
    var a = boxes[i], b = boxes[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    var dx = Math.max(a.r.left - b.r.right, b.r.left - a.r.right), dy = Math.max(a.r.top - b.r.bottom, b.r.top - a.r.bottom);
    var gap = Math.max(dx, dy);
    var ga = a.e.closest('[role=radiogroup], [role=tablist], .k-seg, .k-tabs, .aud-seg'); if (ga && ga === b.e.closest('[role=radiogroup], [role=tablist], .k-seg, .k-tabs, .aud-seg')) continue;   /* the segments of one control touch by design */
    var sa = hScroller(a.e); if (sa && sa === hScroller(b.e)) continue;   /* marks on a canvas or a timeline that scrolls inside its own container */
    var fa = a.e.closest('.bbar, .cp-dock, .k-toasts, [style*="fixed"]') || fixedAnc(a.e), fb = b.e.closest('.bbar, .cp-dock, .k-toasts') || fixedAnc(b.e);
    if (!!fa !== !!fb) continue;
    if (!!a.e.closest('.k-layer, [role=dialog], .k-drawer') !== !!b.e.closest('.k-layer, [role=dialog], .k-drawer')) continue;   /* a modal sheet covers the page on purpose */   /* page content scrolls under a fixed bar: that is checked by 'covered', not here */
    if (dx < -3 && dy < -3) { out.gaps.push(label(a.e) + ' overlaps ' + label(b.e) + ' [' + [a.r.left, a.r.top, a.r.right, a.r.bottom].map(Math.round) + ' | ' + [b.r.left, b.r.top, b.r.right, b.r.bottom].map(Math.round) + ']'); continue; }
    if (dx < 0 && dy < 0) continue;
    if ((dx < 0 || dy < 0) && gap < 8 - 0.01 && gap >= 0 && (a.full.width < 44 || a.full.height < 44 || b.full.width < 44 || b.full.height < 44)) out.gaps.push(label(a.e) + ' / ' + label(b.e) + ' gap ' + Math.round(gap));
  }
  /* fonts */
  var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null), n, seen = new Set();
  while ((n = walker.nextNode())) {
    var t = n.nodeValue.replace(/\s+/g, ' ').trim(); if (!t) continue;
    var p = n.parentElement; if (!p || seen.has(p) || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/.test(p.tagName) || !vis(p)) continue;
    if (p.closest('.sr-only, svg, [aria-hidden=true]') && !p.closest('.bbar')) continue;
    var rr = p.getBoundingClientRect(); if (inScroller(p, rr)) continue;
    seen.add(p);
    var fs = parseFloat(getComputedStyle(p).fontSize) * ez(p);
    if (fs > 0 && fs < 12 - 0.01) out.fonts.push(label(p) + ' ' + Math.round(fs * 10) / 10 + 'px');
    else if (fs < 15 - 0.01 && t.length >= 24 && p.closest('main, .cp-sheet, [role=dialog], .companion, .rp, #cp-pane-page')) out.body.push(label(p) + ' ' + Math.round(fs * 10) / 10 + 'px');
  }
  Array.prototype.slice.call(document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]), select, textarea')).filter(vis).forEach(function (e) { var fs = parseFloat(getComputedStyle(e).fontSize) * ez(e); if (fs < 16 - 0.01) out.inputs.push(label(e) + ' ' + fs + 'px'); });
  /* fixed / sticky elements must not cover each other */
  var fx = Array.prototype.slice.call(document.body.querySelectorAll('*')).filter(function (e) { if (e.matches('.k-layer')) return false; var cs = getComputedStyle(e); return (cs.position === 'fixed' || cs.position === 'sticky') && vis(e) && !/^(app-skip)$/.test(e.className) && !e.closest('.app-skip') && e.getBoundingClientRect().height > 8; });
  fx = fx.filter(function (e) { return !fx.some(function (o) { return o !== e && o.contains(e); }); });
  for (var x = 0; x < fx.length; x++) for (var y = x + 1; y < fx.length; y++) {
    var A = fx[x].getBoundingClientRect(), B = fx[y].getBoundingClientRect();
    var ox = Math.min(A.right, B.right) - Math.max(A.left, B.left), oy = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
    if (ox > 2 && oy > 2 && !(opts.allowStacked && /sheet|scrim|backdrop|overlay/.test(fx[x].className + fx[y].className))) out.fixedOverlap.push(label(fx[x]) + ' x ' + label(fx[y]) + ' ' + Math.round(ox) + 'x' + Math.round(oy));
  }
  /* the bottom bar never hides the last of the page: scrolled to the end, the lowest content stays above it */
  var bar = document.querySelector('.bbar');
  if (bar && !opts.noScroll && getComputedStyle(bar).display !== 'none') {
    var sc = document.scrollingElement; var keep = sc.scrollTop; sc.scrollTop = sc.scrollHeight;
    var top = bar.getBoundingClientRect().top, low = 0, who = '';
    Array.prototype.slice.call(document.querySelectorAll('main *, .app-main *')).forEach(function (e) {
      var cs = getComputedStyle(e); if (cs.position === 'fixed' || e.closest('svg') || !vis(e) || inV(e) || inScroller(e, e.getBoundingClientRect())) return;
      var r = e.getBoundingClientRect(); if (r.height < 1 || r.bottom > sc.scrollHeight + 100000) return;
      if (e.closest('[style*="overflow"], .k-scroll') && false) return;
      if (r.bottom > low && e.children.length === 0 || (e.matches('button,a,input,select') && r.bottom > low)) { low = r.bottom; who = label(e); }
    });
    if (low > top + 1) { out.covered = Math.round(low - top); out.coveredBy = who; }
    sc.scrollTop = keep;
  }
  return out;
}
function summarize(r) { return { over: r.over > 1 ? 1 : 0, small: r.small.length, gaps: r.gaps.length, fonts: r.fonts.length, body: r.body.length, inputs: r.inputs.length, fixed: r.fixedOverlap.length, covered: r.covered ? 1 : 0 }; }
function total(r) { var s = summarize(r); return s.over + s.small + s.gaps + s.fonts + s.body + s.inputs + s.fixed + s.covered; }
module.exports = { audit: audit, source: audit.toString(), summarize: summarize, total: total };
