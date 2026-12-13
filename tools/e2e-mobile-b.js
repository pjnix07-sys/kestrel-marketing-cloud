/* e2e group mobile-b: making things, data, settings and installing, on a phone (docs: the mobile round brief, Lane B).
   Called from tools/e2e.js with the suite's own helpers. Install: the manifest parses, its icons load, the theme-colour and
   apple tags are there, there is no service worker. Phone: every builder (through the shared shell), the agent sheet, the
   "Do it for me" ledger, the variants grid, critique pins, the Content hub and its New sheet, Data, Forms and Sites lists,
   every Settings section, Agents and Help, at 360 and 390 (and one builder on its side) meet the standard:
   no sideways scroll, 44 px targets, 12 px text, 16 px inputs, fixed bars that do not sit on each other, nothing side by side. */
'use strict';
const fs = require('fs'), path = require('path');
const lib = require('./mobile-b-audit.js');
const ROOT = path.join(__dirname, '..');

module.exports = async function secMobileB(h) {
  const { newCtx, openApp, closeCtx, check, warn } = h;
  const list = a => a.slice(0, 3).join(' | ');

  /* ---------- installable app ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'home');
      const head = await page.evaluate(() => ({
        manifest: (document.querySelector('link[rel="manifest"]') || {}).href || '',
        apple: (document.querySelector('link[rel="apple-touch-icon"]') || {}).href || '',
        theme: [...document.querySelectorAll('meta[name="theme-color"]')].map(m => ({ c: m.getAttribute('content'), media: m.getAttribute('media') })),
        cap: (document.querySelector('meta[name="apple-mobile-web-app-capable"]') || {}).content || '',
        bar: (document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]') || {}).content || '',
        vp: (document.querySelector('meta[name="viewport"]') || {}).content || '',
        csp: (document.querySelector('meta[http-equiv="Content-Security-Policy"]') || {}).content || '',
      }));
      check('mobile-b install: the page links a manifest and an apple-touch-icon', /manifest\.webmanifest/.test(head.manifest) && /apple-touch-icon\.png/.test(head.apple), head.manifest + ' ' + head.apple, page);
      check('mobile-b install: theme-colour for light and dark (by media), and the iOS standalone tags', head.theme.some(t => /light/.test(t.media || '') && /^#[0-9A-F]{6}$/i.test(t.c)) && head.theme.some(t => /dark/.test(t.media || '') && /^#[0-9A-F]{6}$/i.test(t.c)) && head.cap === 'yes' && !!head.bar, JSON.stringify(head.theme) + ' ' + head.cap + ' ' + head.bar, page);
      check('mobile-b install: the viewport covers the notch and lets the keyboard resize the page; the CSP lets the manifest load', /viewport-fit=cover/.test(head.vp) && /interactive-widget=resizes-content/.test(head.vp) && /manifest-src 'self'/.test(head.csp), head.vp, page);
      const man = await page.evaluate(async u => { const r = await fetch(u); const j = await r.json(); return { ok: r.ok, type: r.headers.get('content-type'), j }; }, head.manifest);
      const j = man.j || {};
      check('mobile-b install: the manifest parses and says what the app is', man.ok && j.name === 'Marketing Cloud' && !!j.short_name && j.start_url === '.' && j.scope === '.' && j.display === 'standalone' && /^#[0-9A-F]{6}$/i.test(j.background_color) && /^#[0-9A-F]{6}$/i.test(j.theme_color), JSON.stringify(j).slice(0, 200), page);
      const icons = j.icons || [];
      const sizes = await page.evaluate(async list => Promise.all(list.map(async i => { const r = await fetch(i.src); const b = await r.blob(); const bm = await createImageBitmap(b); return { src: i.src, ok: r.ok, type: b.type, w: bm.width, h: bm.height, want: i.sizes, purpose: i.purpose }; })), icons);
      check('mobile-b install: icons 192 and 512 and a maskable 512 load (no 404) at the size they claim, as PNG', sizes.length >= 3 && sizes.every(s => s.ok && s.type === 'image/png' && s.want === s.w + 'x' + s.h) && sizes.some(s => s.w === 192) && sizes.some(s => s.w === 512 && s.purpose === 'any') && sizes.some(s => s.w === 512 && /maskable/.test(s.purpose || '')), JSON.stringify(sizes.map(s => [s.src, s.w, s.h, s.purpose])), page);
      const touch = await page.evaluate(async u => { const r = await fetch(u); const bm = await createImageBitmap(await r.blob()); return { ok: r.ok, w: bm.width }; }, head.apple);
      check('mobile-b install: the apple-touch-icon is a 180 px PNG', touch.ok && touch.w === 180, JSON.stringify(touch), page);
      const reg = await page.evaluate(async () => navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0);
      const reads = fs.readdirSync(path.join(ROOT, 'js'), { recursive: true }).filter(f => /\.js$/.test(f)).some(f => /serviceWorker\s*\.\s*register/.test(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8')));
      check('mobile-b install: no service worker (assets stay cache-busted by ?v=)', reg === 0 && !reads && !fs.existsSync(path.join(ROOT, 'sw.js')), 'registrations ' + reg, page);
      /* the browser bar follows an explicit theme choice, and goes back to the system's */
      const th = await page.evaluate(() => { const get = () => [...document.querySelectorAll('meta[name="theme-color"]')].map(m => m.getAttribute('content') + '@' + m.getAttribute('media')); MC.uiStore.applyTheme('dark'); const d = get(); MC.uiStore.applyTheme('light'); const l = get(); MC.uiStore.applyTheme(null); return { d, l, back: get() }; });
      check('mobile-b install: choosing Dark or Light in Settings sets the theme-colour, System hands it back to the media queries', th.d.every(x => /^#0E1C27@all$/i.test(x)) && th.l.every(x => /^#E6ECEE@all$/i.test(x)) && th.back.some(x => /prefers-color-scheme: dark/.test(x)) && th.back.some(x => /prefers-color-scheme: light/.test(x)), JSON.stringify(th), page);
      const css = fs.readFileSync(path.join(ROOT, 'css/mobile.css'), 'utf8');
      check('mobile-b install: standalone and notched phones keep clear of the status bar and home indicator (safe-area insets in the phone CSS)', /safe-area-inset-top/.test(css) && /safe-area-inset-bottom/.test(css) && /display-mode: standalone/.test(css), '', page);
      await page.close();
    } finally { await closeCtx(ctx); }
  }

  /* ---------- the phone standard, screen by screen ---------- */
  const sizes = [[360, 740], [390, 844]];
  for (const [w, hh] of sizes) {
    const ctx = await newCtx({ viewport: { width: w, height: hh }, dsf: 1, touch: true });
    try {
      const { page } = await openApp(ctx, 'content');
      for (const sc of lib.SCREENS) {
        try {
          await lib.reset(page); await sc.setup(page);
          const m = await page.evaluate('(' + lib.audit.toString() + ')(' + JSON.stringify({ frame: lib.audit.FRAME }) + ')');
          const bad = [m.over > 0 ? 'sideways scroll ' + m.over + 'px' : '', m.small.length ? 'small: ' + list(m.small) : '', m.tiny.length ? 'text: ' + list(m.tiny) : '', m.inputs.length ? 'inputs: ' + list(m.inputs) : '',
            m.fixed.length ? 'fixed: ' + list(m.fixed) : '', m.off.length ? 'cut off: ' + list(m.off) : ''].filter(Boolean);
          let extra = '';
          if (sc.area === 'builder') {   /* the frame comes first and nothing sits beside it */
            const lay = await page.evaluate(() => { const wk = document.querySelector('#st-host .st-work, .bf-root .st-work, .st-root .st-work'); if (!wk) return null; const r = wk.getBoundingClientRect(); const kids = [...wk.children].filter(e => getComputedStyle(e).position !== 'fixed' && getComputedStyle(e).position !== 'absolute' && e.getBoundingClientRect().height > 20); const l0 = kids[0] ? kids[0].getBoundingClientRect().left : 0; return { top: r.top, vh: innerHeight, side: kids.filter(e => Math.abs(e.getBoundingClientRect().left - l0) > 2).length }; });
            if (lay && (lay.top > lay.vh * 0.36 || lay.side)) extra = 'frame starts at ' + Math.round(lay.top) + 'px of ' + lay.vh + ', ' + lay.side + ' pane(s) beside it';
          }
          if (sc.sheet) {   /* a sheet: full width, fits the screen, scrolls inside */
            const sh = await page.evaluate(sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, vw: innerWidth, vh: innerHeight }; }, sc.sheet);
            if (!sh || sh.w < sh.vw - 1 || sh.h > sh.vh + 1) extra = (extra ? extra + '; ' : '') + 'not a full-width sheet ' + JSON.stringify(sh);
          }
          const all = bad.concat(extra ? [extra] : []);
          await check(`mobile-b ${sc.id} @${w}: fits, 44 px targets, 12 px text, 16 px inputs, bars clear` + (sc.area === 'builder' ? ', frame first' : ''), all.length === 0, all.join(' ; ') || 'ok', page);
        } catch (e) { await check(`mobile-b ${sc.id} @${w}: opened`, false, String(e.message).slice(0, 200), page); }
      }
      await lib.reset(page);
      await page.close();
    } finally { await closeCtx(ctx); }
  }

  /* ---------- a builder on its side ---------- */
  {
    const ctx = await newCtx({ viewport: { width: 844, height: 390 }, dsf: 1, touch: true });
    try {
      const { page } = await openApp(ctx, 'content');
      for (const sc of lib.SCREENS.filter(s => ['sms', 'email', 'form'].includes(s.id))) {
        await lib.reset(page); await sc.setup(page);
        const m = await page.evaluate('(' + lib.audit.toString() + ')(' + JSON.stringify({ frame: lib.audit.FRAME }) + ')');
        const top = await page.evaluate(() => { const wk = document.querySelector('.st-root .st-work'); const r = wk && wk.getBoundingClientRect(); return r ? { top: r.top, h: r.height } : null; });
        const bad = [m.over > 0 ? 'sideways scroll' : '', m.small.length ? 'small: ' + list(m.small) : '', m.tiny.length ? 'text: ' + list(m.tiny) : '', m.fixed.length ? 'fixed: ' + list(m.fixed) : '', top && top.h < 190 ? 'the frame has only ' + Math.round(top.h) + 'px' : ''].filter(Boolean);
        await check(`mobile-b ${sc.id} on its side (844x390): fits, 44 px targets, and the frame keeps its height`, bad.length === 0, bad.join(' ; ') || 'frame ' + (top ? Math.round(top.h) : '?') + 'px', page);
      }
      await lib.reset(page);
      await page.close();
    } finally { await closeCtx(ctx); }
  }
};
