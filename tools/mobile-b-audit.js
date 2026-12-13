/* Phone standard audit for Lane B screens (making things, data, settings; docs: the mobile round brief).
   `audit` runs inside the page (page.evaluate('(' + audit.toString() + ')(opts)')) and only measures:
     over     px the page is wider than the window (documentElement and body scrollWidth)
     small    visible controls under 44 x 44 (inline links in a sentence, and the frame being designed, are exempt)
     tiny     visible text under 12 px, after zoom
     inputs   text fields under 16 px, after zoom (stops iOS zooming on focus)
     fixed    fixed elements that sit on top of each other
     off      content that runs past the right edge outside a scroller
     tight    controls closer than 8 px (controls inside one segmented group or tab list are one control)
   The designed frame (the phone, the ad, the form being built) is content, not chrome: pass its selector in opts.frame. */
'use strict';
function audit(opts) {
  opts = opts || {};
  var vw = window.innerWidth, vh = window.innerHeight, frameSel = opts.frame || '';
  var out = { over: 0, small: [], tiny: [], inputs: [], fixed: [], off: [], tight: [] };
  var de = document.documentElement;
  out.over = Math.max(0, de.scrollWidth - vw - 1, document.body.scrollWidth - vw - 1);
  function zoomOf(e) { var z = 1; for (var q = e; q && q.nodeType === 1; q = q.parentElement) { var v = parseFloat(getComputedStyle(q).zoom); if (v > 0) z *= v; } return z; }
  function isFixed(e) { for (var q = e; q && q.nodeType === 1; q = q.parentElement) if (getComputedStyle(q).position === 'fixed') return true; return false; }
  function inFrame(e) { return !!(frameSel && e.closest(frameSel)); }
  function vis(e) {
    var cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    var r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
    for (var p = e; p && p !== document.documentElement; p = p.parentElement) { if (p.hidden || p.hasAttribute('inert') || getComputedStyle(p).display === 'none' || getComputedStyle(p).visibility === 'hidden') return false; }
    return true;
  }
  function clippedAway(e, r) {   /* scrolled out of a scroller: not on screen */
    for (var p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      var cs = getComputedStyle(p);
      if (/(auto|scroll|hidden|clip)/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 1) { var pr = p.getBoundingClientRect(); if (r.left >= pr.right - 1 || r.right <= pr.left + 1) return true; }
    }
    return false;
  }
  function label(e) { var s = e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''); var t = (e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 22); return s + (t ? ' "' + t + '"' : ''); }
  var sel = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch],[role=option]';
  var boxes = [];
  Array.prototype.slice.call(document.querySelectorAll(sel)).forEach(function (e) {
    if (e.closest('[inert]') || e.disabled || !vis(e) || inFrame(e)) return;
    var r = e.getBoundingClientRect();
    if (clippedAway(e, r)) return;
    var cs = getComputedStyle(e);
    if (e.tagName === 'A' && cs.display === 'inline') return;   /* a link inside a sentence */
    if (e.closest('.k-sr, .sr-only') ) return;
    if ((e.type === 'checkbox' || e.type === 'radio') && e.labels && e.labels.length) { var lr = e.labels[0].getBoundingClientRect(); if (lr.height >= 1) r = { left: Math.min(r.left, lr.left), right: Math.max(r.right, lr.right), top: Math.min(r.top, lr.top), bottom: Math.max(r.bottom, lr.bottom), width: Math.max(r.right, lr.right) - Math.min(r.left, lr.left), height: Math.max(r.bottom, lr.bottom) - Math.min(r.top, lr.top) }; }
    boxes.push({ e: e, r: r });
    if (r.width < 43.5 || r.height < 43.5) out.small.push(label(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  });
  var GROUP = '[role=tablist],[role=radiogroup],.k-seg,[role=group],[role=toolbar],nav';
  for (var i = 0; i < boxes.length; i++) for (var j = i + 1; j < boxes.length; j++) {
    var a = boxes[i], b = boxes[j];
    if (a.e.contains(b.e) || b.e.contains(a.e) || isFixed(a.e) !== isFixed(b.e)) continue;
    var ga = a.e.closest(GROUP); if (ga && ga === b.e.closest(GROUP)) continue;
    var dx = Math.max(0, a.r.left - b.r.right, b.r.left - a.r.right), dy = Math.max(0, a.r.top - b.r.bottom, b.r.top - a.r.bottom);
    var ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (ox > 3 && oy > 3) { out.tight.push('overlap ' + label(a.e) + ' / ' + label(b.e)); continue; }
    if ((dx > 0 && dy > 0) || ox < 0 && oy < 0) continue;
    var g = dx > 0 ? (oy > 0 ? dx : 99) : (ox > 0 ? dy : 99);
    if (g < 7.5) out.tight.push(Math.round(g) + 'px ' + label(a.e) + ' / ' + label(b.e));
  }
  var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), seen = new Set(), n;
  while ((n = walker.nextNode())) {
    if (!n.nodeValue.trim()) continue; var el = n.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
    if (el.closest('script,style,svg,[inert],.k-sr,.sr-only') || inFrame(el) || !vis(el)) continue;
    var fs = parseFloat(getComputedStyle(el).fontSize) * zoomOf(el);
    if (fs > 0 && fs < 11.99) out.tiny.push(label(el) + ' ' + fs.toFixed(1) + 'px');
  }
  Array.prototype.slice.call(document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=range]):not([type=color]):not([type=file]),select,textarea')).forEach(function (e) {
    if (e.closest('[inert]') || !vis(e) || inFrame(e)) return;
    var fs = parseFloat(getComputedStyle(e).fontSize) * zoomOf(e); if (fs < 15.95) out.inputs.push(label(e) + ' ' + fs.toFixed(1) + 'px');
  });
  var fixed = Array.prototype.slice.call(document.querySelectorAll('body *')).filter(function (e) { return getComputedStyle(e).position === 'fixed' && vis(e) && !e.closest('[inert]'); })
    .filter(function (e) { var r = e.getBoundingClientRect(); return !(r.width >= vw - 1 && r.height >= vh - 1) && !/overlay|backdrop|scrim|layer|veil/.test(String(e.className)); });
  var top = fixed.filter(function (e) { return !fixed.some(function (o) { return o !== e && o.contains(e); }); });
  for (var x = 0; x < top.length; x++) for (var y = x + 1; y < top.length; y++) {
    var p1 = top[x].getBoundingClientRect(), p2 = top[y].getBoundingClientRect();
    if (Math.min(p1.right, p2.right) - Math.max(p1.left, p2.left) > 2 && Math.min(p1.bottom, p2.bottom) - Math.max(p1.top, p2.top) > 2) out.fixed.push(label(top[x]) + ' x ' + label(top[y]));
  }
  Array.prototype.slice.call(document.body.querySelectorAll('*')).forEach(function (e) {
    var r = e.getBoundingClientRect(); if (r.width < 2 || (r.right <= vw + 1.5 && r.left >= -1.5) || !vis(e) || inFrame(e)) return;
    if (e.closest('svg') && e.tagName.toLowerCase() !== 'svg') return;
    for (var p = e.parentElement; p; p = p.parentElement) { var c = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(c.overflowX)) { var pr = p.getBoundingClientRect(); if (pr.right <= vw + 1.5 && pr.left >= -1.5) return; } }
    if (getComputedStyle(e).position === 'fixed' && r.left >= -1.5 && r.right <= vw + 1.5) return;
    if (!e.children.length || /^(img|canvas|table|svg|input|button)$/i.test(e.tagName)) out.off.push(label(e) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
  });
  out.off = out.off.slice(0, 8);
  return out;
}
/* the frame being designed: content, not chrome */
audit.FRAME = '.bld-phone, .st-frame, .bx-frame, .bx-search, .bx-part, #bf-frame, #bf-thanks, #ons-stage, iframe,   .cpl-pin, .cpv-f';   /* the things being designed, and the critique pins (their ::after gives them a 44 px hit area) */

/* ---------------------------------------------------------------------------------------------------------------
   The Lane B screens. Each setup(page) leaves the app on that screen, ready to measure (Playwright page, app booted). */
const sleep = (page, ms) => page.waitForTimeout(ms || 600);
const nav = (route, focus) => async page => { await page.evaluate(([r, f]) => MC.nav.go(r, f), [route, focus]); await sleep(page, 700); };
const studio = (kind, tpl) => async page => {
  await page.evaluate(([k, t]) => MC.studio.open({ design: MC.channels.isChannelKind(k) ? MC.channels.fromTemplate(k, t, MC.store.getState()) : undefined, kind: k }), [kind, tpl]);
  await page.waitForSelector('#st-host .st-root', { timeout: 10000 }); await sleep(page, 800);
};
const askPane = async (p, text) => { if (!(await p.locator('#cp-pane-builder').count())) await p.click('#cp-toggle-builder'); await p.waitForSelector('#cp-in-builder'); await p.fill('#cp-in-builder', text); await p.keyboard.press('Enter'); await sleep(p, 900); };
const SCREENS = [
  { id: 'sms', area: 'builder', setup: studio('sms', 'offer') },
  { id: 'push', area: 'builder', setup: studio('push', 'offer') },
  { id: 'email', area: 'builder', setup: async p => { await p.evaluate(() => MC.studio.open({ kind: 'email' })); await p.waitForSelector('#st-host .st-root'); await sleep(p, 900); } },
  { id: 'social', area: 'builder', setup: studio('social', 'launch') },
  { id: 'search-ad', area: 'builder', setup: studio('ad-search', 'brand') },
  { id: 'display-ad', area: 'builder', setup: studio('ad-display', 'brand') },
  { id: 'form', area: 'builder', setup: async p => { await p.evaluate(() => MC.studio.openForm({ formId: MC.forms.forms(MC.store.getState())[0].id })); await p.waitForSelector('.bf-root'); await sleep(p, 800); } },
  { id: 'web-popup', area: 'builder', setup: async p => { await p.evaluate(() => MC.studio.open({ kind: 'web' })); await p.waitForSelector('#st-host .st-root'); await sleep(p, 900); } },
  { id: 'in-app', area: 'builder', setup: async p => { await p.evaluate(() => MC.studio.open({ kind: 'inapp' })); await p.waitForSelector('#st-host .st-root'); await sleep(p, 900); } },
  { id: 'landing-page', area: 'builder', setup: async p => { await p.evaluate(() => MC.studio.open({ kind: 'page' })); await p.waitForSelector('#st-host .st-root'); await sleep(p, 900); } },
  { id: 'site-page', area: 'builder', setup: async p => { await p.evaluate(() => { const s = MC.sites.sites(MC.store.getState())[0]; MC.studio.sitepage.open(s.id, MC.sites.pages(s)[1].id); }); await p.waitForSelector('#st-host .st-root'); await sleep(p, 900); } },
  { id: 'agent-sheet', area: 'builder', setup: async p => { await studio('push', 'offer')(p); await p.click('#cp-toggle-builder'); await sleep(p, 700); } },
  { id: 'do-it-for-me-ledger', area: 'builder', setup: async p => {
    await p.evaluate(() => { const d = MC.channels.fromTemplate('sms', 'offer', MC.store.getState()); d.fields.text = ''; d.fields.sender = ''; d.fields.optOut = ''; const r = MC.store.dispatch({ type: 'studio/save', payload: { design: d } }); MC.studio.open({ designId: r.created[0], kind: 'sms' }); });
    await sleep(p, 800); if (!(await p.locator('#cp-pane-builder').count())) await p.click('#cp-toggle-builder');
    await p.waitForSelector('#cp-delegate'); await p.fill('#cp-in-builder', 'write the whole text for the weekend jacket sale, 20% off, ends Sunday'); await p.click('#cp-delegate'); await sleep(p, 1200); } },
  { id: 'variants-grid', area: 'builder', setup: async p => { await studio('push', 'offer')(p); await askPane(p, 'make three versions of the title'); await p.waitForSelector('#cp-variants', { timeout: 6000 }).catch(() => {}); await sleep(p, 500); } },
  { id: 'critique-pins', area: 'builder', setup: async p => { await p.evaluate(() => { const d = MC.channels.fromTemplate('ad-display', 'feed', MC.store.getState()); d.fields.cta = 'Buy'; d.fields.imageId = ''; MC.studio.open({ design: d, kind: 'ad-display' }); }); await p.waitForSelector('#st-save'); await p.click('#st-save'); await sleep(p, 900); } },
  { id: 'content-new-drawer', area: 'page', sheet: '#ch-drawer', setup: async p => { await p.evaluate(() => MC.nav.go('content', { home: 1 })); await sleep(p, 600); await p.click('#ct-new'); await p.waitForSelector('#ch-drawer'); await sleep(p, 500); } },
  { id: 'content-hub', area: 'page', setup: nav('content', { home: 1 }) },
  { id: 'content-brand', area: 'page', setup: nav('content', { tab: 'brand' }) },
  { id: 'content-assets', area: 'page', setup: nav('content', { tab: 'assets' }) },
  { id: 'forms-list', area: 'page', setup: nav('content', { tab: 'forms' }) },
  { id: 'sites-list', area: 'page', setup: nav('content', { tab: 'sites' }) },
  ...['model', 'sources', 'identity', 'quality', 'destinations', 'governance'].map(t => ({ id: 'data-' + t, area: 'page', setup: nav('data', t) })),
  { id: 'agents', area: 'page', setup: nav('agents') },
  { id: 'help', area: 'page', sheet: '#help-drawer', setup: async p => { await p.evaluate(() => MC.uiStore.set(() => ({ drawer: 'help', helpTab: 'screen' }))); await sleep(p, 700); } },
  ...['workspace', 'appearance', 'people', 'measurement', 'usage', 'notifications', 'agents', 'reset', 'connections', 'sending', 'compliance', 'roles', 'security', 'retention', 'export', 'limits', 'developers', 'data', 'golive'].map(t => ({ id: 'settings-' + t, area: 'page', setup: nav('settings', t) })),
];
/* leave whatever is open so the next screen starts clean */
async function reset(page) {
  await page.evaluate(() => { try { MC.studio.close(); } catch (e) { /* none */ } try { MC.studio.closeForm(); } catch (e) { /* none */ } try { MC.uiStore.set(() => ({ drawer: null })); } catch (e) { /* none */ } location.hash = '#home'; window.scrollTo(0, 0); });
  await sleep(page, 350);
}
module.exports = { audit: audit, SCREENS: SCREENS, reset: reset };

