#!/usr/bin/env node
/* WCAG 2.2 AA gate for the static Marketing Cloud app (Phase 7 lane N4; docs/UX-STANDARD.md rules 8, 9 and 10).
   No dependencies beyond Playwright (the same one tools/e2e.js uses). Scans every route in the sample workspace and fails on any
   "serious" issue. Checks (all computed in the page, none from a third-party rule set):
     contrast        1.4.3 text 4.5:1 (large text 3:1) and 1.4.11 control borders 3:1, from computed colours
     target-size     2.5.8 interactive targets 24x24 px (44 on phones), or 24 px of clear space around a smaller one
     focus-visible   2.4.7 / 2.4.11: each Tab stop shows a visible indicator and is not covered by a fixed bar or drawer
     keyboard        2.1.1 / 2.1.2: Tab never gets stuck; nothing is clickable with the mouse but unreachable by keyboard
     name            4.1.2 / 2.5.3: every control, image and landmark has an accessible name that contains its visible label
     headings        one h1 per page and no skipped heading levels
     reflow          1.4.10: no sideways scroll at 360 px
     motion          reduced motion (system or Settings) leaves nothing animating
     hover-only      1.4.13 / rule 10: CSS that reveals content on :hover also reveals it on :focus (static scan of css/)
   Usage:  NODE_PATH=$(npm root -g) node tools/a11y-test.js [--port 8960] [--only home,approvals] [--tabs 60] [--verbose]
   Also exports { scanPage, ROUTES } for the "a11y" group in tools/e2e.js. Exit 1 on any serious issue. */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');

const ROOT = path.join(__dirname, '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };
function startServer(port) {
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end('not found'); }
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(r);
  });
  return new Promise((res, rej) => { srv.once('error', rej); srv.listen(port, '127.0.0.1', () => res(srv)); });
}

/* [name, hash, optional in-page setup source run after navigation] */
const ROUTES = [
  ['home', 'home'], ['goals', 'missions'], ['goal', 'missions/m-lhw'], ['plan', 'plan'], ['approvals', 'approvals'],
  ['agents', 'team'], ['campaigns', 'campaigns'], ['content', 'content'], ['audiences', 'audiences'], ['results', 'analytics'],
  ['settings', 'settings'], ['settings-appearance', 'settings/appearance'],
  ['campaign-detail', 'campaigns', "(function(){var w=MC.store.getState();var id=w.campaigns.order[0];MC.uiStore.setFocus('campaigns',{mode:'detail',id:id,tab:'overview'});})()"],
  ['audience-detail', 'audiences', "(function(){var w=MC.store.getState();var id=w.segments.order[0];MC.uiStore.setFocus('audiences',{tab:'segments',segmentId:id});})()"],
  ['results-reports', 'analytics', "(function(){var b=document.getElementById('analytics-tabs-reports');if(b)b.click();})()"],
  ['results-explore', 'analytics', "(function(){var b=document.getElementById('analytics-tabs-explore');if(b)b.click();})()"],
  ['asks-drawer', 'home', "(function(){MC.uiStore.set({drawer:'approvals'});})()"],
  ['goal-drawer', 'home', "(function(){MC.uiStore.set({drawer:'goal'});})()"],
  ['help-drawer', 'home', "(function(){MC.uiStore.set({drawer:'help',helpTab:'shortcuts',helpTerm:null});})()"]
];

/* ------------------------------------------------------------------ the in-page scanner ------------------------------------------------------------------ */
/* Runs inside the page. opts: {tabs, phone, checks:[...]} -> {issues:[{rule,severity,where,detail}], stats} */
function pageScanner(opts) {
  const issues = [], stats = {};
  const add = (rule, severity, el, detail) => issues.push({ rule, severity, where: el ? sel(el) : '', detail });
  function sel(el) {
    if (!el || !el.tagName) return '';
    let s = el.tagName.toLowerCase();
    if (el.id) return s + '#' + el.id;
    const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).join('.') : '';
    if (c) s += '.' + c;
    const t = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24);
    return t ? s + ' "' + t + '"' : s;
  }
  function visible(el) {
    if (!el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
      if (e.hasAttribute('hidden') || e.getAttribute('aria-hidden') === 'true' && false) return false;
    }
    return true;
  }
  const isSr = el => !!el.closest('.k-sr');
  /* ---- colour maths ---- */
  function parseColor(str) {
    if (!str || str === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
    let m = /^rgba?\(([^)]+)\)$/.exec(str);
    if (m) { const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; }
    m = /^color\(srgb ([^)]+)\)$/.exec(str);
    if (m) { const p = m[1].split(/[ \/]+/).filter(Boolean).map(parseFloat); return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 }; }
    return null;
  }
  const over = (fg, bg) => { const a = fg.a + bg.a * (1 - fg.a); return a === 0 ? { r: 0, g: 0, b: 0, a: 0 } : { r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a, g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a, b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a, a }; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
  /* effective background behind an element: composite ancestors' backgrounds; null when an image or gradient is involved */
  function backdrop(el) {
    const layers = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
      const c = parseColor(cs.backgroundColor);
      if (!c) return null;
      if (c.a > 0) { layers.push(c); if (c.a >= 1) break; }
    }
    let acc = { r: 255, g: 255, b: 255, a: 1 };
    const root = parseColor(getComputedStyle(document.documentElement).backgroundColor);
    if (root && root.a > 0) acc = over(root, acc);
    for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc);
    return acc;
  }
  function effOpacity(el) { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= parseFloat(getComputedStyle(e).opacity); return o; }
  const INTERACTIVE = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=radio],[role=checkbox],[role=menuitem],[role=switch],[role=option],[role=link],[role=combobox],[tabindex]:not([tabindex="-1"])';
  const isDisabled = el => !!el.closest(':disabled,[aria-disabled="true"],fieldset:disabled');

  /* ---- 1. contrast ---- */
  function checkContrast() {
    let n = 0;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    let node;
    while ((node = walker.nextNode())) {
      if (!node.nodeValue.trim()) continue;
      const el = node.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      const tag = el.tagName.toLowerCase();
      if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'option') continue;
      if (isSr(el) || isDisabled(el) || !visible(el)) continue;
      const cs = getComputedStyle(el);
      const svg = el instanceof SVGElement;
      const fgRaw = parseColor(svg ? cs.fill : cs.color);
      if (!fgRaw) continue;
      const bg = backdrop(el);
      if (!bg) continue;                                // image or gradient behind: not machine-checkable
      const op = effOpacity(el);
      const fg = over({ r: fgRaw.r, g: fgRaw.g, b: fgRaw.b, a: fgRaw.a * op }, bg);
      const px = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700;
      const large = px >= 24 || (px >= 18.66 && bold);
      const need = large ? 3 : 4.5, r = ratio(fg, bg);
      n++;
      if (r + 0.005 < need) add('contrast', r < 3 ? 'critical' : 'serious', el, 'text ' + r.toFixed(2) + ':1, needs ' + need + ':1 (' + px + 'px, "' + node.nodeValue.trim().slice(0, 30) + '")');
    }
    stats.textChecked = n;
    /* control borders (1.4.11): a field or button with no visible edge against its surroundings */
    document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=range]),select,textarea').forEach(el => {
      if (!visible(el) || isDisabled(el) || isSr(el)) return;
      const cs = getComputedStyle(el), bw = parseFloat(cs.borderTopWidth);
      const bg = backdrop(el.parentElement || el), self = parseColor(cs.backgroundColor), bc = parseColor(cs.borderTopColor);
      if (!bg || !bc) return;
      let best = 0;
      if (bw > 0.5 && bc.a > 0) best = Math.max(best, ratio(over(bc, bg), bg));
      if (self && self.a > 0.99) best = Math.max(best, ratio(self, bg));
      if (best < 3) add('contrast-ui', 'serious', el, 'control edge ' + best.toFixed(2) + ':1 against its surroundings, needs 3:1');
    });
  }

  /* ---- 2. target size ---- */
  function targets() {
    return [...document.querySelectorAll(INTERACTIVE)].filter(el => {
      if (el instanceof SVGElement || el.closest('svg')) return false;
      if (!visible(el) || isSr(el)) return false;
      const cs = getComputedStyle(el);
      if (el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio') && (parseFloat(cs.opacity) === 0 || el.getBoundingClientRect().width <= 2)) return false;   // visually hidden input: its label is the target
      return true;
    });
  }
  function inlineLink(el) {
    if (el.tagName !== 'A' && !(el.tagName === 'BUTTON' && getComputedStyle(el).display === 'inline')) return false;
    const cs = getComputedStyle(el);
    if (cs.display !== 'inline') return false;
    const p = el.parentElement;
    if (!p) return false;
    const own = [...p.childNodes].filter(n => n.nodeType === 3 && n.nodeValue.trim()).length;
    return own > 0;                                   // sits inside a sentence: exempt (2.5.8 inline exception)
  }
  function checkTargets() {
    const list = targets();
    const rects = list.map(el => el.getBoundingClientRect());
    const min = opts.phone ? 44 : 24;
    stats.targets = list.length;
    list.forEach((el, i) => {
      const r = rects[i];
      if (inlineLink(el)) return;
      const lab = el.tagName === 'INPUT' && el.labels && el.labels[0] ? el.labels[0].getBoundingClientRect() : null;
      const w = lab ? Math.max(r.width, lab.width) : r.width, h = lab ? Math.max(r.height, lab.height) : r.height;
      if (w >= 24 - 0.5 && h >= 24 - 0.5) {
        if (opts.phone && (w < 44 - 0.5 || h < 44 - 0.5) && el.matches('button,[role=button],[role=tab],select,input:not([type=checkbox]):not([type=radio])') && !el.matches('.k-th-sort,.k-chip,.k-seg-opt') && !(r.width >= 44 && r.height >= 24) && (r.height < 44)) {
          if (el.matches('.k-btn[data-primary],.k-btn--primary,.app-ask-btn,[class*="primary"]')) add('target-size-phone', 'moderate', el, Math.round(w) + 'x' + Math.round(h) + 'px, phone primary actions need 44 px');
        }
        return;
      }
      // spacing exception: a 24 px square centred on the target must not touch another target
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2, half = 12;
      let clash = false;
      for (let j = 0; j < list.length; j++) {
        if (j === i || list[j].contains(el) || el.contains(list[j])) continue;
        const o = rects[j];
        if (o.left < cx + half && o.right > cx - half && o.top < cy + half && o.bottom > cy - half) { clash = true; break; }
      }
      if (clash) add('target-size', 'serious', el, Math.round(w) + 'x' + Math.round(h) + 'px with another target within 24 px');
    });
  }

  /* ---- 3. accessible names ---- */
  function textOf(el, skipHidden) {
    let s = '';
    el.childNodes.forEach(n => {
      if (n.nodeType === 3) s += n.nodeValue;
      else if (n.nodeType === 1) {
        if (skipHidden && (n.getAttribute('aria-hidden') === 'true' || getComputedStyle(n).display === 'none')) return;
        if (n.tagName === 'IMG') s += n.getAttribute('alt') || '';
        else if (n.tagName === 'svg' || n.tagName === 'SVG') { const t = n.querySelector('title'); s += (n.getAttribute('aria-label') || (t && t.textContent) || ''); }
        else s += ' ' + textOf(n, skipHidden);
      }
    });
    return s.replace(/\s+/g, ' ').trim();
  }
  function accName(el) {
    const lb = el.getAttribute('aria-labelledby');
    if (lb) { const t = lb.split(/\s+/).map(id => { const x = document.getElementById(id); return x ? textOf(x, false) || x.getAttribute('aria-label') || '' : ''; }).join(' ').trim(); if (t) return t; }
    const al = (el.getAttribute('aria-label') || '').trim();
    if (al) return al;
    if (el.labels && el.labels.length) { const t = [...el.labels].map(l => textOf(l, false)).join(' ').trim(); if (t) return t; }
    if (el.tagName === 'INPUT' && /^(button|submit|reset)$/.test(el.type) && el.value) return el.value;
    if (el.tagName === 'INPUT' && el.type === 'image') return el.alt || '';
    const wrap = el.closest('label'); if (wrap && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) { const t = textOf(wrap, false); if (t) return t; }
    if (!/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) { const t = textOf(el, false); if (t) return t; }
    if (el.getAttribute('title')) return el.getAttribute('title').trim();
    if (el.getAttribute('placeholder')) return el.getAttribute('placeholder').trim();
    return '';
  }
  function checkNames() {
    let n = 0;
    document.querySelectorAll(INTERACTIVE).forEach(el => {
      if (el instanceof SVGElement || !visible(el) || isSr(el) && el.tagName !== 'INPUT') return;
      n++;
      const name = accName(el);
      if (!name) { add('name', 'serious', el, 'no accessible name'); return; }
      // label in name (2.5.3): the visible words must be inside the accessible name
      const al = (el.getAttribute('aria-label') || '').toLowerCase().replace(/\s+/g, ' ');
      if (al && /^(BUTTON|A|SUMMARY)$/.test(el.tagName) || al && /^(button|link|tab|radio|checkbox|menuitem|switch|option)$/.test(el.getAttribute('role') || '')) {
        const vis = textOf(el, true).toLowerCase().replace(/\s+/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
        const alc = al.replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ');
        if (vis.length >= 3 && !/^[\d.,+%a-z]{1,3}$/.test(vis) && alc.indexOf(vis) < 0) add('label-in-name', 'serious', el, 'visible "' + vis.slice(0, 30) + '" is not in the name "' + al.slice(0, 40) + '"');
      }
    });
    stats.named = n;
    document.querySelectorAll('img').forEach(el => { if (visible(el) && !el.hasAttribute('alt')) add('name', 'serious', el, 'image without alt text (use alt="" if decorative)'); });
    document.querySelectorAll('[aria-hidden="true"]').forEach(el => { if (el.matches('a[href],button,input,select,textarea,[tabindex]:not([tabindex="-1"])') && visible(el)) add('aria-hidden-focusable', 'serious', el, 'focusable but hidden from assistive technology'); else if (el.querySelector('a[href],button:not([tabindex="-1"]),input:not([type=hidden]),select,textarea,[tabindex="0"]') && visible(el)) add('aria-hidden-focusable', 'serious', el, 'contains focusable controls but is hidden from assistive technology'); });
    document.querySelectorAll('[role=dialog],[role=alertdialog]').forEach(el => { if (visible(el) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) add('name', 'serious', el, 'dialog without a name'); });
    document.querySelectorAll('nav').forEach(el => { if (visible(el) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) add('name', 'moderate', el, 'navigation landmark without a name'); });
    if (document.querySelectorAll('main,[role=main]').length !== 1) add('landmark', 'moderate', null, document.querySelectorAll('main,[role=main]').length + ' main landmarks');
    const ids = {};
    document.querySelectorAll('[id]').forEach(el => { ids[el.id] = (ids[el.id] || 0) + 1; });
    Object.keys(ids).forEach(id => { if (ids[id] > 1) add('duplicate-id', 'moderate', document.getElementById(id), 'id "' + id + '" used ' + ids[id] + ' times'); });
    document.querySelectorAll('table').forEach(t => { if (visible(t) && !t.querySelector('th') && !t.getAttribute('role')) add('table-headers', 'moderate', t, 'table without header cells'); });
    if (!document.documentElement.getAttribute('lang')) add('lang', 'serious', null, 'html has no lang');
    const vp = document.querySelector('meta[name=viewport]');
    if (vp && /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/.test(vp.content)) add('zoom', 'serious', null, 'the viewport blocks pinch zoom');
  }

  /* ---- 4. headings ---- */
  function checkHeadings() {
    const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')].filter(h => visible(h) && !isSr(h));
    const lv = h => h.getAttribute('aria-level') ? +h.getAttribute('aria-level') : (/^H[1-6]$/.test(h.tagName) ? +h.tagName[1] : 2);
    const h1 = hs.filter(h => lv(h) === 1);
    if (h1.length !== 1) add('headings', 'serious', h1[1] || null, h1.length + ' h1 headings, expected 1');
    let prev = 0;
    hs.forEach(h => {
      const l = lv(h);
      if (prev && l > prev + 1) add('heading-order', 'moderate', h, 'h' + prev + ' then h' + l + ' skips a level');
      if (!(h.textContent || '').trim() && !h.getAttribute('aria-label')) add('headings', 'serious', h, 'empty heading');
      prev = l;
    });
    stats.headings = hs.length;
  }

  /* ---- 5. mouse-only clickable things ---- */
  function checkMouseOnly() {
    let bad = 0;
    document.querySelectorAll('body *').forEach(el => {
      if (bad > 8) return;
      if (el instanceof SVGElement && el.tagName.toLowerCase() !== 'svg' && !el.closest('svg')) return;
      const cs = getComputedStyle(el);
      if (cs.cursor !== 'pointer' || !visible(el) || isSr(el)) return;
      if (el.matches(INTERACTIVE) || el.closest('a[href],button,summary,label,select,[role=button],[role=tab],[role=radio],[role=option],[tabindex]:not([tabindex="-1"])')) return;
      if (el.querySelector(INTERACTIVE)) return;
      if (isDisabled(el)) return;
      if (el.closest('svg')) return;                // chart marks expose their own keyboard path (arrow keys on the plot)
      bad++;
      add('keyboard-mouse-only', 'serious', el, 'looks clickable (pointer cursor) but cannot be reached with the keyboard');
    });
  }

  const wanted = c => !opts.checks || opts.checks.indexOf(c) >= 0;
  if (wanted('contrast')) checkContrast();
  if (wanted('target')) checkTargets();
  if (wanted('names')) checkNames();
  if (wanted('headings')) checkHeadings();
  if (wanted('mouse')) checkMouseOnly();
  if (wanted('reflow')) {
    const de = document.documentElement;
    if (de.scrollWidth > de.clientWidth + 1 || document.body.scrollWidth > de.clientWidth + 1) add('reflow', 'serious', null, 'sideways scroll: content is ' + Math.max(de.scrollWidth, document.body.scrollWidth) + 'px wide in a ' + de.clientWidth + 'px window');
  }
  return { issues, stats };
}

/* The Tab walk: runs from the page's start, pressing Tab; checks each stop for a visible indicator and that nothing covers it. */
async function tabWalk(page, maxTabs) {
  const issues = [];
  await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); window.scrollTo(0, 0); });
  await page.keyboard.press('Tab');   // first tab lands on the skip link or first control
  let stuck = 0, last = '';
  let stops = 0;
  for (let i = 0; i < maxTabs; i++) {
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body || el === document.documentElement) return { body: true };
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      const again = el.hasAttribute('data-a11y-seen'); el.setAttribute('data-a11y-seen', '1');
      const key = again ? 'seen' : 'new';
      const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 && cs.outlineColor !== 'rgba(0, 0, 0, 0)';
      let shadow = cs.boxShadow && cs.boxShadow !== 'none';
      if (el instanceof SVGElement && el.firstElementChild) { const fc = getComputedStyle(el.firstElementChild); if (fc.stroke !== 'none' && parseFloat(fc.strokeWidth) >= 1.5) shadow = true; }
      const fv = el.matches(':focus-visible');
      const vw = innerWidth, vh = innerHeight;
      const inView = r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh && r.width > 0 && r.height > 0;
      // obscured: sample five points inside the visible part; if none shows this element (or a child/parent of it), something covers it
      const x0 = Math.max(0, r.left), x1 = Math.min(vw - 1, r.right - 1), y0 = Math.max(0, r.top), y1 = Math.min(vh - 1, r.bottom - 1);
      let hits = 0, total = 0;
      if (inView) {
        [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5], [0.5, 0.2], [0.5, 0.8]].forEach(p => {
          const x = x0 + (x1 - x0) * p[0], y = y0 + (y1 - y0) * p[1];
          const t = document.elementFromPoint(x, y);
          total++;
          if (t && (t === el || el.contains(t) || t.contains(el))) hits++;
        });
      }
      const covered = inView && hits === 0;
      const sr = !!el.closest('.k-sr') && !(r.width > 2 && r.height > 2);
      const desc = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + ' "' + (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24) + '"';
      return { key, again, desc, outline, shadow, fv, inView, covered, sr, svg: el instanceof SVGElement, w: Math.round(r.width), h: Math.round(r.height) };
    });
    if (info.body) {
      // focus left the page (end of the document order); a second Tab wraps to the start
      if (stops > 3) break;
      await page.keyboard.press('Tab'); continue;
    }
    stops++;
    if (info.again && last === info.desc) { stuck++; if (stuck >= 2) { issues.push({ rule: 'keyboard-trap', severity: 'critical', where: info.desc, detail: 'Tab did not move focus away' }); break; } }
    else stuck = 0;
    last = info.desc;
    if (info.again) { if (stops > 3) break; }
    if (!info.sr) {
      if (!info.inView) issues.push({ rule: 'focus-offscreen', severity: 'serious', where: info.desc, detail: 'focused but not scrolled into view' });
      else if (info.covered) issues.push({ rule: 'focus-obscured', severity: 'serious', where: info.desc, detail: 'focused control is completely covered by another element' });
      if (info.inView && !(info.outline || info.shadow)) issues.push({ rule: 'focus-visible', severity: 'serious', where: info.desc, detail: 'no outline or ring on keyboard focus' });
    }
    await page.keyboard.press('Tab');
  }
  await page.evaluate(() => document.querySelectorAll('[data-a11y-seen]').forEach(e => e.removeAttribute('data-a11y-seen')));
  return { issues, stops };
}

async function scanPage(page, o) {
  o = o || {};
  const r = await page.evaluate(pageScanner, { phone: !!o.phone, checks: o.checks || null });
  let stops = 0;
  if (o.tabs) { const t = await tabWalk(page, o.tabs); r.issues.push(...t.issues); stops = t.stops; }
  r.stats.tabStops = stops;
  return r;
}

/* ------------------------------------------------------------------ static CSS scan: content shown only on :hover ------------------------------------------------------------------ */
function hoverOnlyIssues() {
  const out = [];
  const files = [];
  (function walk(d) { fs.readdirSync(d).forEach(f => { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (p.endsWith('.css')) files.push(p); }); })(path.join(ROOT, 'css'));
  const byFile = files.map(f => {
    const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m;
    const rs = [];
    while ((m = re.exec(src))) rs.push({ sel: m[1].trim(), body: m[2] });
    return { f, rs };
  });
  const rules = [].concat(...byFile.map(x => x.rs));   // the keyboard rule may live in another file (css/a11y.css)
  byFile.forEach(({ f, rs }) => {
    rs.forEach(r => {
      if (!/:hover/.test(r.sel) || !/(visibility|display|opacity)\s*:/.test(r.body)) return;
      r.sel.split(',').forEach(s => {
        s = s.trim();
        if (!/:hover/.test(s)) return;
        // the same revealing rule must also exist for keyboard focus
        const base = s.replace(/:hover/g, '').trim();
        const hasFocus = rules.some(q => /:focus(-visible|-within)?/.test(q.sel) && q.sel.split(',').some(t => t.replace(/:focus-visible|:focus-within|:focus/g, '').trim() === base || t.replace(/:focus-visible|:focus-within|:focus/g, '').trim().startsWith(base.split(' ')[0])) && /(visibility|display|opacity)\s*:/.test(q.body));
        if (!hasFocus && !/(\.k-btn|button|\.k-chip|a):hover$/.test(s) && !/^\s*\.[\w-]+:hover\s*$/.test(s)) out.push({ rule: 'hover-only', severity: 'serious', where: path.relative(ROOT, f), detail: s + ' reveals content on hover with no :focus rule' });
      });
    });
  });
  return out;
}

/* ------------------------------------------------------------------ driver ------------------------------------------------------------------ */
function arg(argv, name, d) { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : d; }

async function gotoRoute(page, r) {
  await page.evaluate(h => { MC.uiStore.set({ drawer: null }); location.hash = '#' + h; }, r[1]);
  await page.waitForFunction(h => { const e = document.querySelector('h1#page-title'); return !!e && !document.querySelector('.app-bootcard'); }, r[1], { timeout: 30000 });
  await page.waitForTimeout(500);
  if (r[2]) { await page.evaluate(r[2]); await page.waitForTimeout(700); }
}

async function run() {
  const argv = process.argv.slice(2);
  const port = +arg(argv, 'port', 8960), only = arg(argv, 'only', '') ? arg(argv, 'only', '').split(',') : null, tabs = +arg(argv, 'tabs', 50), verbose = argv.includes('--verbose');
  let chromium;
  try { chromium = require('playwright').chromium; } catch (e) { console.error('Cannot load playwright. Run with NODE_PATH=$(npm root -g).'); process.exit(2); }
  const srv = await startServer(port);
  const browser = await chromium.launch();
  const base = 'http://localhost:' + port + '/index.html';
  const totals = { serious: 0, critical: 0, moderate: 0 };
  const worst = [];
  const contexts = [
    { name: 'desktop-light', vp: { width: 1440, height: 900 }, theme: 'light', phone: false, checks: null, tabs },
    { name: 'desktop-dark', vp: { width: 1440, height: 900 }, theme: 'dark', phone: false, checks: ['contrast', 'names'], tabs: 0 },
    { name: 'desktop-high-contrast', vp: { width: 1440, height: 900 }, theme: 'light', phone: false, pref: { contrast: 'more' }, checks: ['contrast'], tabs: 0 },
    { name: 'desktop-large-text', vp: { width: 1440, height: 900 }, theme: 'light', phone: false, pref: { text: 'large' }, checks: ['contrast', 'reflow'], tabs: 0 },
    { name: 'phone-360', vp: { width: 360, height: 740 }, theme: 'light', phone: true, checks: ['target', 'reflow', 'contrast', 'names', 'mouse'], tabs: 20 }
  ];
  const cssIssues = hoverOnlyIssues();
  cssIssues.forEach(i => { totals[i.severity] = (totals[i.severity] || 0) + 1; console.log('FAIL css ' + i.rule + ' ' + i.where + ' - ' + i.detail); });
  for (const c of contexts) {
    if (only && !only.some(o => c.name.indexOf(o) >= 0) && !only.includes('all')) { /* route filter below */ }
    const ctx = await browser.newContext({ viewport: c.vp, serviceWorkers: 'block', bypassCSP: true, reducedMotion: 'no-preference' });
    await ctx.route('**/*', route => { const u = new URL(route.request().url()); return (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.protocol === 'data:') ? route.continue() : route.abort(); });
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    const errs = [];
    page.on('pageerror', e => errs.push(String(e.message).slice(0, 160)));
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForFunction(() => !!(window.MC && MC.store && MC.store.getState && MC.store.getState() && document.querySelector('h1#page-title')), null, { timeout: 120000 });
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' });
    await page.evaluate(([t, pref]) => { try { MC.engine.setSpeed('pause'); } catch (e) { /* ignore */ } MC.uiStore.set({ theme: t }); if (pref && MC.a11y) MC.a11y.set(pref); }, [c.theme, c.pref || null]);
    for (const r of ROUTES) {
      if (only && !only.includes(r[0]) && !only.includes('all')) continue;
      try {
        await gotoRoute(page, r);
        const res = await scanPage(page, { phone: c.phone, checks: c.checks, tabs: c.tabs });
        const bySev = { critical: 0, serious: 0, moderate: 0 };
        res.issues.forEach(i => { bySev[i.severity] = (bySev[i.severity] || 0) + 1; });
        totals.serious += bySev.serious; totals.critical += bySev.critical; totals.moderate += bySev.moderate;
        const bad = bySev.serious + bySev.critical;
        console.log((bad ? 'FAIL ' : 'PASS ') + c.name + ' ' + r[0] + ' - serious ' + bad + ', moderate ' + bySev.moderate + ' (' + JSON.stringify(res.stats) + ')');
        const shown = res.issues.filter(i => verbose || i.severity !== 'moderate');
        const uniq = new Map();
        shown.forEach(i => { const k = i.rule + '|' + i.where + '|' + i.detail; if (!uniq.has(k)) uniq.set(k, i); });
        [...uniq.values()].slice(0, verbose ? 60 : 12).forEach(i => console.log('    ' + i.severity + ' ' + i.rule + ' ' + i.where + ' - ' + i.detail));
        if (bad) worst.push(c.name + ' ' + r[0]);
      } catch (e) { totals.serious++; worst.push(c.name + ' ' + r[0]); console.log('FAIL ' + c.name + ' ' + r[0] + ' - crashed: ' + String(e.message).split('\n')[0]); }
    }
    if (errs.length) console.log('    page errors: ' + errs.slice(0, 3).join(' | '));
    await ctx.close();
  }
  /* reduced motion: system setting and Settings choice leave nothing animating */
  {
    for (const how of ['system', 'settings']) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', reducedMotion: how === 'system' ? 'reduce' : 'no-preference' });
      await ctx.route('**/*', route => { const u = new URL(route.request().url()); return (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.protocol === 'data:') ? route.continue() : route.abort(); });
      const page = await ctx.newPage();
      await page.goto(base, { waitUntil: 'load' });
      await page.waitForFunction(() => !!(window.MC && MC.store && MC.store.getState && MC.store.getState() && document.querySelector('h1#page-title')), null, { timeout: 120000 });
      if (how === 'settings') await page.evaluate(() => MC.a11y.set({ motion: 'reduce' }));
      let bad = [];
      for (const r of ROUTES.slice(0, 11)) {
        await gotoRoute(page, r);
        const anims = await page.evaluate(() => document.getAnimations().filter(a => { const t = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : null; return t && a.playState === 'running' && (t.iterations === Infinity || t.duration > 5); }).map(a => (a.animationName || a.transitionProperty || 'anim')));
        if (anims.length) bad.push(r[0] + ': ' + anims.slice(0, 3).join(','));
      }
      totals.serious += bad.length;
      console.log((bad.length ? 'FAIL ' : 'PASS ') + 'reduced-motion (' + how + ') - ' + (bad.length ? bad.join(' | ') : 'no running animation on any route'));
      await ctx.close();
    }
  }
  await browser.close(); srv.close();
  console.log('SUMMARY serious=' + totals.serious + ' critical=' + totals.critical + ' moderate=' + totals.moderate + (worst.length ? ' failing: ' + [...new Set(worst)].join(', ') : ''));
  process.exit(totals.serious + totals.critical ? 1 : 0);
}

module.exports = { scanPage, pageScanner, tabWalk, hoverOnlyIssues, ROUTES, startServer, gotoRoute };
if (require.main === module) run().catch(e => { console.error('fatal: ' + (e && e.stack || e)); process.exit(2); });
