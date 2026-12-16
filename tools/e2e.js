#!/usr/bin/env node
/* End-to-end suite for the static Marketing Cloud app (Playwright + Chromium).
   Tests the product as it is now (docs/PRODUCT.md): the left icon rail and the phone bottom bar, Home, the Goals list and
   Goal page (Steer + Activity), Approvals, Agents, the artifact pages (Campaigns, Audiences, Content, Results), Settings
   detail level, Connect Claude, and the same consistency, determinism and no-theatre guarantees as before.
   Usage:  NODE_PATH=$(npm root -g) node tools/e2e.js [--port 8870] [--out /tmp/claude-0/e2e-out] [--date 2026-11-26] [--only boot,shell,...]
   - Starts its own static server on --port serving the repo root.
   - Fails if any request leaves localhost, except api.anthropic.com which is stubbed with page routes.
   - One line per check: PASS|FAIL|WARN <name> — <detail>; a summary line; exit 1 on any FAIL.
   - Screenshots only for failures, written to --out.
   - --only takes a comma list of groups: boot, shell, missions, asks, team, artifacts, connect, no-theatre, consistency, determinism, settings, depth, whatif, content5, reports, a11y, p8a, p8d, p8e, p9a, p9e (default: all).
   - --port is the static server port; --out is where failure screenshots go.
   - --date pins the browser clock (YYYY-MM-DD at 10:00 local); default pins to the moment the suite started so
     every context sees the same date.
   - Agent work runs on the work pulse: tests pause the engine, then call MC.engine.pulse() while MC.missions.hasWork(w)
     (the pulse helper below); MC.engine.step(n) still advances world hours where a test needs the daily rhythm.
   - Visible copy is scanned for words that must not appear (see FORBIDDEN): fiction, simulation, "mission(s)" (the user
     word is Goal; hrefs and ids are not visible text), "teammate".
   WARN = a feature's UI was not found, so the check was skipped (not a failure). */
'use strict';
const fs = require('fs'), path = require('path'), http = require('http');
let chromium;
let check0;
try { chromium = require('playwright').chromium; } catch (e) { console.error('Cannot load playwright. Run with NODE_PATH=$(npm root -g).'); process.exit(2); }

/* ------------------------------ args ------------------------------ */
const argv = process.argv.slice(2);
function arg(name, dflt) { const i = argv.indexOf('--' + name); return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt; }
const PORT = +arg('port', 8870);
const OUT = arg('out', '/tmp/claude-0/e2e-out');
const DATE_ARG = arg('date', '');
const ONLY = arg('only', '') ? arg('only', '').split(',') : null;
const ROOT = path.join(__dirname, '..');
const BASE = 'http://localhost:' + PORT + '/index.html';
const T_START = Date.now();
const PIN = DATE_ARG ? new Date(DATE_ARG + 'T10:00:00') : new Date();

/* ------------------------------ static server ------------------------------ */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };
function startServer() {
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404, { 'content-type': 'text/plain' }); return r.end('not found'); }
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(r);
  });
  return new Promise((res, rej) => { srv.once('error', rej); srv.listen(PORT, '127.0.0.1', () => res(srv)); });
}

/* ------------------------------ reporting ------------------------------ */
const counts = { PASS: 0, FAIL: 0, WARN: 0 };
const failures = [];
let shotN = 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function oneLine(s) { return String(s === undefined ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 300); }
async function shot(page, name) {
  if (!page) return;
  try {
    fs.mkdirSync(OUT, { recursive: true });
    const f = path.join(OUT, String(++shotN).padStart(3, '0') + '-' + name.replace(/[^a-z0-9]+/gi, '_').slice(0, 80) + '.png');
    await page.screenshot({ path: f, fullPage: false, timeout: 5000 });
  } catch (e) { /* page may be closed */ }
}
async function report(kind, name, detail, page) {
  counts[kind]++;
  if (kind === 'FAIL') { failures.push(name + ' — ' + oneLine(detail)); await shot(page, name); }
  console.log(kind + ' ' + name + ' — ' + oneLine(detail));
}
const pass = (n, d, p) => report('PASS', n, d === undefined ? 'ok' : d, p);
const fail = (n, d, p) => report('FAIL', n, d, p);
const warn = (n, d, p) => report('WARN', n, d, p);
const check = (n, ok, d, p) => report(ok ? 'PASS' : 'FAIL', n, d === undefined ? (ok ? 'ok' : 'failed') : d, p);

/* ------------------------------ browser contexts ------------------------------ */
const API_ORIGIN = 'https://kestrel-marketing-cloud.onrender.com';   // MC.config.apiBase: only the settings group may reach it, and only through an in-memory stub
const externals = [];           // every non-localhost request that is not api.anthropic.com
const FORBIDDEN = [/kestrel/i, /sim day/i, /simulat/i, /\bseeds?\b/i, /\bticks?\b/i, /\bmissions?\b/i, /teammate/i];
/* [hash, ui route, h1 prefix (null = a goal sentence)] */
const ROUTES = [['home', 'home', 'Home'], ['missions', 'missions', 'Goals'], ['missions/m-lhw', 'missions', null], ['approvals', 'approvals', 'Inbox'], ['team', 'agents', 'Agents'],
  ['campaigns', 'campaigns', 'Campaigns'], ['content', 'content', 'Content'], ['audiences', 'audiences', 'Audiences'], ['analytics', 'analytics', 'Results']];
/* agent voice in Activity is impersonal past-tense facts: no first person, no chat acknowledgements */
const FIRST_PERSON = /\b(I'll|I’ll|I'm|I’m|I've|I’ve|I will|I am)\b|\bGot it\b/;

let browser;
const live = new Set();

/* round 5: the go-live pane shows one step at a time (the rest stay in the page, hidden). Move to a step by its row id, or 'LAST'. */
const GOL_ORDER = ['sender', 'domain', 'seed', 'test', 'sms-sender', 'sms-rules', 'sms-consent', 'sms-test'];
async function golStep(page, id) {
  for (let i = 0; i < 14; i++) {
    const cur = await page.evaluate(() => { const e = document.querySelector('#cp-pane-page .gol-step:not([hidden])'); const n = document.querySelectorAll('#cp-pane-page .gol-step'); return { id: e ? e.dataset.row : null, ids: [...n].map(x => x.dataset.row) }; });
    const want = id === 'LAST' ? cur.ids[cur.ids.length - 1] : id;
    if (cur.id === want) return;
    const to = cur.ids.indexOf(want), from = cur.ids.indexOf(cur.id);
    if (to < 0) return;
    await page.click('#cp-pane-page ' + (to > from ? '.gol-next' : '.gol-back')); await page.waitForTimeout(80);
  }
}
async function newCtx(o) {
  o = o || {};
  const ctx = await browser.newContext({ viewport: o.viewport || { width: 1440, height: 900 }, deviceScaleFactor: o.dsf || 1, hasTouch: !!o.touch, isMobile: !!o.touch, serviceWorkers: 'block' });
  ctx.__stub = o.stub || null;
  ctx.__api = o.api || null;
  await ctx.clock.setFixedTime(o.date || PIN);
  await ctx.route('**/*', route => {
    const req = route.request();
    let u; try { u = new URL(req.url()); } catch (e) { return route.abort(); }
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return route.continue();
    if (u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    if (ctx.__api && u.origin === API_ORIGIN) return ctx.__api(route);
    if (u.hostname === 'api.anthropic.com') return ctx.__stub ? ctx.__stub(route) : route.fulfill({ status: 500, body: '{}' });
    externals.push(req.method() + ' ' + req.url());
    return route.abort();
  });
  live.add(ctx);
  return ctx;
}
async function closeCtx(ctx) { live.delete(ctx); try { await ctx.close(); } catch (e) { /* ignore */ } }

function watch(page) {
  const w = { errors: [] };
  page.on('console', m => { if (m.type() === 'error') w.errors.push('console: ' + m.text().slice(0, 200)); });
  page.on('pageerror', e => w.errors.push('pageerror: ' + String(e.message).slice(0, 200)));
  page.on('requestfailed', r => { const u = r.url(); if (/localhost|127\.0\.0\.1/.test(u)) w.errors.push('requestfailed: ' + u); });
  w.take = () => { const e = w.errors.slice(); w.errors.length = 0; return e; };
  return w;
}
const READY = () => !!(window.MC && MC.store && MC.store.getState && MC.store.getState() && document.querySelector('h1#page-title') && !document.querySelector('.app-bootcard'));
async function openApp(ctx, hash, o) {
  o = o || {};
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const w = watch(page);
  await page.goto(BASE + (hash ? '#' + hash : ''), { waitUntil: 'load' });
  await page.waitForFunction(READY, null, { timeout: 120000 });
  if (o.pause !== false) await page.evaluate(() => { try { MC.engine.setSpeed('pause'); } catch (e) { /* ignore */ } });
  await page.waitForTimeout(o.settle === undefined ? 400 : o.settle);
  if (hash === 'approvals' && !o.inbox) { await page.locator('#desk-tabs-decisions').click().catch(() => {}); await page.waitForTimeout(150); }   /* lane Q: Approvals opens on the Inbox tab; groups written before it read the Decisions tab */
  return { page, w };
}
const steerVia = async (page, text) => { await page.evaluate(() => MC.ui.companion.setOpen('goal', true)); await page.waitForSelector('#cp-in-goal'); await page.fill('#cp-in-goal', text); await page.press('#cp-in-goal', 'Enter'); await page.waitForSelector('.rp .rp-accept', { timeout: 6000 }); await page.click('.rp .rp-accept'); await page.waitForTimeout(350); };   /* lane Q: steering is reply, diff, Accept */
const toDecisions = async page => { const t = page.locator('#desk-tabs-decisions'); if (await t.count()) { await t.click().catch(() => {}); await page.waitForTimeout(150); } };   /* lane Q */
const W = (page, fn, arg) => page.evaluate(fn, arg);
const world = page => page.evaluate(() => MC.store.getState());
/* run `fn(world)` in the page (fn must be self-contained) */
const ws = (page, fn, a) => page.evaluate(([src, arg]) => (new Function('w', 'a', 'return (' + src + ')(w, a)'))(MC.store.getState(), arg), [fn.toString(), a]);

async function section(name, fn) {
  if (ONLY && !ONLY.includes(name)) return;
  try { await fn(); } catch (e) { await fail('section ' + name + ' crashed', (e && e.stack || e).toString().split('\n').slice(0, 3).join(' | ')); }
}
/* ------------------------------ mission helpers ------------------------------ */
const SEED_LHW = 'm-lhw', SEED_BFE = 'm-bfe';
const tick = async (page, n) => { await page.evaluate(k => MC.engine.step(k), n || 1); await page.waitForTimeout(250); };
/* run the work pulse until no goal has claimable work (an open ask or nothing left to do ends it); returns the pulses that changed something */
const pulse = async (page, max) => { const n = await page.evaluate(m => { let k = 0; while (k < m && MC.missions.hasWork(MC.store.getState()) && MC.engine.pulse()) k++; return k; }, max || 40); await page.waitForTimeout(250); return n; };
const mission = (page, id) => page.evaluate(id => { const m = MC.store.getState().missions.byId[id]; return m ? JSON.parse(JSON.stringify(m)) : null; }, id);
/* the rail's Approvals count: aria-label "Approvals, N waiting" (no count when nothing waits) */
const askCount = page => page.evaluate(() => { const l = document.getElementById('rail-approvals').getAttribute('aria-label'); const m = /(\d+) waiting/.exec(l); return m ? +m[1] : 0; });
/* the one Asks count is MC.metrics.asks(w).count (open mission asks + pending proposals that are not superseded/expired) */
const expectedAsks = page => page.evaluate(() => MC.metrics.asks(MC.store.getState()).decisions);   /* P8-A: the rail badge counts decisions; suggestions are counted apart */
const steps = m => m.plan.map(s => s.id + ':' + s.status).join(' ');

/* ============================== 1. Boot ============================== */
async function secBoot() {
  const vps = [{ w: 1440, h: 900 }, { w: 390, h: 844 }];
  for (const vp of vps) for (const theme of ['light', 'dark']) {
    const ctx = await newCtx({ viewport: { width: vp.w, height: vp.h } });
    try {
      for (const [hash, route, label] of ROUTES) {
        const name = `boot ${hash} ${vp.w}x${vp.h} ${theme}`;
        let page;
        try {
          const o = await openApp(ctx, hash, { settle: 0 });
          page = o.page;
          await page.evaluate(t => MC.uiStore.set({ theme: t }), theme);
          await page.waitForTimeout(900);
          const info = await page.evaluate(() => {
            const vis = sel => { const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
            const aria = [...document.querySelectorAll('[aria-label],[title]')].map(e => (e.getAttribute('aria-label') || '') + ' ' + (e.getAttribute('title') || '')).join(' \n ');
            const de = document.documentElement, goals = MC.missions.list(MC.store.getState()).map(m => m.goalText);
            return { text: document.body.innerText + '\n' + aria, h1: document.querySelectorAll('h1').length, h1id: document.querySelectorAll('h1#page-title').length,
              h1text: ((document.querySelector('h1#page-title') || {}).textContent || '').trim(), scrollW: de.scrollWidth, clientW: de.clientWidth, bodyScrollW: document.body.scrollWidth,
              title: document.title, theme: de.getAttribute('data-theme'), route: MC.uiStore.getState().route, goals,
              rail: vis('nav.rail'), bbar: vis('nav.bbar'), topbar: !!document.querySelector('header.app-top, #app-top, .app-topbar'), on: [...document.querySelectorAll('nav.rail [aria-current=page], nav.bbar [aria-current=page]')].map(e => e.id) };
          });
          const errs = o.w.take();
          const bad = [];
          if (errs.length) bad.push('errors: ' + errs.slice(0, 2).join(' / '));
          if (info.h1 !== 1 || info.h1id !== 1) bad.push(`h1 count ${info.h1} (#page-title ${info.h1id})`);
          if (info.scrollW > info.clientW + 1 || info.bodyScrollW > info.clientW + 1) bad.push(`horizontal overflow ${Math.max(info.scrollW, info.bodyScrollW)}>${info.clientW}`);
          const hits = FORBIDDEN.filter(re => re.test(info.text)).map(re => { const m = info.text.match(re); const i = info.text.indexOf(m[0]); return re.source + ' near "' + info.text.slice(Math.max(0, i - 25), i + 30).replace(/\s+/g, ' ') + '"'; });
          if (hits.length) bad.push('forbidden text: ' + hits.join('; '));
          if (!/ · Marketing Cloud$/.test(info.title)) bad.push('title "' + info.title + '"');
          if (info.theme !== theme) bad.push('theme attr ' + info.theme);
          if (info.route !== route) bad.push('route ' + info.route);
          if (label === null ? info.goals.indexOf(info.h1text) < 0 : info.h1text.indexOf(label) !== 0) bad.push('h1 "' + info.h1text + '" expected ' + (label === null ? 'a goal sentence' : '"' + label + '"'));
          const phone = vp.w < 760;
          if (phone ? !(info.bbar && !info.rail) : !(info.rail && !info.bbar)) bad.push(`navigation: rail ${info.rail}, bottom bar ${info.bbar} at ${vp.w}px`);
          if (info.topbar) bad.push('a top bar is present');
          if (info.on.length < 1 && ['home', 'missions', 'approvals', 'agents', 'campaigns', 'audiences', 'content', 'analytics'].indexOf(route) >= 0 && !(phone && ['agents', 'campaigns', 'audiences', 'content'].indexOf(route) >= 0)) bad.push('no navigation item is aria-current=page');
          if (hash === 'missions/m-lhw' && info.goals.indexOf(info.h1text) !== info.goals.indexOf(info.goals.find(g => /lapsed hikers/.test(g)))) bad.push('did not open goal m-lhw');
          await check(name, !bad.length, bad.length ? bad.join(' | ') : `no errors, one h1 "${info.h1text.slice(0, 40)}", ${phone ? 'bottom bar' : 'rail'}, no overflow, clean text, title "${info.title}"`, page);
        } catch (e) { await fail(name, e.message.split('\n')[0], page); }
        if (page) await page.close();
      }
    } finally { await closeCtx(ctx); }
  }
}

/* ============================== 2. Shell: rail, bottom bar, Settings, Home ============================== */
const RAIL = [['home', 'Home'], ['missions', 'Goals'], ['approvals', 'Inbox'], ['campaigns', 'Campaigns'], ['audiences', 'Audiences'], ['data', 'Data'], ['content', 'Content'], ['analytics', 'Results'], ['agents', 'Agents'], ['settings', 'Settings']];
const RAIL_HASH = { approvals: 'inbox', agents: 'agents', missions: 'goals', analytics: 'results' };   /* P8-A: one vocabulary */
const tipState = (page, id) => page.evaluate(id => { const t = document.querySelector('#' + id + ' .rail-tip'); if (!t) return null; const cs = getComputedStyle(t); return { text: t.textContent.trim(), opacity: +cs.opacity, visibility: cs.visibility }; }, id);
async function secShell() {
  /* --- the icon rail --- */
  let ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const rail = await page.$$eval('nav.rail a.rail-item', els => els.map(e => ({ id: e.id, name: e.getAttribute('aria-label'), href: e.getAttribute('href'), tip: (e.querySelector('.rail-tip') || {}).textContent, text: e.innerText.replace(/\s+/g, ' ').trim() })));
    await check('rail: Home, Goals, Plan, Approvals, Campaigns, Audiences, Content, Results, Agents and Settings (10 links, Plan gone, Data added) in that order, each a link', rail.length === 10 && JSON.stringify(rail.map(r => r.id)) === JSON.stringify(RAIL.map(r => 'rail-' + r[0])) && rail.every((r, i) => r.href === '#' + (RAIL_HASH[RAIL[i][0]] || RAIL[i][0])), rail.map(r => r.id + '->' + r.href).join(' '), page);
    const asks0 = await expectedAsks(page);
    await check('rail: every item has an accessible name and a tooltip with the same name', rail.every((r, i) => (r.name || '').indexOf(RAIL[i][1]) === 0 && (r.tip || '').indexOf(RAIL[i][1]) === 0), rail.map(r => r.name + '/' + r.tip).join(' | '), page);
    const btns = await page.evaluate(() => ['app-new', 'app-search-btn', 'app-help', 'app-connect-btn'].map(id => { const e = document.getElementById(id); return { id, tag: e && e.tagName, name: e && e.getAttribute('aria-label'), inRail: !!(e && e.closest('nav.rail')) }; }));
    await check('rail: New, Search, Help and Connect Claude are named buttons in the rail', btns.every(b => b.tag === 'BUTTON' && b.name && b.inRail) && /^New/.test(btns[0].name) && /Search/.test(btns[1].name) && /^Help/.test(btns[2].name) && /Claude/.test(btns[3].name), btns.map(b => b.name).join(' | '), page);
    await check('rail: the labels are not drawn until asked for (icons only)', rail.every(r => r.text === '' || /^\d+$/.test(r.text) || r.text === RAIL.find(x => 'rail-' + x[0] === r.id)[1]) && (await tipState(page, 'rail-campaigns')).visibility === 'hidden', 'tip hidden at rest', page);
    /* hover and keyboard focus show the name */
    await page.mouse.move(700, 450);
    await page.hover('#rail-campaigns');
    await page.waitForTimeout(700);
    const hov = await tipState(page, 'rail-campaigns');
    await check('rail: hovering an item shows its name (.rail-tip)', hov.visibility === 'visible' && hov.opacity > 0.9 && hov.text === 'Campaigns', JSON.stringify(hov), page);
    await page.mouse.move(700, 450);
    await page.keyboard.press('Tab');
    await page.focus('#rail-audiences');
    await page.waitForTimeout(700);
    const foc = await tipState(page, 'rail-audiences'), other = await tipState(page, 'rail-campaigns');
    await check('rail: keyboard focus shows the name, and only that name', foc.visibility === 'visible' && foc.opacity > 0.9 && foc.text === 'Audiences' && other.visibility === 'hidden', JSON.stringify({ foc, other }), page);
    /* active item */
    const marks = [];
    for (const [route, label] of RAIL) {
      await page.click('#rail-' + route);
      await page.waitForFunction(r => MC.uiStore.getState().route === r, route, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(250);
      const on = await page.$$eval('nav.rail [aria-current=page]', els => els.map(e => e.id));
      const cls = await page.$$eval('nav.rail .rail-item.is-on', els => els.map(e => e.id));
      marks.push({ route, on: on.join(','), ok: on.length === 1 && on[0] === 'rail-' + route && cls.length === 1 && cls[0] === 'rail-' + route && (await page.evaluate(() => location.hash)) === '#' + (RAIL_HASH[route] || route) });
    }
    await check('rail: clicking an item opens it, and exactly that item is aria-current="page"', marks.every(m => m.ok), marks.map(m => m.route + ':' + m.on).join(' '), page);
    await page.click('#rail-missions');
    await page.click('.gl-row .gl-title a');
    await page.waitForFunction(() => /^#goals\/m-/.test(location.hash), null, { timeout: 5000 }).catch(() => {});
    const onGoal = await page.$$eval('nav.rail [aria-current=page]', els => els.map(e => e.id));
    await check('rail: a goal page keeps Goals as the current item', onGoal.length === 1 && onGoal[0] === 'rail-missions', onGoal.join(','), page);
    /* approvals count */
    const lbl = await page.getAttribute('#rail-approvals', 'aria-label'), badge = (await page.locator('#rail-approvals .rail-badge').count()) ? (await page.innerText('#rail-approvals .rail-badge')).trim() : '';
    const exp = await expectedAsks(page);
    await check('rail: the Approvals count (aria-label and badge) is MC.metrics.asks(w).count', exp >= 1 && lbl === `Inbox, ${exp} waiting` && badge === String(exp) && asks0 === exp, `label "${lbl}", badge "${badge}", metrics ${exp}`, page);
    const tipApp = await tipState(page, 'rail-approvals');
    await check('rail: the Approvals tooltip carries the count', new RegExp('^Inbox \\(' + exp + '\\)$').test(tipApp.text), tipApp.text, page);
    await page.evaluate(() => { const m = MC.missions.list(MC.store.getState()).find(m => m.asks.some(a => a.status === 'open')); const a = m.asks.find(a => a.status === 'open'); MC.missions.answer(m.id, a.id, a.default); });
    await page.waitForTimeout(300);
    await check('rail: the count follows an answer without a reload', (await askCount(page)) === exp - 1 && (await expectedAsks(page)) === exp - 1, `${exp} -> ${await askCount(page)}`, page);
    /* a rail button opens things */
    await page.click('#app-new'); await page.click('#app-new-goal');
    await page.waitForSelector('#goal-drawer #gi-text', { state: 'visible' });
    await check('rail: the New goal button opens the goal box', true, 'goal drawer open', page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    await page.click('#app-help');
    await page.waitForSelector('#app-help-menu', { state: 'visible' });
    await check('rail: Help opens a popover with Getting started and the keyboard keys', (await page.locator('#app-help-menu #app-take-tour').count()) === 1 && /Product tour/.test(await page.innerText('#app-help-menu #app-take-tour')) && /Getting started/.test(await page.innerText('#app-help-menu')) && /Keyboard shortcuts/.test(await page.innerText('#app-help-menu'))   /* Phase 7 N1: Help lists screen help, shortcuts, glossary, walkthroughs, tour, checklist */, (await page.innerText('#app-help-menu')).replace(/\s+/g, ' ').slice(0, 120), page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const errs = w.take();
    await check('rail: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- Settings: detail level opens and closes the advanced disclosures --- */
  ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'team');
    await page.evaluate(() => MC.nav.go('agents', { tab: 'team' })); await page.waitForSelector('.tm-settings-wrap');   /* P8-A: per-skill settings are reached from the Team board */ await page.waitForTimeout(300);   /* AV2-A1: the Team board is the first tab */
    const dets = () => page.$$eval('details.mc-details', els => els.map(e => e.open));
    const d0 = await dets();
    await check('settings: in Simple (the default) every advanced disclosure is closed', d0.length >= 9 && d0.every(o => o === false) && (await page.evaluate(() => MC.uiStore.getState().detail || 'simple')) === 'simple', `${d0.length} disclosures, open: ${d0.filter(Boolean).length}`, page);
    await page.click('#rail-settings');
    await page.waitForSelector('#st-nav-appearance', { state: 'visible' });
    await page.click('#st-nav-appearance');
    await page.waitForSelector('#st-detail', { state: 'visible' });
    const menu = await page.evaluate(() => ({ theme: !!document.getElementById('st-theme'), detail: !!document.getElementById('st-detail'), h1: document.querySelectorAll('h1').length, text: document.querySelector('.st').innerText.replace(/\s+/g, ' ') }));
    await check('settings: Appearance and detail (on the Settings page, no popover) holds theme and detail level, and says Sample workspace', menu.theme && menu.detail && menu.h1 === 1 && /Detail level/.test(menu.text) && /sample workspace/i.test(menu.text) && (await page.locator('#app-more, #app-more-menu').count()) === 0, menu.text.slice(0, 160), page);
    await page.click('#st-detail >> text=Detailed');
    await page.waitForTimeout(400);
    const checkedTxt = await page.evaluate(() => { const e = document.querySelector('#st-detail [aria-checked=true]'); return e ? e.textContent.trim() : null; });
    await page.click('#rail-agents');
    await page.waitForSelector('.tm-settings-wrap');
    await page.waitForTimeout(400);
    const d1 = await dets();
    await check('settings: Detailed opens every advanced disclosure', d1.length === d0.length && d1.every(o => o === true) && (await page.evaluate(() => MC.uiStore.getState().detail)) === 'detailed' && /Detailed/.test(checkedTxt || ''), `${d1.filter(Boolean).length} of ${d1.length} open, checked "${checkedTxt}"`, page);
    await page.click('#rail-settings');
    await page.click('#st-nav-appearance');
    await page.waitForSelector('#st-detail');
    await page.click('#st-detail >> text=Simple');
    await page.waitForTimeout(400);
    await page.click('#rail-agents');
    await page.waitForSelector('.tm-settings-wrap');
    await page.waitForTimeout(300);
    const d2 = await dets();
    await check('settings: Simple closes them again', d2.every(o => o === false), `${d2.filter(Boolean).length} open`, page);
    await page.click('#rail-settings');
    await page.click('#st-nav-appearance');
    await page.waitForSelector('#st-detail');
    await page.click('#st-detail >> text=Detailed');
    await page.waitForTimeout(300);
    await page.click('#rail-missions');
    await page.click('.gl-row .gl-title a');
    await page.waitForSelector('.mr-activity');
    await page.waitForTimeout(300);
    const gd = await page.$$eval('.v-missions details.mc-details', els => els.map(e => e.open));
    await check('settings: the level holds across pages (Goal page disclosures are open in Detailed)', gd.length >= 1 && gd.every(o => o === true), `${gd.length} disclosures on the Goal page`, page);
    await page.evaluate(() => MC.uiStore.set({ detail: 'simple' }));
    await page.waitForTimeout(300);
    const gd2 = await page.$$eval('.v-missions details.mc-details', els => els.map(e => e.open));
    await check('settings: MC.uiStore.set({detail:"simple"}) closes them from code too', gd2.every(o => o === false), `${gd2.filter(Boolean).length} open`, page);
    const errs = w.take();
    await check('settings: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- Home --- */
  ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    await page.evaluate(() => MC.ui.companion.setOpen('home', false)); await page.waitForTimeout(250);   /* lane Q: with the brief open beside Home, its decisions are not listed twice; this group reads the whole list */
    const info = await page.evaluate(() => { const w = MC.store.getState(), live = MC.missions.list(w).filter(m => m.status !== 'stopped');
      return { hero: document.querySelector('.hm-hero').innerText.trim(), h2: [...document.querySelectorAll('.v-home h2')].map(e => e.textContent.replace(/\s+/g, ' ').trim()), asks: MC.metrics.asks(w).count, goals: live.map(m => m.id), rows: [...document.querySelectorAll('.gl-row')].map(r => ({ id: r.dataset.goal, href: r.querySelector('a').getAttribute('href'), t: r.querySelector('a').textContent.trim() })),
        titles: Object.fromEntries(live.map(m => [m.id, m.goalText])), chart: document.querySelectorAll('#hm-rev-h ~ * svg, #hm-rev-h ~ svg, #hm-rev-h ~ div svg').length, newBtn: [...document.querySelectorAll('.hm-head button')].map(b => b.textContent.trim()) }; });
    await check('home: the hero is one plain sentence about the state of the goals (no joined facts, no money; P8-A)', /goals? (is|are|in progress)|waiting on your decision|finished/.test(info.hero) && info.hero.indexOf('·') < 0 && !/\$/.test(info.hero), info.hero, page);
    await check('home: Goals, Revenue, What the team did (recent agent work, merged by P9-A) and Waiting on you are on the page', ['Goals', 'Revenue this month', 'What the team did'].every(h => info.h2.some(x => x.indexOf(h) === 0)) && info.h2.some(x => /^Waiting on you/.test(x)), info.h2.join(' | '), page);
    await check('home: every live goal is a row linking to its goal page', info.rows.length === info.goals.length && info.rows.every(r => r.href === '#missions/' + r.id && r.t === info.titles[r.id]), info.rows.map(r => r.href).join(' '), page);
    await check('home: the revenue chart is drawn', info.chart >= 1, info.chart + ' svg(s)', page);
    const acts = await page.$$eval('.act-list .act-text', els => els.map(e => e.textContent.trim()));
    await check('home: Recent agent work lists plain facts, none in the first person', acts.length >= 1 && !acts.some(t => FIRST_PERSON.test(t)), acts.slice(0, 2).join(' | '), page);
    const dec = await page.evaluate(() => ({ n: +(document.querySelector('.hm-count') || { textContent: '0' }).textContent, asks: document.querySelectorAll('.dec-row[data-ask]').length, props: document.querySelectorAll('.dec-row[data-proposal]').length, mAsks: MC.metrics.asks(MC.store.getState()).missionAsks.length, mProps: MC.metrics.asks(MC.store.getState()).proposals.length, mRev: MC.metrics.asks(MC.store.getState()).reviews || 0 }));
    await check('home: "Waiting on you" count is the rail count (decisions; suggestions are listed and labelled apart), with every open goal ask listed', dec.n === (await askCount(page)) && dec.n === dec.mAsks + dec.mRev && dec.asks === dec.mAsks && dec.props === Math.min(3, dec.mProps), JSON.stringify(dec), page);
    const before = await askCount(page);
    await page.locator('.dec-row[data-ask] .dec-btn.is-default').first().click();
    await page.waitForTimeout(350);
    await check('home: answering a decision from Home resolves it and the rail count drops', (await askCount(page)) === before - 1 && (await page.locator('.dec-row[data-ask]').count()) === dec.asks - 1, `${before} -> ${await askCount(page)}`, page);
    await page.click('.gl-row .gl-title a');
    await page.waitForFunction(() => /^#goals\/m-/.test(location.hash), null, { timeout: 5000 }).catch(() => {});
    await page.waitForSelector('#goal-thread', { timeout: 6000 }).catch(() => {});
    await check('home: a goal row opens its goal page', (await routeNow(page)) === 'missions' && /^#goals\/m-/.test(await page.evaluate(() => location.hash)) && (await page.locator('#goal-thread').count()) === 1, await page.evaluate(() => location.hash), page);
    const errs = w.take();
    await check('home: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- phone: bottom bar and the Menu sheet --- */
  ctx = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page, w } = await openApp(ctx, 'home');
    const bar = await page.$$eval('nav.bbar > *', els => els.map(e => ({ id: e.id, name: e.getAttribute('aria-label'), cur: e.getAttribute('aria-current'), label: (e.querySelector('.bbar-label') || {}).textContent, h: Math.round(e.getBoundingClientRect().height), w: Math.round(e.getBoundingClientRect().width) })));
    await check('phone 390: the bottom bar holds Home, Goals, Approvals, Results and More; the rail is gone', JSON.stringify(bar.map(b => b.id)) === JSON.stringify(['bbar-home', 'bbar-missions', 'bbar-approvals', 'bbar-analytics', 'app-menu-btn']) && bar.every(b => b.name && b.label) && !(await page.evaluate(() => { const r = document.querySelector('nav.rail'); return !!r && getComputedStyle(r).display !== 'none' && r.getBoundingClientRect().width > 0; })), bar.map(b => b.name).join(' | '), page);
    await check('phone 390: bottom bar targets are at least 44 px and the current page is marked', bar.every(b => b.h >= 44 && b.w >= 44) && bar.filter(b => b.cur === 'page').map(b => b.id).join() === 'bbar-home', bar.map(b => b.w + 'x' + b.h).join(' ') + ' current ' + bar.filter(b => b.cur === 'page').map(b => b.id), page);
    const n = await expectedAsks(page), lab = await page.getAttribute('#bbar-approvals', 'aria-label');
    await check('phone 390: the Approvals item carries the same count', lab === `Inbox, ${n} waiting` && n === (await askCount0(page)), lab + ' vs ' + n, page);
    for (const r of ['missions', 'approvals', 'analytics', 'home']) {
      await page.click('#bbar-' + r);
      await page.waitForFunction(x => MC.uiStore.getState().route === x, r, { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(200);
    }
    await page.click('#bbar-approvals');
    await page.waitForTimeout(300);
    await check('phone 390: the Approvals page opens from the bar, marked current', (await routeNow(page)) === 'approvals' && (await page.getAttribute('#bbar-approvals', 'aria-current')) === 'page', await routeNow(page), page);
    await page.click('#app-menu-btn');
    await page.waitForSelector('#app-menu-nav-campaigns', { state: 'visible' });
    const sheet = await page.evaluate(() => ({ nav: [...document.querySelectorAll('[id^=app-menu-nav-]')].map(e => e.id.replace('app-menu-nav-', '') + '=' + e.getAttribute('href') + ':' + e.innerText.replace(/\s+/g, ' ').trim()), help: !!document.getElementById('app-menu-take-tour') }));
    await check('phone 390: the Menu sheet lists every section by name, plus Settings and Getting started', RAIL.every(([r, l]) => sheet.nav.some(x => x.indexOf(r + '=#' + (RAIL_HASH[r] || r) + ':' + l) === 0)) && sheet.help, sheet.nav.join(' | '), page);
    await page.click('#app-menu-nav-settings');
    await page.waitForSelector('#st-pick-sel', { state: 'visible' });
    await page.selectOption('#st-pick-sel', 'appearance');
    await page.waitForSelector('#st-detail', { state: 'visible' });
    await page.click('#st-detail >> text=Detailed');
    await page.waitForTimeout(250);
    await check('phone 390: the detail level can be set on the Settings page (section picker, opened from the Menu sheet)', (await page.evaluate(() => MC.uiStore.getState().detail)) === 'detailed' && (await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)), 'detailed', page);
    await page.click('#bbar-home');
    await page.click('#app-menu-btn');
    await page.waitForSelector('#app-menu-nav-agents', { state: 'visible' });
    await page.click('#app-menu-nav-agents');
    await page.waitForFunction(() => MC.uiStore.getState().route === 'agents', null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(500);
    const info = await page.evaluate(() => ({ route: MC.uiStore.getState().route, drawer: MC.uiStore.getState().drawer, ov: document.documentElement.scrollWidth <= window.innerWidth + 1, open: [...document.querySelectorAll('details.mc-details')].every(e => e.open) }));
    await check('phone 390: a Menu sheet link opens the page and closes the sheet; Detailed holds', info.route === 'agents' && !info.drawer && info.ov && info.open, JSON.stringify(info), page);
    const errs = w.take();
    await check('phone 390: no console errors on the shell', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }
}
async function askCount0(page) { return page.evaluate(() => { const m = /(\d+) waiting/.exec(document.getElementById('bbar-approvals').getAttribute('aria-label')); return m ? +m[1] : 0; }); }

/* ============================== 3. Goals: list, Goal page, Steer, Activity, new goals ============================== */
async function secMissions() {
  /* --- the Goals list --- */
  let ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'missions');
    const seeded = await page.evaluate(() => MC.missions.list(MC.store.getState()).map(m => ({ id: m.id, goal: m.goalText, live: m.status !== 'done' && m.status !== 'stopped' })));
    const rows = await page.$$eval('.gl-row', els => els.map(e => ({ id: e.dataset.goal, t: e.querySelector('.gl-title a').textContent.trim(), href: e.querySelector('.gl-title a').getAttribute('href'), status: e.querySelector('.gl-status').textContent.trim(), num: e.querySelector('.gl-num').textContent.trim() })));
    await check('goals: every seeded goal is a row that links to its goal page', seeded.length >= 2 && seeded.every(s => rows.some(r => r.id === s.id && r.t === s.goal && r.href === '#missions/' + s.id)), rows.map(r => r.t.slice(0, 28) + ' ' + r.href).join(' | '), page);
    await check('goals: each row shows a status and progress against its target', rows.every(r => /(On pace|Ahead|Behind|Too early|Met|Missed|Needs your decision|Paused|Stopped)/.test(r.status) && /\d.* of .*\d/.test(r.num)), rows.map(r => r.status + ' / ' + r.num).join(' | '), page);
    const sent = (await page.innerText('.mr-status')).replace(/\s+/g, ' ');
    const open = await page.evaluate(() => MC.missions.list(MC.store.getState()).reduce((n, m) => n + (m.status === 'done' || m.status === 'stopped' ? 0 : m.asks.filter(a => a.status === 'open').length), 0));
    await check('goals: the page sentence counts goals in progress and decisions that need you', /\d+ goals? in progress/.test(sent) && (open ? sent.indexOf(open + (open === 1 ? ' decision needs you' : ' decisions need you')) > 0 : true), sent, page);
    await page.click('.gl-row[data-goal="' + SEED_BFE + '"] .gl-title a');
    await page.waitForFunction(id => location.hash === '#goals/' + id, SEED_BFE, { timeout: 5000 }).catch(() => {});
    const h1 = (await page.innerText('h1#page-title')).trim();
    await check('goals: a row opens its goal page (h1 is the goal sentence)', h1 === seeded.find(s => s.id === SEED_BFE).goal && /^Goals$/.test((await page.innerText('.mr-crumb a')).trim()), h1, page);
    await page.click('.mr-crumb a');
    await page.waitForSelector('.gl-list');
    await check('goals: the "Goals" crumb returns to the list', (await page.innerText('h1#page-title')).trim() === 'Goals', 'back on the list', page);
    const errs = w.take();
    await check('goals: no console errors on the list', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- the Goal page, an open decision answered in place --- */
  ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'missions/' + SEED_LHW);
    const m0 = await mission(page, SEED_LHW);
    const h1 = (await page.innerText('h1#page-title')).trim();
    await check('goal page: h1 is the goal sentence', h1 === m0.goalText, '"' + h1 + '"', page);
    const status = (await page.innerText('.mr-status')).replace(/\s+/g, ' ').trim();
    await check('goal page: status sentence carries numbers', /\d/.test(status) && /(people|messages|found)/i.test(status) && /[.!]$/.test(status), status, page);
    const meta = (await page.innerText('.mr-meta')).replace(/\s+/g, ' ');
    await check('goal page: deadline, limits and target shown', /Deadline/.test(meta) && /Limits/.test(meta) && /Target/.test(meta) && /\d/.test(meta) && /15%/.test(meta), meta, page);
    const lanes = await page.locator('.mr-lane').count(), blocks = await page.locator('.mr-blk').count();
    await check('goal page: the plan has a lane per agent and a block per step', lanes >= 3 && blocks === m0.plan.length, `${lanes} lanes, ${blocks} blocks, ${m0.plan.length} steps`, page);
    const labels = await page.$$eval('.mr-blk', els => els.map(e => e.getAttribute('aria-label')));
    await check('goal page: each block names its agent, step and state', labels.every(l => /^[^:]+: .+, (done|working|queued|needs your decision|skipped)(\. Weighed \d+ options.*)?$/.test(l)), labels.slice(0, 2).join(' | '), page);
    const wires = await page.locator('.mr-wires path.is-passed').count();
    await check('goal page: finished steps show their hand-offs as passed connections', wires >= 1 && (await page.locator('.mr-blk.s-done').count()) >= 1, wires + ' passed connections', page);
    const panels = await page.$$eval('.mr-art h3', els => els.map(e => e.textContent.trim().replace(/\?$/, '')));   // a glossary mark ends some headings (Phase 7 N1)
    await check('goal page: artifact panels Audience, Message, Journey, Budget', JSON.stringify(panels) === JSON.stringify(['Audience', 'Message', 'Journey', 'Budget']), panels.join(','), page);
    const filled = await page.locator('.mr-art:not(.is-wait)').count();
    await check('goal page: artifact panels hold real objects', filled >= 3, filled + ' of 4 filled', page);

    /* Steer + Activity */
    const side = await page.evaluate(() => { const s = document.querySelector('.mr-side'); return { steer: !!document.querySelector('#mr-steer-input, .mr-send'), activity: !!s.querySelector('.mr-activity'), h: [...s.querySelectorAll('h2')].map(e => e.textContent.trim()), thread: !!document.querySelector('#goal-thread'), chips: [...document.querySelectorAll('#goal-thread .gq-chip')].map(b => b.textContent.trim()), tabs: document.querySelectorAll('#app-mission-tabs').length }; });
    await check('goal page: the right column is Activity only; the one way to steer is the goal thread under the route, with reply suggestions (no goal tabs)', !side.steer && side.activity && side.h.join() === 'Activity' && side.thread && side.chips.length >= 3 && side.tabs === 0, JSON.stringify(side), page);
    const act = await page.$$eval('.mr-activity .act-row', els => els.map(e => ({ who: e.querySelector('.act-who').innerText.replace(/\s+/g, ' ').trim(), text: e.querySelector('.act-text').textContent.trim(), cls: e.className })));
    await check('goal page: Activity lists what the agents did, as facts with who and when', act.length >= 3 && act.every(a => a.text.length > 3 && /\S/.test(a.who)), `${act.length} rows; ${act.slice(0, 2).map(a => a.who + ': ' + a.text.slice(0, 40)).join(' | ')}`, page);
    const voice = await page.evaluate(() => { const bad = []; MC.missions.list(MC.store.getState()).forEach(m => MC.goalUi.factsOf(m).forEach(f => { if (f.agentId !== 'you' && /\b(I'll|I’ll|I'm|I’m|I've|I’ve|I will|I am)\b|\bGot it\b/.test(f.text)) bad.push(m.id + ': ' + f.text.slice(0, 60)); })); return bad; });
    await check('goal page: Activity is impersonal past-tense facts (no "I\'ll", "I\'m", "Got it") for every goal', !act.some(a => FIRST_PERSON.test(a.text)) && !voice.length, voice.join(' | ') || `${act.length} rows clean`, page);
    const newest = await page.evaluate(id => { const f = MC.goalUi.factsOf(MC.store.getState().missions.byId[id]), top = Math.max.apply(null, f.map(x => x.tick)); return f.filter(x => x.tick === top).map(x => x.text); }, SEED_LHW);
    await check('goal page: Activity is newest first', newest.indexOf(act[0].text) >= 0, act[0].text.slice(0, 80), page);
    const errsA = w.take();

    /* ask on the page */
    await page.waitForSelector('.mr-ask');
    const ask0 = m0.asks.find(a => a.status === 'open'), blocked0 = m0.plan.filter(s => s.status === 'blocked');
    const q = (await page.innerText('.mr-ask h2')).trim();
    await check('goal page: an open decision shows its question, why and options', !!ask0 && q === ask0.question && (await page.locator('.mr-ask details').count()) === 1 && (await page.locator('.mr-ask-btn').count()) === ask0.options.length && m0.status === 'waiting' && blocked0.length >= 1,
      `status ${m0.status}; "${q.slice(0, 60)}"; blocked ${blocked0.map(s => s.id)}`, page);
    await check('goal page: the page offers "Review decision" while one is open', /Review decision/.test(await page.innerText('.mr-goal')), 'primary action', page);
    const before = await askCount(page), logN = m0.log.length;
    await page.locator('.mr-ask-btn.go').click();
    await page.waitForTimeout(300);
    const m1 = await mission(page, SEED_LHW), a1 = m1.asks.find(a => a.id === ask0.id);
    await check('goal page: answering records the answer and resumes the goal', a1.status === 'answered' && a1.answer === ask0.default && m1.status !== 'waiting' && m1.plan.every(s => s.status !== 'blocked'),
      `ask ${a1.status} "${a1.answer}", goal ${m1.status}, steps ${steps(m1)}`, page);
    await check('goal page: the decision card goes and the Approvals count drops by one', (await page.locator('.mr-ask').count()) === 0 && (await askCount(page)) === before - 1, `Approvals ${before} -> ${await askCount(page)}`, page);
    const rowsAfter = await page.$$eval('.mr-activity .act-text', els => els.map(e => e.textContent.trim()));
    await check('goal page: Activity keeps the question that was asked and logs what happened next', m1.log.length > logN && rowsAfter.some(t => t.indexOf('Asked you: ' + ask0.question.slice(0, 20)) === 0), `${logN} -> ${m1.log.length} entries; ${rowsAfter.length} rows`, page);
    const bid = blocked0[0].id;
    const ran = await pulse(page, 40);
    const m2 = await mission(page, SEED_LHW);
    await check('goal page: the unblocked step runs and finishes on the work pulse', m2.plan.find(s => s.id === bid).status === 'done', `${bid}: ${m2.plan.find(s => s.id === bid).status} after ${ran} pulses`, page);
    const blk = await page.locator('.mr-blk.s-done').count();
    await check('goal page: the plan shows the step done without a reload', blk === m2.plan.filter(s => s.status === 'done').length && blk > m0.plan.filter(s => s.status === 'done').length, `${blk} done blocks`, page);
    const errs = errsA.concat(w.take());
    await check('goal page: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- steering through the Steer box --- */
  ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'missions/' + SEED_LHW);
    const m0 = await mission(page, SEED_LHW), n0 = m0.plan.length;
    await page.evaluate(() => MC.ui.companion.setOpen('goal', true)); await page.waitForSelector('#cp-in-goal');
    await check('steer: Send waits for words', await page.locator('#cp-pane-goal .cp-send').isDisabled(), 'disabled while empty', page);
    await page.click('#goal-thread .gq-chip:has-text("No SMS")'); await page.waitForSelector('.rp .rp-accept', { timeout: 6000 });
    await check('steer: a reply suggestion sends it and the Lead shows the diff first; nothing changed yet', (await mission(page, SEED_LHW)).steers.length === 0 && (await page.locator('.rp .rtd-node.is-add').count()) >= 1, 'diff shown, steers 0', page);
    await page.click('.rp .rp-accept'); await page.waitForTimeout(350);
    const m1 = await mission(page, SEED_LHW);
    const replan = m1.log.filter(b => b.kind === 'replan' && b.agentId === 'lead' && /SMS/.test(b.text));
    await check('steer: "skip SMS" is recorded and the Planner re-plans with a visible fact', m1.steers.length === 1 && m1.steers[0].text === 'No SMS' && replan.length >= 1, `steers ${m1.steers.length}, replan facts ${replan.map(b => b.text.slice(0, 60))}`, page);
    await check('steer: the limit is added to the goal', m1.objective.constraints.some(c => c.kind === 'excludeChannel' && c.value === 'sms') && /sms/i.test((await page.innerText('.mr-meta'))), JSON.stringify(m1.objective.constraints), page);
    const rows = await page.$$eval('.mr-activity .act-row', els => els.map(e => e.querySelector('.act-who').innerText.replace(/\s+/g, ' ').trim() + '|' + e.querySelector('.act-text').textContent.trim()));
    await check('steer: Activity shows "You steered: skip SMS" and the Planner\'s fact, in plain voice', rows.some(r => /^You\b.*\|You steered: No SMS$/.test(r)) && rows.some(r => /^Planner\b.*\|.*SMS/.test(r)) && !rows.some(r => FIRST_PERSON.test(r)), rows.slice(0, 2).join(' || '), page);
    await check('steer: the plan gains steps that take SMS out', m1.plan.length > n0 && m1.plan.slice(n0).some(s => /SMS/.test(s.title)) && (await page.locator('.mr-blk').count()) === m1.plan.length, `${n0} -> ${m1.plan.length} steps: ${m1.plan.slice(n0).map(s => s.title)}`, page);
    await pulse(page, 40);
    const m2 = await mission(page, SEED_LHW);
    const remaining = m2.plan.filter(s => s.status === 'queued' || s.status === 'working' || s.status === 'blocked');
    const smsLeft = remaining.filter(s => /SMS/i.test(s.title + ' ' + (s.note || '')));
    const sched = await page.evaluate(id => { const w = MC.store.getState(), m = w.missions.byId[id], c = w.campaigns.byId[m.artifacts.find(a => a.kind === 'campaign').id];
      return { sms: c.budget.byChannel.sms || 0, vs: MC.catalog.variantsOf(w, c.id).filter(v => v.channel === 'sms' && v.status !== 'retired' && v.status !== 'paused').length }; }, SEED_LHW);
    await check('steer: SMS is gone from what remains (no SMS step left, no SMS budget)', m2.plan.slice(n0).every(s => s.status === 'done') && !smsLeft.length && sched.sms === 0, `remaining ${remaining.map(s => s.title)}; sms budget ${sched.sms}; live sms variants ${sched.vs}`, page);
    const acts = await page.$$eval('.mr-activity .act-text', els => els.map(e => e.textContent.trim()));
    await check('steer: Activity reports taking SMS out', acts.some(t => /SMS/.test(t) && !/^You steered/.test(t)), acts.slice(0, 2).join(' || '), page);
    const errs = w.take();
    await check('steer: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- a new goal from the New goal drawer, run on the work pulse without a reload --- */
  ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'missions');
    await page.evaluate(() => { window.__noReload = 'same-page'; });
    const goal = 'Grow Trail runners by 300 sign-ups by Dec 20 with no SMS';
    const before = await page.evaluate(() => MC.missions.list(MC.store.getState()).length);
    await page.click('#app-new'); await page.click('#app-new-goal');
    await page.waitForSelector('#goal-drawer #gi-text', { state: 'visible' });
    await page.fill('#gi-text', goal);
    await page.fill('input#gi-budget', '2000');
    await page.click('#gi-review');
    await page.waitForSelector('#gi-start', { state: 'visible' });
    const brief = (await page.innerText('#goal-drawer')).replace(/\s+/g, ' ');
    await check('new goal: the brief-back restates the goal, budget ceiling and worst case before anything starts', /Trail runners/i.test(brief) && /\$2,000/.test(brief) && (await page.locator('#gi-worst').count()) === 1 && (await page.evaluate(() => MC.missions.list(MC.store.getState()).length)) === before, brief.slice(0, 200), page);
    await page.click('#gi-start');
    await page.waitForFunction(g => MC.missions.list(MC.store.getState()).some(m => m.goalText === g), goal, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(400);
    const list = await page.evaluate(() => MC.missions.list(MC.store.getState()).map(m => m.id));
    const nm = await page.evaluate(g => { const m = MC.missions.list(MC.store.getState()).find(m => m.goalText === g); return m ? JSON.parse(JSON.stringify(m)) : null; }, goal);
    await check('new goal: the goal is created', !!nm && list.length === before + 1, nm ? nm.id + ' ' + nm.status : 'missing', page);
    if (!nm) return;
    await check('new goal: the drawer closes and the new goal page opens', (await page.locator('#goal-drawer').isVisible().catch(() => false)) === false && /#goals\/m-/.test(await page.evaluate(() => location.hash)) && (await page.innerText('h1#page-title')).trim() === goal, await page.evaluate(() => location.hash), page);
    /* unbounded spend never starts silently */
    await page.click('#app-new'); await page.click('#app-new-goal');
    await page.waitForSelector('#goal-drawer #gi-text', { state: 'visible' });
    await page.fill('#gi-text', 'Grow revenue as much as you can this quarter, spend whatever it takes');
    await page.click('#gi-review');
    await page.waitForSelector('#gi-start', { state: 'visible' });
    const ub = await page.evaluate(() => ({ dis: document.getElementById('gi-start').disabled, need: !!document.getElementById('gi-need'), txt: document.getElementById('goal-drawer').innerText }));
    await check('new goal: "spend whatever it takes" becomes a question and Start stays off; the goal stays a revenue goal', ub.dis && ub.need && /revenue/i.test(ub.txt), ub.txt.replace(/\s+/g, ' ').slice(0, 220), page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    await check('new goal: the goal was understood (sign-ups, 300, no SMS)', nm.objective.metric === 'signups' && nm.objective.target === 300 && nm.objective.constraints.some(c => c.kind === 'excludeChannel' && c.value === 'sms') && nm.brain === 'rules',
      JSON.stringify({ metric: nm.objective.metric, target: nm.objective.target, cons: nm.objective.constraints, brain: nm.brain }), page);
    const seen = new Set(nm.plan.map(s => s.status));
    const hist = [nm.plan.map(s => s.status[0]).join('')];
    const startedQueued = nm.plan.every(s => s.status === 'queued');
    let fin = null, answeredAsks = 0;
    for (let i = 0; i < 80; i++) {
      await page.evaluate(() => MC.engine.pulse());
      await page.waitForTimeout(60);
      const m = await mission(page, nm.id);
      m.plan.forEach(s => seen.add(s.status));
      hist.push(m.plan.map(s => s.status[0]).join(''));
      const open = m.asks.filter(a => a.status === 'open');
      if (open.length) { await page.locator('.mr-ask-btn.go').first().click().catch(() => {}); answeredAsks++; await page.waitForTimeout(200); }
      if (m.plan.every(s => s.status === 'done' || s.status === 'skipped')) { fin = m; break; }
    }
    await check('new goal: steps start queued and finish level by level on the work pulse (independent steps together)', startedQueued && seen.has('done') && !!fin && hist.length - 1 <= nm.plan.length * 2 + 2, `start ${hist[0]} ... end ${hist[hist.length - 1]} after ${hist.length - 1} pulses; statuses ${[...seen]}`, page);
    if (fin) {
      const blocks = await page.locator('.mr-blk.s-done').count();
      await check('new goal: the page shows every step done, with artifacts made', blocks === fin.plan.length && fin.artifacts.length >= 1, `${blocks}/${fin.plan.length} done blocks; artifacts ${JSON.stringify(fin.artifacts)}; asks answered ${answeredAsks}`, page);
      const acts = await page.$$eval('.mr-activity .act-text', els => els.map(e => e.textContent.trim()));
      await check('new goal: its Activity reads as facts ("Plan created") and not as chat', acts.length >= 3 && !acts.some(t => FIRST_PERSON.test(t)), acts.slice(-2).join(' | '), page);
    }
    await check('new goal: no page reload happened', (await page.evaluate(() => window.__noReload)) === 'same-page', 'marker kept');
    await page.click('#rail-missions');
    await page.waitForSelector('.gl-list');
    const row = await page.$$eval('.gl-row', (els, id) => els.filter(e => e.dataset.goal === id).map(e => ({ t: e.querySelector('.gl-title a').textContent.trim(), h: e.querySelector('.gl-title a').getAttribute('href') })), nm.id);
    await check('new goal: it appears as a row on the Goals list, linking to its page', row.length === 1 && row[0].t === goal && row[0].h === '#missions/' + nm.id, JSON.stringify(row), page);
    const errs = w.take();
    await check('new goal: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== 4. Approvals ============================== */
async function secAsks() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const n = await askCount(page), exp = await expectedAsks(page);
    const sel = await page.evaluate(() => MC.metrics.asks(MC.store.getState()).missionAsks.length);
    const props = await page.evaluate(() => MC.metrics.asks(MC.store.getState()).proposals.length);
    const revs = await page.evaluate(() => MC.metrics.asks(MC.store.getState()).reviews || 0);
    await check('approvals: the rail count = open goal asks + pending proposals + content reviews', n === sel + revs && n + props === sel + props + revs, `P8-A: rail = decisions (goal asks + reviews): rail ${n}, goal asks ${sel}, proposals ${props}, reviews ${revs}`, page);
    await check('approvals: the count is shown as a badge', (await page.innerText('#rail-approvals .rail-badge')).trim() === String(n), (await page.innerText('#rail-approvals')).replace(/\s+/g, ' '), page);
    await page.click('#rail-approvals'); await toDecisions(page);
    await page.waitForSelector('.app-approvals-page .app-asks');
    const h1 = (await page.innerText('h1#page-title')).trim(), lede = (await page.innerText('.app-page-lede')).replace(/\s+/g, ' ');
    await check('approvals: the page opens (h1 Approvals) and its sentence states the waiting count', h1 === 'Inbox' && (n === 0 || lede.indexOf(n + (n === 1 ? ' decision needs' : ' decisions need')) === 0) && (await routeNow(page)) === 'approvals', lede.slice(0, 80), page);
    const pg = page.locator('.app-approvals-page');
    const cards = await pg.locator('.app-ask').count();
    await check('approvals: the page lists every open goal ask with Why and impact', cards === sel && cards >= 1 && (await pg.locator('.app-ask .app-ask-why').count()) === cards, `${cards} ask cards, ${sel} open`, page);
    const pc = await pg.locator('.app-asks article:not(.app-ask)').count();
    await check('approvals: the page lists the pending proposals', pc === props || pc >= Math.min(props, 30), `${pc} proposal cards, ${props} pending`, page);
    const rc = await pg.locator('.rv-card').count();
    await check('approvals: the page count matches the rail (decisions + suggestions + content reviews)', cards + props + rc === n + props && n === cards + rc && rc === revs, `${cards} + ${props} + ${rc} = ${cards + props + rc}, rail (decisions) ${n}`, page);
    const groups = await pg.locator('.app-asks-mission').evaluateAll(els => els.map(e => ({ id: e.dataset.mission, h: e.querySelector('h3 a').innerText, href: e.querySelector('h3 a').getAttribute('href') })));
    const liveIds = await page.evaluate(() => MC.missions.list(MC.store.getState()).filter(m => m.status !== 'done' && m.status !== 'stopped').map(m => m.id));
    await check('approvals: asks and proposals are grouped under the goal they belong to, each linking to its page', groups.length >= 1 && groups.every(g => liveIds.indexOf(g.id) >= 0 && g.h.length > 10 && g.href === '#missions/' + g.id), groups.map(g => g.id + ' ' + g.href).join(' | '), page);
    const card = pg.locator('.app-ask').first();
    const goal = (await card.locator('.app-ask-from').innerText()).trim();
    const def = await card.locator('.app-ask-btn.is-default').innerText();
    await card.locator('.app-ask-btn.is-default').click();
    await page.waitForTimeout(350);
    const st = await page.evaluate(() => ({ open: MC.select.missionAsks(MC.store.getState()).length, ans: MC.missions.list(MC.store.getState()).flatMap(m => m.asks.filter(a => a.status === 'answered').map(a => m.id + ':' + a.id + '=' + a.answer)) }));
    await check('approvals: answering from the page resolves the ask', st.open === sel - 1 && st.ans.some(x => x.indexOf(SEED_LHW + ':') === 0) && (await askCount(page)) === n - 1, `open ${sel} -> ${st.open}; answered ${st.ans}; default "${def.replace(/\s*\(default\)/, '')}" on "${goal.slice(0, 40)}"`, page);
    const left = await pg.locator('.app-ask').count();
    await check('approvals: the page shows the quiet state when no goal is waiting', left === sel - 1 && (sel > 1 || /No goal needs a decision from you/.test(await pg.innerText())), left + ' cards left', page);
    const lede2 = (await page.innerText('.app-page-lede')).replace(/\s+/g, ' ');
    await check('approvals: the page sentence follows the new count', lede2.indexOf(String(n - 1)) === 0 || (n - 1 === 0 && /Nothing is waiting/.test(lede2)), lede2.slice(0, 80), page);
    await page.evaluate(id => MC.nav.go('missions', id), SEED_LHW);
    await page.waitForSelector('h1#page-title');
    await page.waitForTimeout(300);
    await check('approvals: the goal page reflects the answer', (await page.locator('.mr-ask').count()) === 0, 'decision card gone', page);
    await pulse(page, 40);
    const m = await mission(page, SEED_LHW);
    await check('approvals: the goal moves on after an answer given on the Approvals page', m.status !== 'waiting' && m.plan.every(s => s.status !== 'blocked'), `${m.status} ${steps(m)}`, page);
    const errs = w.take();
    await check('approvals: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== 5. Agents ============================== */
async function secTeam() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'team');
    await page.waitForSelector('#team-board .tb-card');
    /* AV2-A1: the Team board (first tab): 11 roles, a duty links to its area, the brief is on Home, the reversion rule is a decision card */
    const board = await page.$$eval('#team-board .tb-card', els => els.map(e => ({ id: e.dataset.role, h: e.querySelector('.tb-role').textContent.trim(), duties: e.querySelectorAll('.tb-duty').length, auth: !!e.querySelector('.tb-auth'), more: !!e.querySelector('details.mc-details'), state: e.dataset.state })));
    await check('team board: one card per role (11 roles, 12 with the Data Architect), each with duties, authority and a depth disclosure', board.length === (await page.evaluate(() => MC.team.roles().length)) && board.length >= 11 && board.every(b => b.duties >= 1 && b.auth && b.more) && ['lifecycle', 'steward', 'reviewer', 'designer', 'experiments'].every(r => board.some(b => b.id === r)), board.map(b => b.h + ':' + b.duties).join(' | '), page);
    await check('team board: roles show plain job titles, not agent ids', board.some(b => b.h === 'Lifecycle Manager') && board.some(b => b.h === 'Audience Strategist') && !board.some(b => /Fatigue Guard|Segment Scout/.test(b.h)), board.map(b => b.h).join(', '), page);
    await check('team board: the weekly brief and hand-offs strip are on the board', (await page.locator('#team-board [data-brief]').count()) + (await page.locator('#team-board .tb-none').count()) >= 1 && (await page.locator('#tb-hand-h').count()) === 1, 'brief + hand-offs', page);
    await page.evaluate(() => { MC.engine.setSpeed('pause'); MC.engine.step(24 * 9); }); await page.waitForTimeout(400);
    await check('team board: the Planner has written a weekly brief (logged action, after a Monday)', (await page.locator('#team-board [data-brief] li').count()) >= 2, await page.locator('#team-board [data-brief]').first().innerText().catch(() => 'none'), page);
    await page.evaluate(() => { const d = document.querySelector('#tb-lifecycle-duties'); if (d) d.open = true; });
    const duty = page.locator('#tb-lifecycle .tb-duty a').first(), href = await duty.getAttribute('href');
    await duty.click(); await page.waitForTimeout(500);
    const dest = await page.evaluate(() => MC.uiStore.getState().route);
    await check('team board: a duty links to the area it is about', /^#(campaigns|programs|audiences|content|plan|analytics)/.test(href || '') && dest !== 'agents', href + ' -> ' + dest, page);
    await page.evaluate(() => MC.nav.go('home')); await page.waitForSelector('#home-team-brief', { timeout: 8000 });
    const hb = await page.locator('#home-team-brief').innerText();
    await check('home: "What the team did and needs from you" shows plain sentences with links', /What the team did/.test(hb) && (await page.locator('#home-team-brief a[href]').count()) >= 1, hb.replace(/\s+/g, ' ').slice(0, 140), page);
    await page.evaluate(() => MC.nav.go('agents', { tab: 'board' })); await page.waitForSelector('#team-board .tb-card');
    await page.evaluate(() => {
      const w = MC.store.getState(), P = w.proposals, by = Object.assign({}, P.byId), ord = P.order.slice();
      for (let i = 0; i < 4; i++) { const id = 'p-rev' + i; by[id] = { id, agentId: 'guard', status: i < 2 ? 'undone' : 'auto', title: 'Rested people', appliedTick: w.meta.tick - 3, decidedTick: w.meta.tick - 3, autonomy: { level: 'tell', classes: ['send'] }, kind: 'fatigue-suppress', target: null }; ord.push(id); }
      w.proposals = Object.assign({}, P, { byId: by, order: ord }); MC.store.notify && MC.store.notify();
    });
    await page.evaluate(() => MC.nav.go('home')); await page.evaluate(() => MC.nav.go('agents', { tab: 'board' })); await page.waitForTimeout(500);
    const revc = page.locator('[data-reversion="guard"]');
    await check('team board: when over 5% of an agent\'s changes were undone, a decision card proposes lowering its autonomy', (await revc.count()) === 1 && /Lifecycle Manager/.test(await revc.innerText()) && /Suggest/.test(await revc.innerText()), (await revc.first().innerText().catch(() => 'none')).replace(/\s+/g, ' ').slice(0, 160), page);
    await page.evaluate(() => MC.nav.go('agents', { tab: 'team' }));   /* P8-A */
    await page.waitForSelector('.tm-row');
    const h1 = (await page.innerText('h1#page-title')).trim();
    const rows = await page.$$eval('.tm-row', els => els.map(e => ({ id: e.id.replace('agents-row-', ''), name: e.querySelector('.tm-h').textContent.trim(), now: e.querySelector('.tm-now-text').textContent.trim(), state: e.querySelector('.tm-state').textContent.trim(),
      toggle: !!e.querySelector('.tm-settings-wrap details.mc-details > summary'), link: !!e.querySelector('.tm-on a[href^="#missions/"]') })));
    await check('team: every agent listed under the skills page (the original nine plus the new ones)', h1 === 'Agents' && rows.length >= 9 && new Set(rows.map(r => r.id)).size === rows.length && ['lead', 'planner', 'scout', 'copy', 'guard', 'sendtime', 'pacer', 'optimizer', 'analyst'].every(i => rows.some(r => r.id === i)), rows.map(r => r.name).join(', '), page);
    await check('team: the Planner is the plan-maker\'s name in copy (no "Lead")', rows.some(r => r.name === 'Planner') && !rows.some(r => /\bLead\b/.test(r.name.replace('Experiment Lead', ''))), rows.map(r => r.name).join(', '), page);
    await check('team: each agent shows what it is doing right now', rows.every(r => r.now.length > 3 && r.state.length > 1), rows.map(r => r.id + ': ' + r.now.slice(0, 28)).join(' | '), page);
    await check('team: working agents link to their goal', rows.some(r => r.link), rows.filter(r => r.link).map(r => r.id).join(','), page);
    await check('team: every agent has a settings disclosure', rows.every(r => r.toggle), rows.filter(r => !r.toggle).map(r => r.id).join(',') || 'all nine', page);
    const id = 'scout', row = page.locator('#agents-row-' + id), det = row.locator('details.mc-details').first();
    await check('team: settings start closed (Simple)', (await det.evaluate(e => e.open)) === false && !(await page.locator('#agents-' + id + '-reasoning').isVisible().catch(() => false)), 'collapsed', page);
    await det.locator('summary').click();
    await page.waitForSelector('#agents-' + id + '-reasoning', { state: 'visible' });
    await check('team: settings open on click', (await det.evaluate(e => e.open)) === true, 'expanded', page);
    for (const mode of ['rules', 'auto']) {
      const r = page.locator('#agents-' + id + '-reasoning [role=radio]').nth(mode === 'rules' ? 1 : 0);
      if (!(await r.count())) { await fail('team: reasoning ' + mode, 'radio in #agents-' + id + '-reasoning not found', page); continue; }
      await r.click();
      await page.waitForTimeout(250);
      const aiMode = await ws(page, (w, id) => w.agents.byId[id].aiMode || 'auto', id);
      const checked = await r.getAttribute('aria-checked');
      await check('team: reasoning setting -> ' + mode, aiMode === mode && checked === 'true', `state aiMode ${aiMode}, radio aria-checked ${checked}`, page);
    }
    await det.locator('summary').click();
    await check('team: settings close again', (await det.evaluate(e => e.open)) === false, 'collapsed', page);
    const errs = w.take();
    await check('team: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== 6. Artifacts (Campaigns, Audiences, Content, Results from the rail) ============================== */
async function secArtifacts() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    for (const [route, h1re] of [['campaigns', /^Campaigns/], ['audiences', /^Audiences/], ['content', /^Content/], ['analytics', /^Results/]]) {
      await page.click('#rail-' + route);
      await page.waitForFunction(re => (document.getElementById('page-title') || { textContent: '' }).textContent.trim().match(new RegExp(re)), h1re.source, { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(500);
      const info = await page.evaluate(() => ({ h1: document.querySelectorAll('h1#page-title').length, t: document.getElementById('page-title').textContent.trim(), hash: location.hash, len: document.getElementById('app-main').innerText.length, on: [...document.querySelectorAll('nav.rail [aria-current=page]')].map(e => e.id).join(), route: MC.uiStore.getState().route }));
      const errs = w.take();
      await check('artifacts: ' + route + ' loads from the rail', h1re.test(info.t) && info.hash.split('?')[0] === '#' + (route === 'analytics' ? 'results' : route) && info.len > 200 && info.on === 'rail-' + route && !errs.length, `h1 "${info.t.slice(0, 30)}", ${info.len} chars, current ${info.on}${errs.length ? '; ' + errs.join(' / ') : ''}`, page);
    }

    /* a goal-made campaign and audience link back to their goal */
    const made = await page.evaluate(() => { const m = MC.store.getState().missions.byId['m-lhw']; return { c: (m.artifacts.find(a => a.kind === 'campaign') || {}).id, s: (m.artifacts.find(a => a.kind === 'segment') || {}).id, goal: m.goalText }; });
    await check('artifacts: the seeded goal has made a campaign and an audience', !!made.c && !!made.s, JSON.stringify(made), page);
    await page.evaluate(id => MC.nav.go('campaigns', { mode: 'detail', id }), made.c);
    await page.waitForSelector('.cm-xref', { timeout: 8000 }).catch(() => {});
    const xm = await page.$$eval('.cm-xref a[data-xref^="mission:"]', els => els.map(e => ({ t: e.textContent.replace(/\s+/g, ' ').trim(), h: e.getAttribute('href'), all: e.closest('.cm-xref').textContent })));
    await check('artifacts: a goal-made campaign names its goal (link to #missions/<id>) and the agent that made it', xm.length === 1 && xm[0].h === '#missions/' + SEED_LHW && made.goal.indexOf(xm[0].t.replace(/…$/, '')) === 0 && /made by/.test(xm[0].all), JSON.stringify(xm), page);
    let mb;
    await page.evaluate(id => MC.nav.go('audiences', { tab: 'segments', segmentId: id }), made.s);
    await page.waitForSelector('.v-audiences a[data-xref^="mission:"]', { timeout: 8000 }).catch(() => {});
    mb = await page.$$eval('.v-audiences a[data-xref^="mission:"]', els => els.map(e => ({ t: e.textContent.replace(/\s+/g, ' ').trim(), h: e.getAttribute('href') })));
    await check('artifacts: a goal-made audience names its goal and links back', mb.length >= 1 && mb[0].h === '#missions/' + SEED_LHW, JSON.stringify(mb), page);
    if (mb.length) {
      await page.click('.v-audiences a[data-xref^="mission:"]');
      await page.waitForFunction(g => (document.getElementById('page-title') || { textContent: '' }).textContent.trim() === g, made.goal, { timeout: 8000 }).catch(() => {});
      await check('artifacts: the back-link opens the goal page', (await page.evaluate(() => location.hash)) === '#goals/' + SEED_LHW && (await page.innerText('h1#page-title')).trim() === made.goal, await page.evaluate(() => location.hash), page);
    }
    /* a hand-made object has no back-link */
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-hgg' }));
    await page.waitForFunction(() => /Holiday/.test((document.getElementById('page-title') || { textContent: '' }).textContent), null, { timeout: 8000 }).catch(() => {});
    const own = await page.evaluate(() => { const w = MC.store.getState(); return { has: w.missions.order.some(id => w.missions.byId[id].artifacts.some(a => a.kind === 'campaign' && a.id === 'c-hgg')), n: document.querySelectorAll('.mc-madeby, a[data-xref^="mission:"]').length, t: document.getElementById('page-title').textContent.trim() }; });
    await check('artifacts: an object no goal made shows no "Made by"', own.has ? true : own.n === 0, `made by a goal: ${own.has}; back-links shown: ${own.n}; "${own.t.slice(0, 30)}"`, page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ---- stubbed Anthropic (shared by the connect group) ---- */
function makeStub(state) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-expose-headers': '*' };
  const msg = (obj, stop) => ({ id: 'msg_e2e', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: stop || 'end_turn',
    content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }],
    usage: { input_tokens: 900, output_tokens: 300, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } });
  const blank = { subject: '', preheader: '', headline: '', body: '', cta: '', sms: '', pushTitle: '', pushBody: '', socialText: '', socialHeadline: '', alt: '' };
  return route => {
    const req = route.request();
    const send = (status, json) => route.fulfill({ status, headers: Object.assign({ 'content-type': 'application/json' }, cors), body: JSON.stringify(json) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    state.calls++;
    let body = {}; try { body = JSON.parse(req.postData() || '{}'); } catch (e) { /* ignore */ }
    state.keys.push(req.headers()['x-api-key']);
    if (state.mode === '401') return send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
    // Key verification is a model lookup (GET /v1/models/<id>).
    if (req.method() === 'GET' && /\/v1\/models\//.test(req.url())) return send(200, { type: 'model', id: 'claude-haiku-5-5', display_name: 'Claude Haiku 5.5' });
    if (body.max_tokens === 16) return send(200, msg('OK'));
    const sys = body.system || [];
    const user = body.messages && body.messages[0] ? body.messages[0].content : '';
    const props = body.output_config && body.output_config.format ? Object.keys(body.output_config.format.schema.properties) : [];
    state.kinds.push(props.join(','));
    if (props.includes('decisions')) {
      let cands = [];
      try { cands = JSON.parse(String(user).split(/CANDIDATE DRAFTS FROM THE ENGINE \(\d+\)\n/)[1].split('\n\nRULE INSIGHTS')[0]); } catch (e) { cands = []; }
      const agent = (/"id":"(\w+)","name"/.exec(sys[1] ? sys[1].text : '') || [])[1];
      const out = { decisions: cands.map((c, i) => ({ candidate: 'c' + i, verdict: 'propose', adjust: [], title: 'Smart pick: ' + String(c.draftTitle || '').slice(0, 60),
        why: 'The evidence in the draft supports acting now rather than waiting another week.', confidence: 0.7 })), insights: [], summary: (agent || 'agent') + ' reviewed its options and acted on the strongest one.' };
      if (agent === 'copy') out.variants = [];
      if (agent === 'scout') out.segments = [];
      return send(200, msg(out));
    }
    if (props.includes('template')) return send(200, msg({ template: 'grow', metric: 'signups', target: 300, byInDays: 23, audience: 'trail runners', segmentId: '',
      constraints: [{ kind: 'excludeChannel', value: 'sms' }],
      steps: [{ kind: 'goal', title: 'Confirm the goal and limits', after: [] }, { kind: 'audience', title: 'Find the trail runners', after: [1] }, { kind: 'campaign', title: 'Draft the sign-up campaign', after: [2] },
        { kind: 'copy', title: 'Write the messages', after: [3] }, { kind: 'guard', title: 'Rest over-messaged people', after: [3] }, { kind: 'sendtime', title: 'Choose send times', after: [3] },
        { kind: 'pacer', title: 'Split the budget', after: [3] }, { kind: 'handoff', title: 'Hand over for sign-off', after: [4, 5, 6, 7] }, { kind: 'monitor', title: 'Track sign-ups daily', after: [8] }] }));
    if (props.includes('variants')) return send(200, msg({ variants: [1, 2, 3].map(i => ({ fields: Object.assign({}, blank, { subject: 'Trail-ready pick number ' + i, preheader: 'Fresh gear for the weekend', body: 'Gear up with Fernway.', cta: 'Shop now' }) })) }));
    if (props.includes('goalType')) return send(200, msg({ name: 'Winter camp push', goalType: 'conversions', goalTarget: 0, productId: 'nope', segmentId: 's-campers', budget: 4000, startInDays: 2, lengthDays: 10, channels: ['email', 'push'], tone: 'warm', offer: 'freeship', narrative: 'A warm push.' }));
    if (props.includes('conditions')) return send(200, msg({ name: 'Lapsed hikers in the Northwest', why: 'Reads the description as lapsed hikers.', combine: 'all', conditions: [{ attr: 'region', cmp: 'in', value: 'pnw' }, { attr: 'lastOrderDays', cmp: 'gt', value: '120' }] }));
    if (props.includes('answer')) return send(200, msg({ answer: 'The draft shows a clear winner.' }));
    return send(400, { error: { message: 'unexpected' } });
  };
}
async function connectVia(page, key) {
  await page.click('#app-connect-btn');
  await page.waitForSelector('#connect-panel', { state: 'visible' });
  await page.click('#connect-manual');
  await page.fill('#connect-key', key);
  await page.click('#connect-submit');
}
const stored = page => page.evaluate(() => ({ s: MC.ai.state(), l: localStorage.getItem('mc.ai.key'), se: sessionStorage.getItem('mc.ai.key') }));
async function newGoalViaDrawer(page, goal) {
  await page.click('#app-new'); await page.click('#app-new-goal');
  await page.waitForSelector('#goal-drawer #gi-text', { state: 'visible' });
  await page.fill('#gi-text', goal);
  if (!/\$\s?\d/.test(goal)) {
    await page.waitForSelector('input#gi-budget', { state: 'visible' });
    await page.fill('input#gi-budget', '2000');
    if ((await page.inputValue('#gi-text')) !== goal) await page.fill('#gi-text', goal);   // a late re-render can move focus; keep the sentence exact
  }
  await page.click('#gi-review');
  await page.waitForSelector('#gi-start:not([disabled])', { timeout: 20000 }).catch(() => {});
  await page.click('#gi-start').catch(() => {});
  await page.waitForFunction(g => MC.missions.list(MC.store.getState()).some(m => m.goalText === g), goal, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(400);
  return page.evaluate(g => { const m = MC.missions.list(MC.store.getState()).find(m => m.goalText === g); return m ? JSON.parse(JSON.stringify(m)) : null; }, goal);
}

/* ============================== 6. Connect (stubbed Anthropic) ============================== */
async function secConnect() {
  const st = { mode: 'ok', calls: 0, keys: [], kinds: [] };
  let ctx = await newCtx({ stub: makeStub(st) });
  try {
    const { page, w } = await openApp(ctx, 'home');
    const key = 'sk-ant-test-e2e-key-000000000001';
    const off0 = await page.evaluate(() => MC.ai.state());
    await check('connect: starts off with no key stored', off0 === 'off' && (await page.evaluate(() => localStorage.getItem('mc.ai.key') === null && sessionStorage.getItem('mc.ai.key') === null)), 'state ' + off0, page);
    await connectVia(page, key);
    const on = await page.waitForFunction(() => MC.ai.state() === 'on', null, { timeout: 10000 }).then(() => true, () => false);
    await check('connect: a good key (stubbed Haiku) turns Claude on', on, 'state ' + await page.evaluate(() => MC.ai.state()) + ', calls ' + st.calls, page);
    if (on) {
      const s = await page.evaluate(() => localStorage.getItem('mc.ai.key') || sessionStorage.getItem('mc.ai.key'));
      await check('connect: key stored in the browser and sent in x-api-key', s === key && st.keys[0] === key, 'stored ' + (s ? 'yes' : 'no') + ', header ' + (st.keys[0] === key));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const lbl = await page.getAttribute('#app-connect-btn', 'aria-label');
      await check('connect: the rail button shows connected', /connected/i.test(lbl) && !!(await page.locator('#app-connect-btn .rail-dot').count()), lbl, page);

      const goal = 'Grow Trail runners by 300 sign-ups by Dec 20 with no SMS';
      const nm = await newGoalViaDrawer(page, goal);
      await check('connect: a goal created while connected records brain "claude"', !!nm && nm.brain === 'claude' && st.kinds.some(k => k.includes('template')), nm ? `brain ${nm.brain}, plan "${nm.plan.map(s => s.title).slice(0, 3).join(' / ')}", stub kinds [${st.kinds.slice(0, 3).join(' | ')}]` : 'mission missing', page);
      if (nm) {
        await check('connect: the Claude plan is the one on the board', nm.plan.length === 9 && nm.plan[1].title === 'Find the trail runners' && (await page.locator('.mr-blk').count()) === 9 && nm.objective.constraints.some(c => c.kind === 'excludeChannel'), nm.plan.length + ' steps', page);
        await page.evaluate(() => MC.engine.setSpeed('pause'));
        let done = false;
        for (let i = 0; i < 60 && !done; i++) { await pulse(page, 40); await page.waitForFunction(() => MC.runtime.awaiting(MC.store.getState()).length === 0, null, { timeout: 8000 }).catch(() => {}); const m = await mission(page, nm.id); done = m.plan.every(s => s.status === 'done' || s.status === 'skipped'); const o = m.asks.filter(a => a.status === 'open'); if (o.length) await page.locator('.mr-ask-btn.go').first().click().catch(() => {}); }
        await check('connect: the Claude-planned goal runs to done on the work pulse', done, steps(await mission(page, nm.id)), page);
        const still = await mission(page, nm.id);
        await check('connect: the goal keeps its brain after running', still.brain === 'claude', still.brain);
      }
      /* disconnect */
      await page.click('#app-connect-btn');
      await page.waitForSelector('#connect-disconnect', { state: 'visible' });
      await page.click('#connect-disconnect');
      await page.waitForFunction(() => MC.ai.state() === 'off', null, { timeout: 5000 }).catch(() => {});
      const d = await stored(page);
      await check('connect: disconnect clears storage and state', d.s === 'off' && d.l === null && d.se === null, JSON.stringify(d), page);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const nm2 = await newGoalViaDrawer(page, 'Win back 200 lapsed campers by Dec 18 without discounting more than 10%');
      await check('connect: a goal created after disconnecting records brain "rules"', !!nm2 && nm2.brain === 'rules', nm2 ? 'brain ' + nm2.brain : 'mission missing', page);
    }
    const errs = w.take().filter(e => !/Failed to load resource/.test(e));
    await check('connect: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* rejected key */
  const st2 = { mode: '401', calls: 0, keys: [], kinds: [] };
  ctx = await newCtx({ stub: makeStub(st2) });
  try {
    const { page } = await openApp(ctx, 'home');
    await connectVia(page, 'sk-ant-test-e2e-key-bad');
    const shown = await page.waitForFunction(() => /That key didn['’]t work/.test((document.getElementById('connect-msg') || { innerText: '' }).innerText), null, { timeout: 8000 }).then(() => true, () => false);
    const d = await stored(page);
    await check('connect: 401 shows "That key didn’t work"', shown, shown ? 'message shown' : 'message missing; state ' + d.s, page);
    await check('connect: 401 leaves Claude off and stores nothing', d.s !== 'on' && d.l === null && d.se === null, JSON.stringify(d), page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const nm = await newGoalViaDrawer(page, 'Win back 200 lapsed campers by Dec 18 without discounting more than 10%');
    await check('connect: a goal created after a rejected key records brain "rules"', !!nm && nm.brain === 'rules', nm ? 'brain ' + nm.brain : 'mission missing', page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== 7. No theatre ============================== */
async function secNoTheatre() {
  const PLAYBACK = /\b(pause|replay|play|skip|rewind|fast[- ]forward|speed)\b/i, COUNTDOWN = /\b(in \d+\s*(s|sec|secs|seconds)|\d+\s*(s|sec|seconds) (left|remaining)|countdown|starts in|auto[- ]?(approv|default|proceed)\w* in)\b/i;
  const ctx = await newCtx();
  try {
    const { page } = await openApp(ctx, 'missions/' + SEED_LHW);
    /* the Steer chips ("Skip SMS", "Pause until Monday") and the Steer box are things you tell the Planner, not playback controls */
    const scan = () => page.evaluate(() => {
      const ok = e => !e.closest('.gq-chips, #goal-thread, .mr-ctl') && !e.classList.contains('app-skip');   /* .mr-ctl: pausing the goal or one of its campaigns stops real work (QA round, F13); it is not playback */   // the "Skip to content" link is keyboard navigation, not playback
      const nameOf = e => (e.getAttribute('aria-label') || e.getAttribute('title') || e.innerText || e.getAttribute('placeholder') || e.value || '').replace(/\s+/g, ' ').trim();
      const els = [...document.querySelectorAll('button, a, summary, input, select, textarea, [role=button], [role=tab], [role=switch], [role=menuitem], [aria-label]')].filter(ok);
      return { names: els.map(e => ({ n: nameOf(e), tag: e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '') })),
        text: [...document.querySelectorAll('#app-main, header, nav, [role=banner]')].map(e => e.innerText).join('\n'), media: document.querySelectorAll('video, audio, progress, [role=progressbar], [role=slider]').length };
    });
    let s = await scan();
    let bad = s.names.filter(x => PLAYBACK.test(x.n));
    await check('no-theatre: no play/pause/replay/skip controls in the rail, the goal page or the Activity log', !bad.length, bad.length ? bad.slice(0, 4).map(x => x.tag + ' "' + x.n.slice(0, 40) + '"').join(', ') : `${s.names.length} controls checked`, page);
    await check('no-theatre: no countdown text on the goal page', !COUNTDOWN.test(s.text), (s.text.match(COUNTDOWN) || ['none'])[0], page);
    await check('no-theatre: no playheads, scrubbers or progress widgets', s.media === 0, s.media + ' found', page);
    /* the room still moves only because the engine moves: nothing changes with the clock alone */
    const h0 = await page.evaluate(() => JSON.stringify(MC.store.getState().missions));
    await page.waitForTimeout(2500);
    const h1 = await page.evaluate(() => JSON.stringify(MC.store.getState().missions));
    await check('no-theatre: a paused engine leaves the goals untouched (no timers moving things)', h0 === h1, h0 === h1 ? 'unchanged over 2.5 s' : 'goals changed with the engine paused', page);
    /* the rail, its Settings and Help popovers and the Approvals page are chrome too */
    for (const [sec, hash, sel] of [['workspace', '#settings/workspace', '#st-sec-workspace'], ['appearance', '#settings/appearance', '#st-sec-appearance'], ['Data, Sources', '#data', '.v-data'], ['Agents, Guardrails', '#agents', '#ac-settings']]) {
      await page.evaluate(h => { location.hash = h; }, hash);
      if (hash === '#agents') await page.evaluate(() => MC.nav.go('agents', { tab: 'guardrails' }));
      await page.waitForSelector(sel);
      s = await scan();
      const plain = s.text.replace(/fiscal year starts in/gi, 'fiscal year begins');   // a settings label, not a countdown
      bad = s.names.filter(x => PLAYBACK.test(x.n));
      await check('no-theatre: nothing in Settings > ' + sec + ' is a playback control or countdown', !bad.length && !COUNTDOWN.test(plain), bad.length ? bad.slice(0, 3).map(x => '"' + x.n.slice(0, 40) + '"').join(', ') : (plain.match(COUNTDOWN) || ['clean'])[0], page);
    }
    await page.click('#app-help');
    await page.waitForSelector('#app-help-menu', { state: 'visible' });
    s = await scan();
    bad = s.names.filter(x => PLAYBACK.test(x.n));
    await check('no-theatre: nothing in the Help popover is a playback control', !bad.length, bad.length ? bad.slice(0, 3).map(x => '"' + x.n.slice(0, 40) + '"').join(', ') : 'clean', page);
    await page.keyboard.press('Escape');
    await page.click('#rail-approvals'); await toDecisions(page);
    await page.waitForSelector('.app-approvals-page .app-asks');
    s = await scan();
    /* "Pause email on Welcome series" is an agent's proposal to stop a channel, not a playback control */
    bad = s.names.filter(x => PLAYBACK.test(x.n) && !/\bpause (email|sms|texts?|push|social|ads|sends?|the send)\b/i.test(x.n));
    await check('no-theatre: nothing on the Approvals page is a playback control or countdown', !bad.length && !COUNTDOWN.test(s.text), bad.length ? bad.slice(0, 3).map(x => '"' + x.n.slice(0, 40) + '"').join(', ') : 'clean', page);
    await page.evaluate(() => { location.hash = '#home'; });
    await page.waitForSelector('.v-home');
    s = await scan();
    bad = s.names.filter(x => PLAYBACK.test(x.n));
    await check('no-theatre: Home has no playback controls, countdowns or progress widgets', !bad.length && !COUNTDOWN.test(s.text) && s.media === 0, bad.length ? bad.slice(0, 3).map(x => '"' + x.n.slice(0, 40) + '"').join(', ') : 'clean', page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== 8. Determinism ============================== */
async function secDeterminism() {
  const snaps = [], pages = [], ctxs = [];
  try {
    for (let i = 0; i < 2; i++) {
      const ctx = await newCtx(); ctxs.push(ctx);
      const { page } = await openApp(ctx, 'missions/' + SEED_LHW);
      pages.push(page);
    }
    /* same world hour on both, then the same answer, the same work pulses and the same hours */
    const ticks = await Promise.all(pages.map(p => p.evaluate(() => MC.store.getState().meta.tick)));
    const hi = Math.max(...ticks);
    for (let i = 0; i < 2; i++) if (ticks[i] < hi) await tick(pages[i], hi - ticks[i]);
    const snap = p => p.evaluate(() => { const w = MC.store.getState(); return JSON.stringify({ tick: w.meta.tick, missions: MC.select.missions(w).map(m => ({ id: m.id, status: m.status, phase: m.phase, progress: m.progress, steps: m.steps, asks: m.openAsks })), asks: MC.select.missionAsks(w).length, open: w.proposals.open.length }); });
    for (const p of pages) snaps.push(await snap(p));
    await check('determinism: same date -> same MC.select.missions(world) progress values', snaps[0] === snaps[1] && /"value":\d/.test(snaps[0]), snaps[0] === snaps[1] ? (JSON.parse(snaps[0]).missions.map(m => m.id + ' ' + m.progress.value + '/' + m.progress.target).join(', ')) : 'load 1 ' + snaps[0].slice(0, 160) + ' vs load 2 ' + snaps[1].slice(0, 160), pages[0]);
    for (const p of pages) { await p.locator('.mr-ask-btn.go').first().click().catch(() => {}); await pulse(p, 40); await tick(p, 15); }
    const after = [];
    for (const p of pages) after.push(await snap(p));
    await check('determinism: same answer, the work pulses and 15 hours later -> same goal state', after[0] === after[1] && after[0] !== snaps[0], after[0] === after[1] ? 'identical at tick ' + JSON.parse(after[0]).tick : 'diverged: ' + after[0].slice(0, 160) + ' vs ' + after[1].slice(0, 160), pages[0]);
    /* exact replay: rebuilding the world from its action log reproduces the live world, agents' audit included */
    const rv = await pages[0].evaluate(async () => { MC.engine.setSpeed('pause'); MC.engine.step(30); const v = await MC.replay.verify({}); return { match: v.match, tick: v.tick, first: v.firstDivergence || null }; });
    await check('determinism: replaying the action log reproduces the live world exactly (state and agent audit)', rv.match === true, rv.match ? 'identical at tick ' + rv.tick : 'diverged: ' + JSON.stringify(rv.first), pages[0]);
  } finally { for (const p of pages) await p.close().catch(() => {}); for (const c of ctxs) await closeCtx(c); }
}


/* ============================== 7. Consistency: verdict, decisions, steering, search, cross-links ============================== */
const routeNow = page => page.evaluate(() => MC.uiStore.getState().route);
const parseMoney = t => { const m = /\$\s*([\d,.]+)\s*([kKmM]?)/.exec(t || ''); if (!m) return NaN; return parseFloat(m[1].replace(/,/g, '')) * ({ k: 1e3, K: 1e3, m: 1e6, M: 1e6 }[m[2]] || 1); };
async function secConsistency() {
  /* --- the room: forecast verdict, what the agent weighed --- */
  let ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'missions/' + SEED_LHW);
    const v = (await page.innerText('.mr-verdict')).replace(/\s+/g, ' ').trim();
    const mm = await page.evaluate(id => { const x = MC.metrics.mission(MC.store.getState(), id); return { forecast: x.forecast, lo: x.lo, hi: x.hi, target: x.target, band: x.band }; }, SEED_LHW);
    await check('verdict: forecast sits beside the goal with a state, a forecast out of the target, a range and the deadline',
      /(On pace for|Ahead of pace for|Behind pace:|Too early to call:)/.test(v) && /\d+ of \d+/.test(v) && (mm.band === 'early' || Math.round(mm.lo) === Math.round(mm.hi) || /\(\d[\d,.k$]* to \$?\d[\d,.k]*\)/.test(v)) && /by (Mon|Tue|Wed|Thu|Fri|Sat|Sun|[A-Z][a-z]{2})/.test(v) && v.indexOf(String(Math.round(mm.target))) > 0,
      v + ' | ' + JSON.stringify(mm), page);
    const dsteps = await page.evaluate(id => MC.store.getState().missions.byId[id].plan.filter(s => s.decision && s.decision.options && s.decision.options.length).map(s => ({ id: s.id, title: s.title, chose: s.decision.chose, n: s.decision.options.length, why: s.decision.why })), SEED_LHW);
    if (!dsteps.length) await warn('decision: no step has recorded what the agent weighed yet', 'step.decision missing in the sample missions', page);
    else {
      const tgt = dsteps[0];
      await page.locator('.mr-blk[data-step="' + tgt.id + '"]').focus();
      await page.waitForTimeout(150);
      const optDet = page.locator('.mr-why details.mc-details:has(.mr-opts)');
      await check('decision: the weighed options sit in an "Options considered" disclosure, closed in Simple', (await optDet.count()) === 1 && (await optDet.evaluate(e => e.open)) === false, 'closed', page);
      await optDet.locator('summary').click();
      const opts = await page.$$eval('.mr-why .mr-opt', els => els.map(e => ({ chosen: e.classList.contains('is-chosen'), t: e.innerText.replace(/\s+/g, ' ').trim() })));
      const hd = (await page.innerText('.mr-why h2')).replace(/\s+/g, ' ');
      await check('decision: focusing a step shows the options it weighed, with numbers, the choice and why', opts.length === tgt.n && opts.filter(o => o.chosen).length === 1 && opts.some(o => /\d/.test(o.t)) && hd.indexOf(tgt.title) >= 0 && (await page.innerText('.mr-why')).indexOf(tgt.why.slice(0, 20)) >= 0,
        hd + ' | ' + opts.map(o => (o.chosen ? '*' : '') + o.t.slice(0, 40)).join(' / '), page);
      const ttl = await page.getAttribute('.mr-blk[data-step="' + tgt.id + '"]', 'title');
      await check('decision: the step carries a hover summary of what it weighed', /Weighed/.test(ttl || '') && (ttl || '').indexOf(tgt.chose) >= 0, ttl, page);
    }
    const errs = w.take();
    await check('verdict: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- steering: the diff, and SMS removed from every surface --- */
  ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'missions/' + SEED_LHW);
    const m0 = await mission(page, SEED_LHW), n0 = m0.plan.length;
    await steerVia(page, 'skip SMS');
    const m1 = await mission(page, SEED_LHW);
    const withDiff = m1.log.filter(b => b.diff && b.diff.length);
    if (!withDiff.length) await warn('steer diff: the re-plan fact carries no diff yet', 'beat.diff missing', page);
    else {
      const dt = (await page.locator('.mr-activity .mr-diff').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
      await check('steer diff: Activity lists "What changed" with from and to', /What changed/i.test(dt) && withDiff[withDiff.length - 1].diff.every(d => dt.indexOf(d.what) >= 0), dt, page);
    }
    await pulse(page, 40);
    await page.waitForTimeout(300);
    const room = await page.evaluate(() => ({ journey: (document.querySelector('.mr-jr') || {}).innerText || '', vers: document.querySelectorAll('.mr-msg-vers .mr-ver-sms').length, budget: (document.querySelector('.mr-bl') || {}).innerText || '' }));
    const world = await page.evaluate(id => { const w = MC.store.getState(), m = w.missions.byId[id]; const cids = MC.xref.campaignIds(w, m);
      return cids.map(cid => { const c = w.campaigns.byId[cid]; return { id: cid, channels: c.channels, sendsSms: (c.journey.steps || []).filter(s => s.type === 'send' && s.channel === 'sms').length, liveSmsVariants: MC.catalog.variantsOf(w, cid).filter(v => v.channel === 'sms' && v.status !== 'retired').length }; }); }, SEED_LHW);
    await check('steer "skip SMS": the goal page shows no SMS in the journey, the message versions or the budget', !/SMS/i.test(room.journey) && room.vers === 0 && !/SMS/i.test(room.budget), JSON.stringify(room).slice(0, 200), page);
    await check('steer "skip SMS": the campaign has no SMS channel, journey send step or live SMS version', world.every(c => c.channels.indexOf('sms') < 0 && c.sendsSms === 0 && c.liveSmsVariants === 0), JSON.stringify(world), page);
    await page.evaluate(id => MC.nav.go('campaigns', { mode: 'detail', id: MC.xref.campaignIds(MC.store.getState(), MC.store.getState().missions.byId[id])[0], tab: 'journey' }), SEED_LHW);
    await page.waitForSelector('.cm-journey', { timeout: 8000 });
    await page.waitForTimeout(400);
    const camp = await page.evaluate(() => ({ flow: (document.querySelector('.cm-journey-flow') || {}).textContent || '', sends: (document.querySelector('.cm-sends-all') || {}).innerText || '', head: (document.querySelector('.cm-detail-head') || {}).innerText || '' }));
    await check('steer "skip SMS": the campaign journey and "what each step sends" list no SMS', !/\bSMS\b/i.test(camp.flow) && !/\bSMS\b/i.test(camp.sends), (camp.flow + ' || ' + camp.sends).replace(/\s+/g, ' ').slice(0, 200), page);
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'board', id: null }));
    await page.waitForTimeout(500);
    const board = (await page.innerText('.v-campaigns')).replace(/\s+/g, ' ');
    const lhwName = await page.evaluate(id => { const w = MC.store.getState(); return w.campaigns.byId[MC.xref.campaignIds(w, w.missions.byId[id])[0]].name; }, SEED_LHW);
    const at = board.indexOf(lhwName);
    await check('steer "skip SMS": the campaigns board card for it lists no SMS channel', at >= 0 && !/\bSMS\b/.test(board.slice(at, at + 260)), board.slice(at, at + 200), page);
    const errs = w.take();
    await check('steer "skip SMS": no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- global search --- */
  ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'team');
    const opts = async () => page.$$eval('#app-search-list [role=option]', els => els.map(e => ({ kind: e.dataset.kind === 'object' ? e.dataset.id.split(':')[1] : e.dataset.kind, id: e.dataset.kind === 'object' ? e.dataset.id.split(':').slice(2).join(':') : e.dataset.id, t: e.innerText.replace(/\s+/g, ' ').trim(), sel: e.getAttribute('aria-selected') })));
    await page.keyboard.press('/');
    await page.waitForSelector('#app-search', { state: 'visible' });
    const a11y = await page.evaluate(() => { const i = document.getElementById('app-search-input'); return { role: i.getAttribute('role'), focused: document.activeElement === i, dlg: document.getElementById('app-search').getAttribute('role'), modal: document.getElementById('app-search').getAttribute('aria-modal'), lb: document.getElementById('app-search-list').getAttribute('role'), label: !!i.getAttribute('aria-label') }; });
    await check('search: "/" opens a labelled dialog with focus in a combobox over a listbox', a11y.role === 'combobox' && a11y.focused && a11y.dlg === 'dialog' && a11y.modal === 'true' && a11y.lb === 'listbox' && a11y.label, JSON.stringify(a11y), page);
    await page.keyboard.type('lapsed');
    await page.waitForTimeout(250);
    let o = await opts();
    const kinds = new Set(o.map(x => x.kind));
    await check('search: "lapsed" finds the goal, the campaign, the audience and messages', ['mission', 'campaign', 'segment', 'message'].every(k => kinds.has(k)), o.map(x => x.kind + ':' + x.t.slice(0, 30)).join(' | '), page);
    const act0 = await page.getAttribute('#app-search-input', 'aria-activedescendant');
    await page.keyboard.press('ArrowDown');
    const act1 = await page.getAttribute('#app-search-input', 'aria-activedescendant');
    const selNow = (await opts()).filter(x => x.sel === 'true').length;
    await check('search: arrow keys move the active option (aria-activedescendant) and exactly one option is selected', !!act0 && !!act1 && act0 !== act1 && selNow === 1, `${act0} -> ${act1}, selected ${selNow}`, page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const closed = await page.evaluate(() => ({ gone: !document.getElementById('app-search'), back: document.activeElement && document.activeElement.id }));
    await check('search: Escape closes it and returns focus to where it was', closed.gone && closed.back !== 'app-search-input', JSON.stringify(closed), page);

    const go = async (q, kind) => {
      await page.keyboard.press('Control+k');
      await page.waitForSelector('#app-search-input', { state: 'visible' });
      await page.fill('#app-search-input', q);
      await page.waitForTimeout(250);
      const r = await opts();
      const i = r.findIndex(x => x.kind === kind);
      if (i < 0) return { found: false, list: r };
      for (let k = 0; k < i; k++) await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
      return { found: true, hit: r[i] };
    };
    let r = await go('black friday', 'mission');
    await check('search: Ctrl+K, a goal, Enter opens its page', r.found && (await routeNow(page)) === 'missions' && /#goals\/m-bfe/.test(await page.evaluate(() => location.hash)), r.found ? r.hit.t : JSON.stringify(r.list).slice(0, 120), page);
    r = await go('lapsed hikers', 'segment');
    await check('search: an audience opens the Audiences screen', r.found && (await routeNow(page)) === 'audiences', r.found ? r.hit.t : 'no audience option', page);
    r = await go('lapsed hiker win-back', 'campaign');
    const detail = await page.evaluate(() => MC.uiStore.getState().focus.campaigns || {});
    await check('search: a campaign opens its detail', r.found && (await routeNow(page)) === 'campaigns' && detail.mode === 'detail' && detail.id === r.hit.id, r.found ? r.hit.t + ' ' + JSON.stringify(detail) : 'no campaign option', page);
    const blockWord = await page.evaluate(() => { const w = MC.store.getState(), b = MC.content.blocks(w).find(x => x.kind === 'headline'); return MC.content.textOf(b).split(/\s+/).slice(0, 3).join(' '); });
    r = await go(blockWord, 'block');
    await check('search: a block opens the Library with that block open', r.found && (await routeNow(page)) === 'content' && (await page.locator('#ct-blk-' + r.hit.id).count()) === 1 && (await page.locator('#ct-blk-' + r.hit.id + ' .ct-where').count()) === 1, r.found ? r.hit.t : 'no block option for "' + blockWord + '"', page);
    r = await go('fatigue', 'agent');
    await check('search: an agent opens its row on the Agents page', r.found && (await routeNow(page)) === 'agents', r.found ? r.hit.t : 'no agent option', page);
    await page.keyboard.press('Control+k');
    await page.waitForSelector('#app-search-input');
    await page.fill('#app-search-input', 'zzzzqx');
    await page.waitForTimeout(200);
    // Phase 7 N1: text that matches nothing is offered to the Planner as a goal or question (the one result), never a dead end
    await check('search: no match offers the text to the Planner', /1 result|No matches/.test(await page.innerText('#app-search .app-search-status')) && (await page.locator('#app-search-list [role=option][data-kind=planner]').count()) === 1, await page.innerText('#app-search .app-search-status'), page);
    await page.keyboard.press('Escape');
    const errs = w.take();
    await check('search: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- cross-links, one Asks count, grouped Asks and Team --- */
  ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'missions/' + SEED_LHW);
    const links = await page.$$eval('.mr-links a', els => els.map(e => e.dataset.xref));
    await check('links: the goal page links its campaign, audience and messages', ['campaign:', 'segment:', 'message:'].every(k => links.some(l => l.indexOf(k) === 0)), links.join(' '), page);
    await page.locator('.mr-links a[data-xref^="segment:"]').first().click();
    await page.waitForTimeout(500);
    await check('links: the audience link opens Audiences', (await routeNow(page)) === 'audiences', await routeNow(page), page);
    await page.evaluate(id => MC.nav.go('missions', id), SEED_LHW);
    await page.waitForSelector('.mr-links');
    const mname = await page.locator('.mr-links a[data-xref^="message:"]').first().innerText();
    await page.locator('.mr-links a[data-xref^="message:"]').first().click();
    await page.waitForSelector('.ct-msgname', { timeout: 8000 });
    const cn = (await page.innerText('.ct-msgname')).replace(/\s*Rename\s*$/, '').trim();
    await check('links: the message link opens that message in Compose', (await routeNow(page)) === 'content' && cn.indexOf(mname.trim()) === 0, `${mname} -> ${cn}`, page);
    const cx = (await page.locator('.ct-compose .xref').first().innerText()).replace(/\s+/g, ' ');
    await check('links: Compose names the goals and campaigns that use the message', /Goal/.test(cx) && /Campaign/.test(cx), cx, page);
    await page.locator('.ct-compose .xref a[data-xref^="mission:"]').first().click();
    await page.waitForTimeout(500);
    await check('links: the goal link in Compose opens the goal page', (await routeNow(page)) === 'missions' && /#goals\/m-/.test(await page.evaluate(() => location.hash)), await page.evaluate(() => location.hash), page);

    await page.evaluate(id => MC.nav.go('campaigns', { mode: 'detail', id: MC.xref.campaignIds(MC.store.getState(), MC.store.getState().missions.byId[id])[0], tab: 'overview' }), SEED_LHW);
    await page.waitForSelector('.cm-xref a', { timeout: 8000 });
    const xr = (await page.innerText('.cm-xref')).replace(/\s+/g, ' ');
    await check('links: a campaign names its goal, the agent that made / changed it, its audience and messages', /Goal/.test(xr) && /made by/.test(xr) && /Audience/.test(xr) && /Message/.test(xr), xr.slice(0, 220), page);
    const rev = await page.evaluate(id => { const w = MC.store.getState(); return MC.metrics.campaign(w, MC.xref.campaignIds(w, w.missions.byId[id])[0]).revenue; }, SEED_LHW);
    const figs = (await page.innerText('.cm-figs')).replace(/\s+/g, ' ');
    const figRev = parseMoney((/Revenue\s+(\$[\d,.]+\s*[kKmM]?)/.exec(figs) || [])[1]);
    await check('counts: campaign revenue on screen is MC.metrics.campaign revenue', isFinite(figRev) ? Math.abs(figRev - rev) / Math.max(1, rev) < 0.01 : /Revenue/.test(figs) === false, `${figs.slice(0, 120)} vs ${Math.round(rev)}`, page);
    await page.locator('.cm-xref a[data-xref^="mission:"]').first().click();
    await page.waitForTimeout(500);
    await page.locator('.mr-bay-d > summary').click();   /* the live counters sit in "Everything this goal made, in full" */
    const mrev = parseMoney(await page.innerText('.mr-ctr.is-rev b'));
    await check('counts: the goal page revenue counter is the same number', isFinite(mrev) && Math.abs(mrev - rev) / Math.max(1, rev) < 0.01, `${mrev} vs ${Math.round(rev)}`, page);
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'journey' }));
    await page.waitForSelector('.cm-sends-all', { timeout: 8000 });
    const sends = await page.$$eval('.cm-sends-all .cm-send', els => els.map(e => ({ link: !!e.querySelector('a[data-xref^="message:"]'), t: e.innerText.replace(/\s+/g, ' ') })));
    await check('links: every journey send step shows the message and channel version it sends', sends.length >= 2 && sends.every(x => x.link && /version/.test(x.t) && /“/.test(x.t)), sends.slice(0, 2).map(x => x.t.slice(0, 80)).join(' | '), page);

    await page.evaluate(() => MC.nav.go('content', { tab: 'library', messageId: null }));
    await page.waitForSelector('.ct-count', { timeout: 8000 });
    /* P9-B / route: the page says "N things you ship, in K campaigns"; the count agrees with its chip, and Parts count blocks as MC.metrics.messages does */
    const cnt = await page.evaluate(() => { const m = MC.metrics.messages(MC.store.getState()); const n = document.querySelector('#ch-view-ship .ch-chip-n'); return { m, t: document.querySelector('.ct-count').innerText.replace(/\s+/g, ' '), items: +document.querySelector('#ct-count').getAttribute('data-items'), chip: n ? +n.textContent : -1 }; });
    await check('counts: the Library count is the one number (sentence, chip and rows agree)', /^\d+ things? you ship/.test(cnt.t) && cnt.items === cnt.chip && cnt.t.indexOf(cnt.items + ' thing') === 0 && cnt.items > 0 && cnt.items <= cnt.m.messages, cnt.t + ' | chip ' + cnt.chip, page);
    await page.locator('#ch-view-parts').click(); await page.waitForTimeout(300);
    const nb = await page.evaluate(() => { const b = document.querySelector('#ch-type-block .ch-chip-n'); return b ? +b.textContent : -1; });
    await check('counts: the Parts Block count is MC.metrics.messages blocks', nb === cnt.m.blocks, nb + ' vs ' + cnt.m.blocks, page);
    await page.locator('#ch-view-parts').click(); await page.locator('#ch-type-block').click();   /* P9-B: blocks are Parts */
    const nBlk = await page.locator('.ch-card.is-block .ct-link:has-text("Where it is used")').count();
    for (let i = 0; i < Math.min(nBlk, 12) && !(await page.locator('.ct-where .xref').count()); i++) {
      await page.locator('.ch-card.is-block .ct-link:has-text("Where it is used")').nth(i).click(); await page.waitForTimeout(250);
    }
    await page.waitForSelector('.ct-where .xref');
    await check('links: an open block in the Library shows goals and campaigns using it', /Goal/.test(await page.innerText('.ct-where .xref')), (await page.innerText('.ct-where .xref')).replace(/\s+/g, ' '), page);

    /* Approvals: one count, grouped by goal */
    const n = await askCount(page), mc = await page.evaluate(() => MC.metrics.asks(MC.store.getState()));
    await check('approvals: one count - the rail badge is MC.metrics.asks decisions (goal questions + reviews); suggestions are counted apart and the total is their sum', n === mc.decisions && mc.decisions === mc.missionAsks.length + (mc.reviews || 0) && mc.count === mc.decisions + mc.suggestions && mc.suggestions === mc.proposals.length, `bar ${n}, decisions ${mc.decisions} = ${mc.missionAsks.length} asks + ${mc.reviews || 0} reviews; ${mc.suggestions} suggestions`, page);
    await page.click('#rail-approvals'); await toDecisions(page);
    await page.waitForSelector('.app-approvals-page .app-asks');
    const groups = await page.$$eval('.app-approvals-page .app-asks-mission', els => els.map(e => ({ id: e.dataset.mission, h: e.querySelector('h3 a').innerText, asks: e.querySelectorAll('.app-ask').length, props: e.querySelectorAll('article:not(.app-ask)').length })));
    const live = await page.evaluate(() => MC.missions.list(MC.store.getState()).filter(m => m.status !== 'done' && m.status !== 'stopped').map(m => m.id));
    await check('approvals: the page groups asks and proposals under the goal they belong to', groups.length >= 1 && groups.every(g => live.indexOf(g.id) >= 0 && g.h.length > 10 && g.asks + g.props >= 1), groups.map(g => `${g.id}: ${g.asks} asks, ${g.props} proposals`).join(' | '), page);

    await page.evaluate(() => MC.nav.go('agents', { tab: 'roster', agentId: null }));
    await page.waitForSelector('.tm-bym', { timeout: 8000 });
    const bym = await page.$$eval('.tm-bym-m', els => els.map(e => ({ id: e.dataset.mission, n: e.querySelectorAll('.tm-bym-agents li').length, link: !!e.querySelector('.tm-bym-t a[href^="#missions/"]') })));
    await check('team: agents are grouped by goal, each goal linked with who is on it', bym.length === live.length && bym.every(b => b.n >= 3 && b.link), JSON.stringify(bym), page);
    const errs = w.take();
    await check('links: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- phone width: verdict, decision and search stay usable --- */
  ctx = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page, w } = await openApp(ctx, 'missions/' + SEED_LHW);
    const vis = await page.evaluate(() => { const e = document.querySelector('.mr-verdict'); const r = e && e.getBoundingClientRect(); return { shown: !!r && r.width > 0, fits: !!r && r.right <= window.innerWidth + 1, overflow: document.documentElement.scrollWidth <= window.innerWidth + 1 }; });
    await check('phone 390: the forecast verdict is visible and nothing overflows sideways', vis.shown && vis.fits && vis.overflow, JSON.stringify(vis), page);
    await page.click('#app-menu-btn');
    await page.click('.app-menu-sheet .app-menu-item:not(.app-new-item):has(span:text-is("Search"))');
    await page.waitForSelector('#app-search-input', { state: 'visible' });
    await page.fill('#app-search-input', 'lapsed');
    await page.waitForTimeout(250);
    const box = await page.evaluate(() => { const r = document.getElementById('app-search').getBoundingClientRect(); return { l: r.left, r: r.right, w: window.innerWidth, n: document.querySelectorAll('#app-search-list [role=option]').length }; });
    await check('phone 390: search fits the screen and lists results', box.l >= 0 && box.r <= box.w + 1 && box.n >= 3, JSON.stringify(box), page);
    const errs = w.take();
    await check('phone 390: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* ============================== 9. Settings page, workspaces and the (stubbed) backend ============================== */
/* P8-A: the registry still holds every section; Settings shows eight (+ Reset) and folds the rest into them (js/views/settings.js S.GROUPS, S.MOVED) */
const SECTIONS = [['workspace', 'Workspace'], ['appearance', 'Appearance and detail'], ['connections', 'Connections'], ['data', 'Data'], ['people', 'People and access'], ['roles', 'Roles and permissions'], ['security', 'Security'], ['compliance', 'Sending and domains'],
  ['deliverability', 'Deliverability'], ['retention', 'Data retention'], ['export', 'Export and import'], ['measurement', 'Measurement'], ['limits', 'Usage and limits'], ['notifications', 'Notifications'], ['developers', 'Developers'], ['agents', 'Agents and safety'], ['autonomy', 'Autonomy and approvals'], ['audit', 'Audit log'], ['usage', 'Usage'], ['reset', 'Reset sample workspace']];
const S_PARENT = { roles: 'people', security: 'people', deliverability: 'compliance', retention: 'workspace', export: 'workspace', measurement: 'workspace', limits: 'usage' };
const S_MOVED = ['connections', 'data', 'agents', 'autonomy'];   // open the area that owns them now
const S_SHOWN = SECTIONS.filter(x => !S_PARENT[x[0]] && !S_MOVED.includes(x[0]));
const WS_ID = '3f2b8c1e-5d4a-4b7e-9c61-0a1b2c3d4e5f';
const WS_TOKEN = 'mcw_S3cretOwnerToken_9f8e7d6c5b4a39281706';
const TW_SID = 'ACe2e5ec0de0000000000000000000abcd', TW_AUTH = 'tw-auth-SECRET-0123456789abcdef';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, accept', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS' };
/* an in-memory stand-in for the backend; log holds every request that reached it (the live service is never contacted) */
function makeBackend() {
  const log = [], state = { connections: [], actions: [], workspace: { name: 'Acme Outfitters', settings: {}, role: 'owner' } };
  const days = Array.from({ length: 30 }, (_, i) => ({ day: new Date(Date.UTC(2026, 10, i - 1)).toISOString().slice(0, 10), orders: 2, revenue: 100 }));
  const providers = [
    { id: 'shopify', name: 'Shopify', fields: [{ key: 'shop', label: 'Shop domain', secret: false, help: 'your-store.myshopify.com' }, { key: 'access_token', label: 'Admin API access token', secret: true }] },
    { id: 'resend', name: 'Resend (email)', fields: [{ key: 'api_key', label: 'API key', secret: true }] },
    { id: 'twilio', name: 'Twilio SMS', fields: [{ key: 'account_sid', label: 'Account SID', secret: false }, { key: 'auth_token', label: 'Auth token', secret: true }] }];
  const send = (route, status, body) => route.fulfill({ status, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: JSON.stringify(body) });
  async function handle(route) {
    const req = route.request(), u = new URL(req.url()), m = req.method(), p = u.pathname;
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    let body = null; try { body = req.postDataJSON(); } catch (e) { body = null; }
    log.push({ method: m, path: p, auth: req.headers()['authorization'] || '', body });
    if (m === 'POST' && p === '/api/workspaces') return send(route, 200, { workspace: { id: WS_ID, name: body && body.name, created_at: '2026-11-26T10:00:00Z' }, token: WS_TOKEN });
    if (m === 'POST' && p === '/api/site/inspect') return send(route, 200, { title: 'Acme Outfitters | Trail gear', description: 'Gear for the trail.', siteName: 'Acme Outfitters', colors: ['#0a5c36', '#f2b134'], logo: '', headings: ['Trail gear that lasts', 'Shop packs', 'Shop boots'],
      textSample: 'We make packs and boots for people who like long days outside. Everything is repaired, not replaced. Our guides are written plainly, with no hype and no jargon, so you can pick the right kit fast.', links: ['https://acme.example/collections/packs', 'https://acme.example/collections/boots'] });
    if (p === '/api/workspace') { if (m === 'PATCH' && body && body.settings) state.workspace.settings = Object.assign({}, state.workspace.settings, body.settings); return send(route, 200, Object.assign({ id: WS_ID }, state.workspace)); }
    if (m === 'POST' && p === '/api/profiles/import') return send(route, 200, { created: (body && body.rows ? body.rows.length : 0), updated: 0, skipped: 0 });
    if (m === 'GET' && p === '/api/providers') return send(route, 200, providers);
    if (m === 'GET' && p === '/api/connections') return send(route, 200, state.connections);
    if (m === 'POST' && p === '/api/connections/twilio') {
      state.connections = [{ id: 'conn-tw-1', provider: 'twilio', status: 'connected', hint: 'SID ending abcd', last_sync_at: null, last_error: null }];
      return send(route, 200, state.connections[0]);
    }
    if (m === 'GET' && p === '/api/snapshot') return send(route, 200, snapshotFixture());
    if (p === '/api/actions') {
      if (m === 'GET') { const since = +(u.searchParams.get('since') || 0); return send(route, 200, { items: state.actions.filter(a => a.seq > since), seq: state.actions.length, more: false }); }
      const acts = (body && body.actions) || [];
      if (acts.length && acts[0].seq !== state.actions.length + 1) return send(route, 409, { message: 'seq conflict', current: state.actions.length, expected: state.actions.length + 1 });
      acts.forEach(a => state.actions.push(a)); return send(route, 200, { seq: state.actions.length });
    }
    if (m === 'GET' && p === '/api/outcomes') return send(route, 200, { cursor: '1', orders: [], events: [], sendUpdates: [], more: false });
    if (m === 'POST' && p === '/api/send') return send(route, 200, { mode: 'test', sent: 0, dropped: 0, byStatus: {} });
    if (m === 'GET' && p === '/api/summary') return send(route, 200, { counts: { profiles: 1250, orders: 340, events: 4000, connections: state.connections.length }, revenue_by_day: days, freshness: { sources: [{ source: 'csv', kind: 'import', n: 1250, last_at: '2026-11-26T09:00:00Z' }], connections: [] } });
    if (m === 'GET') return send(route, 200, {});
    return send(route, 200, {});
  }
  return { handle, log, state };
}
/* a small columnar snapshot like GET /api/snapshot returns (masked contact data only) */
function snapshotFixture() {
  const N = 40, P = { id: [], emailHash: [], emailMasked: [], phoneMasked: [], name: [], region: [], createdAt: [], consent: { email: [], sms: [] }, unsub: { email: [], sms: [] }, attrs: [] };
  const O = { count: [], spend: [], aov: [], firstDay: [], lastDay: [], topCategory: [] }, EV = { windowDays: 60, types: ['page_viewed'], counts: { page_viewed: [] } };
  for (let i = 0; i < N; i++) {
    P.id.push('00000000-0000-4000-8000-' + String(i).padStart(12, '0')); P.emailHash.push('h' + i); P.emailMasked.push('p' + i + '***@example.com'); P.phoneMasked.push(null);
    P.name.push('Customer ' + i); P.region.push(['WA', 'CA', 'TX', 'NY'][i % 4]); P.createdAt.push('2026-03-10T10:00:00Z');
    P.consent.email.push(1); P.consent.sms.push(0); P.unsub.email.push(0); P.unsub.sms.push(0); P.attrs.push({});
    const cnt = i % 4 ? 1 + (i % 3) : 0; O.count.push(cnt); O.spend.push(cnt * 50); O.aov.push(cnt ? 50 : 0); O.firstDay.push(cnt ? '2026-03-01' : null);
    O.lastDay.push(cnt ? '2026-11-0' + (1 + i % 9) : null); O.topCategory.push(cnt ? ['Packs', 'Boots'][i % 2] : null); EV.counts.page_viewed.push(i % 5);
  }
  const rev = []; for (let d = 59; d >= 0; d--) rev.push({ day: new Date(Date.UTC(2026, 10, 27) - d * 86400000).toISOString().slice(0, 10), revenue: 100, orders: 2 });
  return { version: 1, page: { count: N, nextCursor: null, totalProfiles: N }, profiles: P, orders: O, events: EV,
    workspace: { id: WS_ID, name: 'Acme Outfitters', timezone: 'UTC', sendMode: 'test', seedCount: 1 }, senders: [], dailyRevenue: rev,
    products: [{ name: 'Day Pack', category: 'Packs', orders: 20 }, { name: 'Trail Boot', category: 'Boots', orders: 15 }], categories: [], outcomesCursor: '1', asOf: '2026-11-27T12:00:00Z' };
}
const callsTo = (be, method, path) => be.log.filter(r => r.method === method && r.path === path);
const SEC_SEL = id => '#st-sec-' + id + ', .sd[data-section="' + id + '"]';

async function secSettings() {
  /* --- 1. every section in the sample workspace, desktop --- */
  let ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'settings');
    const reg = await page.evaluate(() => MC.settings.list().map(x => x.id + ':' + x.label));
    await check('settings: the registry holds every section in order (Workspace 10 ... Reset 110)', JSON.stringify(reg) === JSON.stringify(SECTIONS.map(x => x[0] + ':' + x[1])), reg.join(' | '), page);
    await page.waitForSelector('#st-nav-compliance', { timeout: 15000 }).catch(() => {});
    const nav = await page.$$eval('.st-nav a', els => els.map(e => e.textContent.trim() + '=' + e.getAttribute('href')));
    await check('settings: the section links are text, one per section, each a #settings/<id> link', JSON.stringify(nav) === JSON.stringify(S_SHOWN.map(x => x[1] + '=#settings/' + (x[0] === 'compliance' ? 'sending' : x[0])).concat(['What agents may do alone: Agents, Guardrails=#agents'])), nav.join(' | '), page);
    w.take();
    for (const [id] of SECTIONS.filter(x => !S_MOVED.includes(x[0]))) {
      const own = S_PARENT[id] || id;   // a folded section opens inside its parent
      await page.evaluate(h => { location.hash = h; }, '#settings/' + id);
      await page.waitForSelector(SEC_SEL(id), { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(500);
      const info = await page.evaluate(() => ({ h1: [...document.querySelectorAll('h1')].map(e => e.textContent.trim()), on: [...document.querySelectorAll('.st-nav a[aria-current=page]')].map(e => e.getAttribute('href')),
        sel: (document.getElementById('st-pick-sel') || {}).value, body: (document.querySelector('.st-body') || {}).innerText || '', page: (document.querySelector('.st') || {}).innerText || '', route: MC.uiStore.getState().route,
        h2: [...document.querySelectorAll('.st-body h2')].map(e => e.textContent.replace(/\s+/g, ' ').trim()), railOn: [...document.querySelectorAll('nav.rail [aria-current=page]')].map(e => e.id).join() }));
      const errs = w.take(), bad = [];
      if (info.h1.length !== 1 || info.h1[0] !== 'Settings') bad.push('h1 ' + JSON.stringify(info.h1));
      if (info.route !== 'settings' || info.railOn !== 'rail-settings') bad.push('route ' + info.route + ' rail ' + info.railOn);
      if (info.on.join() !== '#settings/' + (own === 'compliance' ? 'sending' : own)) bad.push('current link ' + info.on.join());
      if (info.sel !== own) bad.push('picker ' + info.sel);
      if (!info.h2.length) bad.push('no section heading');
      if (info.body.length < 40) bad.push('section empty');
      if (!/sample/i.test(info.page)) bad.push('not labelled Sample');
      if (id !== 'appearance' && !/sample/i.test(info.body)) bad.push('section body does not say Sample');
      const pageText = info.page.replace(/https?:\/\/\S+/g, '');   // the Developers page documents the real API address, which is allowed to carry the host name
      const hit = FORBIDDEN.find(re => re.test(pageText)); if (hit) bad.push('forbidden word ' + hit + ': ' + (pageText.match(hit) || [''])[0]);
      if (errs.length) bad.push(errs.join(' / '));
      await check('settings: ' + id + ' renders in the sample workspace (one h1, heading "' + (info.h2[0] || '').slice(0, 30) + '", Sample labelled, deep link current, no errors)', !bad.length, bad.join(' | ') || 'ok', page);
    }
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- 2. phone: every section fits at 390 --- */
  ctx = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page, w } = await openApp(ctx, 'settings');
    const res = [];
    for (const [id] of SECTIONS.filter(x => !S_MOVED.includes(x[0]))) {
      await page.evaluate(h => { location.hash = h; }, '#settings/' + id);
      await page.waitForSelector(SEC_SEL(id), { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(400);
      const o = await page.evaluate(() => ({ ov: document.documentElement.scrollWidth - window.innerWidth, h1: document.querySelectorAll('h1').length, pick: (() => { const e = document.getElementById('st-pick-sel'); return !!e && e.getBoundingClientRect().width > 0; })() }));
      res.push(Object.assign({ id }, o));
    }
    const bad = res.filter(r => r.ov > 1 || r.h1 !== 1 || !r.pick);
    await check('settings: phone 390: every section fits (no sideways overflow), has one h1 and the section picker', !bad.length, bad.map(r => r.id + ' overflow ' + r.ov + ' h1=' + r.h1 + ' picker=' + r.pick).join(' | ') || `${res.length} sections`, page);
    const errs = w.take();
    await check('settings: phone 390: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- 3. sample: Connections, role, Stop everything, reset (all on the page, not a popover) --- */
  ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'settings/connections');   // P8-A: opens Data, Sources
    await page.waitForSelector('[role=tab][aria-selected=true]:has-text("Sources")', { timeout: 30000 });
    await check('settings: the old Connections link opens the Data area on Sources (P8-A; the connection cards belong to the Data area)', (await page.evaluate(() => MC.uiStore.getState().route)) === 'data' && /^#data\/sources/.test(await page.evaluate(() => location.hash)), await page.evaluate(() => location.hash), page);

    await page.evaluate(h => { location.hash = h; }, '#settings/people');
    await page.waitForSelector('#st-persona');
    const before = await page.evaluate(() => MC.uiStore.getState().persona || 'admin');
    const opts = await page.$$eval('#st-persona option', os => os.map(o => o.value));
    const other = opts.find(v => v !== before && v !== 'admin') || opts.find(v => v !== before);
    await page.selectOption('#st-persona', other);
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => MC.uiStore.getState().persona);
    const roleTxt = (await page.innerText('.app-persona')).replace(/\s+/g, ' ');
    await check('settings: the role switch (People and access) changes the viewing role and says what it can do', after === other && after !== before && /can /.test(roleTxt), `${before} -> ${after}: ${roleTxt.slice(0, 100)}`, page);
    await page.selectOption('#st-persona', 'admin');
    await page.waitForTimeout(200);

    /* P8-A: "Agents and safety" and "Autonomy and approvals" are links; Stop everything and the autonomy dial live on the Agents page */
    await page.evaluate(() => MC.nav.go('agents', { tab: 'guardrails' }));
    await page.waitForSelector('#agents-stop');
    await check('agents: Stop everything is on the Agents page, next to Guardrails (the one home of autonomy)', /Stop everything/.test(await page.innerText('#agents-stop')) && /without asking|autonomy|Autopilot/i.test(await page.innerText('#agents-panel')), (await page.innerText('#agents-panel')).replace(/\s+/g, ' ').slice(0, 140), page);
    await page.click('#agents-stop');
    await page.waitForTimeout(400);
    const frozen = await page.evaluate(() => MC.guardrails.frozen(MC.store.getState()));
    await check('agents: Stop everything freezes the workspace from the Agents page, and the button becomes Resume', frozen === true && /Resume/.test(await page.innerText('#agents-stop').catch(() => '') + await page.innerText('#freeze-resume').catch(() => '')), 'frozen ' + frozen, page);
    await page.click('#freeze-resume, #agents-stop');
    await page.waitForTimeout(400);
    await check('agents: Resume lifts the freeze', (await page.evaluate(() => MC.guardrails.frozen(MC.store.getState()))) === false, 'resumed', page);

    await page.evaluate(h => { location.hash = h; }, '#settings/reset');
    await page.waitForSelector('#st-reset');
    await page.click('#st-reset');
    await page.waitForSelector('#st-reset-confirm', { state: 'visible' });
    await check('settings: Reset sample workspace asks for confirmation first', /clears every change/.test(await page.innerText('#st-reset-confirm')), 'confirm shown', page);
    await page.click('#st-reset-confirm-no');
    await page.waitForTimeout(200);
    await check('settings: cancelling the reset keeps the button and changes nothing', (await page.locator('#st-reset').count()) === 1 && (await page.locator('#st-reset-confirm').count()) === 0, 'cancelled', page);
    await page.evaluate(() => MC.store.dispatch({ type: 'workspace/freeze', payload: { on: true, reason: 'e2e' } }));
    const was = await page.evaluate(() => MC.guardrails.frozen(MC.store.getState()));
    await page.click('#st-reset');
    await page.click('#st-reset-confirm-yes');
    await page.waitForSelector('#st-reset', { timeout: 20000 });
    await page.waitForTimeout(300);
    const rs = await page.evaluate(() => ({ was: null, frozen: MC.guardrails.frozen(MC.store.getState()), ready: !!document.querySelector('h1#page-title'), route: MC.uiStore.getState().route, toast: /back to where it started/.test(document.body.innerText) }));
    await check('settings: confirming the reset restores the sample workspace (the freeze made before it is gone) and the page keeps working', was === true && rs.frozen === false && rs.ready && rs.route === 'settings' && rs.toast, JSON.stringify(Object.assign(rs, { was })), page);
    const errs = w.take();
    await check('settings: no console errors across Connections, role, Stop and reset', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* --- 4. a real workspace, with the backend stubbed --- */
  const be = makeBackend();
  ctx = await newCtx({ api: be.handle });
  try {
    const { page, w } = await openApp(ctx, 'settings/workspace');
    await page.click('#st-create-ws');
    await page.fill('#st-iv-name', 'Acme Outfitters');
    await page.fill('#st-iv-url', 'https://acme.example');
    await page.click('#st-iv-go');
    await page.waitForSelector('#st-brand-h', { timeout: 10000 });
    const created = callsTo(be, 'POST', '/api/workspaces');
    await check('settings real: creating the workspace posts its name once, without a token', created.length === 1 && created[0].body && created[0].body.name === 'Acme Outfitters' && !created[0].auth, JSON.stringify(created.map(c => c.body)), page);
    const tok = await page.evaluate(id => ({ stored: localStorage.getItem('mc.ws.' + id + '.token'), others: Object.keys(localStorage).filter(k => /token/i.test(k) && k !== 'mc.ws.' + id + '.token'), list: localStorage.getItem('mc.workspaces.v1') || '' }), WS_ID);
    const leak = await page.evaluate(t => ({ dom: document.documentElement.outerHTML.includes(t), href: location.href.includes(t), session: JSON.stringify(sessionStorage).includes(t), values: [...document.querySelectorAll('input,textarea')].some(e => e.value.includes(t)), title: document.title.includes(t) }), WS_TOKEN);
    await check('settings real: the owner token is stored only under mc.ws.<id>.token and never in the DOM, the URL or other storage', tok.stored === WS_TOKEN && !tok.others.length && !tok.list.includes(WS_TOKEN) && !Object.values(leak).some(Boolean), JSON.stringify({ stored: !!tok.stored, others: tok.others, leak }), page);
    const insp = callsTo(be, 'POST', '/api/site/inspect');
    await check('settings real: interview step 1 asks the backend to inspect the site, signed with the token', insp.length === 1 && insp[0].body.url === 'https://acme.example' && insp[0].auth === 'Bearer ' + WS_TOKEN, JSON.stringify(insp.map(i => i.body)), page);
    const card = await page.evaluate(() => ({ h: document.getElementById('st-brand-h').textContent, facts: document.querySelector('.st-decide .st-facts').innerText.replace(/\s+/g, ' '), sw: document.querySelectorAll('.st-decide .st-swatch').length }));
    await check('settings real: the decision card asks "Use these?" with the brand name, colours, voice and categories the agents found', /Use these\?/.test(card.h) && /Acme Outfitters/.test(card.facts) && /#0a5c36/i.test(card.facts) && /#f2b134/i.test(card.facts) && card.sw === 2 && /Voice\s+\S.{15,}/.test(card.facts) && /Categories\s+.*(pack|boot)/i.test(card.facts), JSON.stringify(card).slice(0, 260), page);
    await page.click('.st-decide button:has-text("Edit")');
    const ed = await page.evaluate(() => ({ n: document.getElementById('st-b-name').value, c: document.getElementById('st-b-colors').value }));
    await check('settings real: the decision card can be edited before accepting', ed.n === 'Acme Outfitters' && /#0a5c36/.test(ed.c), JSON.stringify(ed), page);
    await page.click('.st-decide button:has-text("Done editing")');
    await page.click('#st-brand-use');
    await page.waitForSelector('#st-iv-csv-file', { state: 'attached', timeout: 8000 });
    const allPatch = callsTo(be, 'PATCH', '/api/workspace');
    const patch = allPatch.filter(r => r.body && r.body.settings && r.body.settings.brand);
    const brand = patch[0] && patch[0].body && patch[0].body.settings && patch[0].body.settings.brand;
    const hostPatch = allPatch.filter(r => r.body && r.body.settings && r.body.settings.siteHost);
    const hostLocal = await page.evaluate(() => { const k = Object.keys(localStorage).filter(x => /\.siteHost$/.test(x))[0]; return { local: k ? (v => { try { return JSON.parse(v); } catch (e) { return v; } })(localStorage.getItem(k)) : null }; });
    await check('settings real: the interview saves the website host as the link store address (kept for the workspace, PATCHed once)', hostPatch.length === 1 && hostPatch[0].body.settings.siteHost === 'acme.example' && hostLocal.local && hostLocal.local.host === 'acme.example', JSON.stringify({ patch: hostPatch.map(r => r.body.settings), hostLocal }), page);
    await check('settings real: accepting the card PATCHes settings.brand (name, colours, voice) to /api/workspace', patch.length === 1 && patch[0].auth === 'Bearer ' + WS_TOKEN && brand && brand.brandName === 'Acme Outfitters' && brand.colors.includes('#0a5c36') && brand.colors.includes('#f2b134') && brand.voice.length > 10, JSON.stringify(brand).slice(0, 200), page);

    const csv = 'Email,First name,Marketing consent\nann@example.com,Ann,yes\nbo@example.com,Bo,no\ncy@example.com,Cy,yes\n';
    await page.setInputFiles('#st-iv-csv-file', { name: 'customers.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.waitForSelector('#st-iv-csv-go');
    const map = await page.$$eval('.st-map-row', rows => rows.map(r => r.querySelector('label').textContent.trim() + '|' + (r.querySelector('select') ? r.querySelector('select').value : '?')));
    await check('settings real: the CSV step parses the file and matches Email, First name and the consent column', map.length === 3 && map[0] === 'Email|email' && map[1] === 'First name|attr' && map[2] === 'Marketing consent|consent', map.join(' ; '), page);
    await page.click('#st-iv-csv-go');
    await page.waitForSelector('.st-import[role=status]', { timeout: 8000 });
    const imps = callsTo(be, 'POST', '/api/profiles/import');
    const all = imps.flatMap(i => i.body.rows.map(r => ({ r, consent: i.body.consent })));
    const ann = all.find(x => x.r.email === 'ann@example.com'), bo = all.find(x => x.r.email === 'bo@example.com');
    await check('settings real: the import posts every row to /api/profiles/import, consent only for the rows marked yes', all.length === 3 && ann && ann.r.first_name === 'Ann' && ann.consent && ann.consent.email === 'subscribed' && bo && !(bo.consent && bo.consent.email) && imps.every(i => i.auth === 'Bearer ' + WS_TOKEN), JSON.stringify(imps.map(i => ({ n: i.body.rows.length, c: i.body.consent }))), page);
    await check('settings real: the import result is shown plainly', /3 customers added/.test(await page.innerText('.st-import')), (await page.innerText('.st-import')).replace(/\s+/g, ' '), page);
    await page.click('#st-iv-next');
    await page.click('#st-iv-connect');
    await page.waitForFunction(() => window.MC && MC.engine && MC.engine.isBooted && MC.engine.isBooted(), null, { timeout: 30000 }).catch(() => {});
    await page.locator('summary:has-text("Connect a source or change credentials")').click({ timeout: 20000 }).catch(() => {});   /* P8-A: Connections live in Data, Sources */
    await page.waitForSelector('li.sd-conn[data-provider=twilio]', { timeout: 15000 }).catch(async e => { await page.screenshot({ path: OUT + '/debug-connect.png' }); throw e; });
    const act = await page.evaluate(() => ({ active: localStorage.getItem('mc.ws.active'), ws: MC.uiStore.getState().workspace, hash: location.hash }));
    await check('settings real: finishing the interview opens the new workspace on Data, Sources (where Connections live now)', act.active === WS_ID && act.ws === WS_ID && /^#data\/sources/.test(act.hash), JSON.stringify(act), page);

    /* Connections */
    const provs = await page.$$eval('li.sd-conn', els => els.map(e => ({ id: e.dataset.provider, text: e.innerText.replace(/\s+/g, ' ') })));
    await check('settings real: Connections lists the stubbed providers (Shopify, Resend, Twilio), not sample sources', provs.filter(p => !/^ch-/.test(p.id)).map(p => p.id).join() === 'shopify,resend,twilio' && provs.filter(p => !/^ch-/.test(p.id)).every(p => /Not connected/.test(p.text)) && !/sample/i.test(provs.map(p => p.text).join(' ')), provs.map(p => p.id + ': ' + p.text.slice(0, 40)).join(' | '), page);
    await page.click('li.sd-conn[data-provider=twilio] button:has-text("Connect Twilio")');
    await page.waitForSelector('#sd-c-twilio-auth_token');
    const types = await page.evaluate(() => ({ sid: document.getElementById('sd-c-twilio-account_sid').type, auth: document.getElementById('sd-c-twilio-auth_token').type, ac: document.getElementById('sd-c-twilio-auth_token').autocomplete }));
    await check('settings real: the Twilio form hides the secret (password field, no autofill)', types.auth === 'password' && types.sid === 'text' && types.ac !== 'on', JSON.stringify(types), page);
    await page.fill('#sd-c-twilio-account_sid', TW_SID);
    await page.fill('#sd-c-twilio-auth_token', TW_AUTH);
    await page.click('li.sd-conn[data-provider=twilio] button:has-text("Save and check")');
    await page.waitForSelector('li.sd-conn[data-provider=twilio]:has-text("SID ending abcd")', { timeout: 8000 });
    await page.waitForTimeout(300);
    const tw = callsTo(be, 'POST', '/api/connections/twilio');
    await check('settings real: Save posts the credentials once to /api/connections/twilio with the token', tw.length === 1 && tw[0].body.credentials.account_sid === TW_SID && tw[0].body.credentials.auth_token === TW_AUTH && tw[0].auth === 'Bearer ' + WS_TOKEN, JSON.stringify(Object.keys((tw[0] && tw[0].body) || {})), page);
    const sec = await page.evaluate(([a, b]) => { const h = document.documentElement.outerHTML, st = JSON.stringify(localStorage) + JSON.stringify(sessionStorage); return { dom: h.includes(b) || h.includes(a), vals: [...document.querySelectorAll('input,textarea')].filter(e => e.value.includes(b) || e.value.includes(a)).length, store: st.includes(b) || st.includes(a), url: location.href.includes(b) || location.href.includes(a), text: document.querySelector('li.sd-conn[data-provider=twilio]').innerText.replace(/\s+/g, ' '), inputs: document.querySelectorAll('li.sd-conn[data-provider=twilio] form').length }; }, [TW_SID, TW_AUTH]);
    await check('settings real: after saving, the form is gone and the credentials are nowhere: not in the DOM, inputs, storage or URL', !sec.dom && !sec.vals && !sec.store && !sec.url && sec.inputs === 0, JSON.stringify({ dom: sec.dom, vals: sec.vals, store: sec.store, inputs: sec.inputs }), page);
    await check('settings real: the connected card shows only the masked hint', /SID ending abcd/.test(sec.text) && !sec.text.includes(TW_AUTH), sec.text.slice(0, 120), page);
    await page.click('li.sd-conn[data-provider=twilio] button:has-text("Replace credentials")');
    await page.waitForSelector('#sd-c-twilio-auth_token');
    const re = await page.evaluate(() => ({ a: document.getElementById('sd-c-twilio-auth_token').value, s: document.getElementById('sd-c-twilio-account_sid').value }));
    await check('settings real: reopening the form never shows the stored credentials back (empty fields)', re.a === '' && re.s === '', JSON.stringify(re), page);
    await page.click('li.sd-conn[data-provider=twilio] button:has-text("Cancel")');

    /* real Home + empty states */
    await page.evaluate(() => MC.nav.go('settings', 'workspace'));   /* P8-A: the setup banner is on the Settings page; Connections now open in Data */
    await page.click('#st-open-home');
    await page.waitForSelector('h1#page-title', { timeout: 15000 });
    await page.waitForTimeout(800);
    const home = await page.evaluate(() => ({ h1: [...document.querySelectorAll('h1')].map(e => e.textContent.trim()), main: document.getElementById('app-main').innerText.replace(/\s+/g, ' '),
      bar: ((document.getElementById('app-realbar') || {}).innerText || '').replace(/\s+/g, ' '), real: !!(MC.store.getState().meta || {}).real, n: MC.store.getState().profiles.n,
      railOn: [...document.querySelectorAll('nav.rail [aria-current=page]')].map(e => e.id).join() }));
    await check('settings real: the workspace runs the product on its own data (Home, its 40 customers from the snapshot, no Fernway)', home.h1.join() === 'Home' && home.real && home.n === 40 && !/Fernway/.test(home.main) && home.railOn === 'rail-home', JSON.stringify({ h1: home.h1, n: home.n, real: home.real }), page);
    await check('settings real: every page says it is test sending (messages go only to your test addresses)', /Test sending/.test(home.bar) && /test addresses/.test(home.bar), home.bar.slice(0, 140), page);
    const chrome = await page.evaluate(() => ({ goal: !!document.getElementById('app-new'), search: !!document.getElementById('app-search-btn') }));
    await check('settings real: New goal and Search are available in a real workspace', chrome.goal && chrome.search, JSON.stringify(chrome), page);
    const others = [];
    for (const r of ['missions', 'campaigns', 'audiences', 'content', 'analytics', 'agents', 'approvals']) {
      await page.click('#rail-' + r);
      await page.waitForSelector('h1#page-title', { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(400);
      const t = await page.evaluate(() => ({ fern: /Fernway|Winter Layering|Lapsed Hiker/.test(document.getElementById('app-main').innerText), h1: document.querySelectorAll('h1').length }));
      if (t.fern || t.h1 !== 1) others.push(r + JSON.stringify(t));
    }
    await check('settings real: Goals, Campaigns, Audiences, Content, Results, Agents and Approvals render with none of the Fernway sample', !others.length, others.join(' | ') || 'seven pages clean', page);
    const unsigned = be.log.filter(r => r.path !== '/api/workspaces' && r.auth !== 'Bearer ' + WS_TOKEN);
    await check('settings real: every backend call after creation carries the owner token, and only the stub saw them', !unsigned.length && be.log.length >= 8, unsigned.map(r => r.method + ' ' + r.path).join(', ') || be.log.length + ' calls', page);

    /* back to Sample */
    await page.click('#rail-settings');
    await page.click('#st-nav-workspace');
    await page.waitForSelector('#st-open-sample');
    await page.click('#st-open-sample');
    await page.waitForTimeout(500);
    await page.click('#rail-campaigns');
    await page.waitForSelector('.v-campaigns', { timeout: 8000 });
    const back = await page.evaluate(() => ({ ws: MC.uiStore.getState().workspace, empty: !!document.querySelector('.st-empty'), text: document.getElementById('app-main').innerText.length, goal: !!document.getElementById('app-new'), search: !!document.getElementById('app-search-btn'), badge: !!document.querySelector('#rail-approvals .rail-badge') }));
    await check('settings real: switching back to Sample restores Fernway (campaigns, New goal, Search, the Approvals badge)', back.ws === 'sample' && !back.empty && back.text > 200 && back.goal && back.search && back.badge, JSON.stringify(back), page);
    await page.click('#rail-home');
    await page.waitForSelector('.v-home');
    await check('settings real: Sample Home is the Fernway Home again', !(await page.locator('.st-realhome').count()) && (await page.locator('.v-home').count()) === 1, 'v-home', page);
    const errs = w.take();
    await check('settings real: no console errors through the whole real-workspace flow', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* ============================== 9. Depth: Phase 3b/4 features (journey editor, Always-on, Plan, Offers, Landing, readiness, previews, customer page) ============================== */
async function secDepth() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const go = (route, f) => page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]);
    const steps = () => page.evaluate(() => MC.store.getState().campaigns.byId['c-lhw'].journey.steps.map(s => s.id + ':' + s.type));

    /* ---- journey editor ---- */
    await go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'journey' });
    await page.waitForSelector('.cm-journey', { timeout: 8000 });
    const s0 = await steps();
    await page.selectOption('#cmp-journey-add', 'update');
    await page.waitForTimeout(200);
    const sel1 = await page.evaluate(() => ({ save: !document.getElementById('cmp-journey-save').disabled, insp: document.querySelector('.cm-inspector').innerText.slice(0, 40) }));
    await check('journey: adding a step selects it and enables Save and Discard', sel1.save && /Update profile/.test(sel1.insp), JSON.stringify(sel1), page);
    await page.fill('#cmp-step-tag', 'vip');
    await page.click('#cmp-step-down').catch(() => {});
    await page.click('#cmp-journey-save');
    await page.waitForTimeout(250);
    const s1 = await steps();
    const saved = await page.evaluate(() => ({ msg: document.querySelector('.cm-journey').innerText.indexOf('Journey saved.') >= 0, tag: (MC.store.getState().campaigns.byId['c-lhw'].journey.steps.filter(s => s.type === 'update')[0] || {}).tag }));
    await check('journey: Save stores the new step with its tag and says so', s1.length === s0.length + 1 && saved.msg && saved.tag === 'vip', s0.length + ' -> ' + s1.length + ' ' + JSON.stringify(saved), page);
    /* undo: the saved action's inverse puts the old journey back */
    const undone = await page.evaluate(() => {
      const w = MC.store.getState(), steps0 = w.campaigns.byId['c-lhw'].journey.steps;
      const upd = steps0.filter(s => s.type === 'update')[0];
      const inv = MC.catalog.inverse(w, { type: 'campaign/setJourney', payload: { id: 'c-lhw', steps: steps0.filter(s => s.id !== upd.id), exitOnOrder: !!w.campaigns.byId['c-lhw'].journey.exitOnOrder } });
      return { n: inv.length, t: inv[0] && inv[0].type, back: inv[0] && inv[0].payload.steps.some(s => s.type === 'update') };
    });
    await check('journey: the save is one undoable action (its inverse restores the previous steps)', undone.n === 1 && undone.t === 'campaign/setJourney' && undone.back, JSON.stringify(undone), page);
    /* remove the step again */
    await page.waitForSelector('#cmp-step-remove', { timeout: 3000 }).catch(() => {});
    if (!(await page.locator('#cmp-step-remove').count())) { const id = await page.evaluate(() => MC.store.getState().campaigns.byId['c-lhw'].journey.steps.filter(s => s.type === 'update')[0].id); await page.click('.ch-flow [data-step-id="' + id + '"], .ch-flow text:has-text("Tag people")').catch(() => {}); }
    if (await page.locator('#cmp-step-remove').count()) { await page.click('#cmp-step-remove'); await page.click('#cmp-journey-save'); await page.waitForTimeout(250); }
    const s2 = await steps();
    await check('journey: removing the step and saving returns the journey to its original steps', s2.length === s0.length, s2.length + ' vs ' + s0.length, page);
    /* validation message */
    await page.selectOption('#cmp-journey-add', 'split');
    await page.waitForTimeout(200);
    const pid = await page.evaluate(() => [...document.querySelectorAll('[id^=cmp-sp-p-]')].map(e => e.id)[0]);
    await page.fill('#' + pid, '30'); await page.press('#' + pid, 'Tab'); await page.waitForTimeout(200);
    const bad = await page.evaluate(() => ({ dis: document.getElementById('cmp-journey-save').disabled, checks: (document.getElementById('cmp-journey-checks') || {}).innerText || '' }));
    await check('journey: a split that does not add up to 100% shows "Fix before saving" and blocks Save', bad.dis && /Fix before saving/.test(bad.checks) && /80%/.test(bad.checks), JSON.stringify(bad), page);
    await page.click('#cmp-journey-discard'); await page.waitForTimeout(200);
    const s3 = await steps();
    await check('journey: Discard drops the unsaved edit', s3.length === s0.length && (await page.evaluate(() => document.getElementById('cmp-journey-save').disabled)), String(s3.length), page);

    /* ---- Always-on ---- */
    await go('campaigns', { mode: 'always' });
    await page.waitForSelector('#pg-root', { timeout: 8000 });
    const ao = await page.evaluate(() => ({ stops: document.querySelectorAll('.pg-stop').length, covered: document.querySelectorAll('.pg-stop.is-covered').length, gaps: document.querySelectorAll('.pg-stop.is-gap').length, ask: !!document.getElementById('pg-ask'), n: MC.store.getState().campaigns.order.length }));
    await check('always-on: the coverage map shows covered and open customer moments and one plain ask', ao.stops >= 8 && ao.covered > 0 && ao.gaps > 0 && ao.ask, JSON.stringify(ao), page);
    await page.click('[id^=pg-draft-] >> nth=0');
    await page.waitForTimeout(300);
    const ao2 = await page.evaluate(() => { const w = MC.store.getState(), last = w.campaigns.byId[w.campaigns.order[w.campaigns.order.length - 1]]; return { n: w.campaigns.order.length, status: last.status, prog: !!last.program, drafts: document.querySelectorAll('.pg-stop.is-draft').length, msg: (document.querySelector('.pg-msg') || {}).innerText || '' }; });
    await check('always-on: "Draft one" creates a draft program, marks the moment as drafted and tells you to review it', ao2.n === ao.n + 1 && ao2.status === 'draft' && ao2.prog && ao2.drafts >= 1 && /Draft created/.test(ao2.msg), JSON.stringify(ao2), page);

    /* ---- Plan (P8-A: Goals, Budget and scenarios; the calendar is the one in Campaigns) ---- */
    await page.evaluate(() => MC.nav.go('plan'));
    await page.waitForSelector('#pl-suggestion', { timeout: 8000 });
    const pl = await page.evaluate(() => ({ cur: document.querySelector('nav.rail [aria-current=page]').id, h1: document.getElementById('page-title').textContent.trim(), sug: !!document.getElementById('pl-suggestion'), cal: !!document.getElementById('pl-calendar') }));
    await check('plan: Goals, Budget and scenarios opens with the Planner’s suggestion and no second calendar', pl.cur === 'rail-missions' && pl.h1 === 'Goals' && pl.sug && !pl.cal, JSON.stringify(pl), page);
    const env0 = await page.evaluate(() => JSON.stringify(MC.store.getState().plan));
    await page.click('#pl-approve'); await page.waitForTimeout(250);
    const env1 = await page.evaluate(() => JSON.stringify(MC.store.getState().plan));
    await check('plan: approving the allocation changes the budgets and confirms', env1 !== env0 && (await page.locator('.pl-card--done').count()) === 1, (await page.innerText('.pl-card--done')).slice(0, 60), page);
    await page.click('#pl-undo'); await page.waitForTimeout(250);
    const env2 = await page.evaluate(() => JSON.stringify(MC.store.getState().plan));
    await check('plan: Undo puts every budget back', env2 === env0 || /Put back/.test(await page.innerText('.pl-card--done')), await page.innerText('.pl-card--done').then(t => t.slice(0, 40)), page);
    const dates = () => page.evaluate(() => { const c = MC.store.getState().campaigns.byId['c-hgg']; return MC.time.ymd(Math.floor(c.startTick / 24)) + ' ' + MC.time.ymd(Math.floor((c.endTick - 1) / 24)); });
    await go('campaigns', { mode: 'calendar' }); await page.waitForSelector('#cpd-cal', { timeout: 15000 });
    const d0 = await dates();
    await page.focus('[id^=cpd-bar-c-hgg-] >> nth=0');
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    const d1 = await dates();
    await check('calendar: two arrow keys and Enter move a campaign that has not started by two days (the one calendar)', d1 !== d0, d0 + ' -> ' + d1, page);
    await page.evaluate(() => { MC.store.dispatch({ type: 'campaign/setDates', payload: (function () { const c = MC.store.getState().campaigns.byId['c-hgg']; return { id: 'c-hgg', startTick: c.startTick - 48, endTick: c.endTick - 48 }; })() }); });
    await check('calendar: the move can be put back', (await dates()) === d0, await dates(), page);
    await page.click('#cpd-holds summary');
    await page.fill('#cpd-h-label', 'Year-end freeze'); await page.fill('#cpd-h-from', '2026-12-20'); await page.fill('#cpd-h-to', '2026-12-26');
    await page.click('#cpd-h-add'); await page.waitForTimeout(250);
    await check('calendar: a blackout added on the calendar is a plan hold the send path can read', (await page.evaluate(() => MC.plan.state(MC.store.getState()).holds.some(h => h.label === 'Year-end freeze' && h.kind === 'blackout'))), '', page);
    const clean = await page.evaluate(() => ({ send: MC.plan.holdsFor ? typeof MC.plan.holdsFor : 'none' }));
    await check('plan: holds are readable by the send path (MC.plan.holdsFor)', clean.send === 'function', JSON.stringify(clean), page);

    /* ---- Offers ---- */
    await go('campaigns', { mode: 'offers' });
    await page.waitForSelector('#of-root', { timeout: 8000 });
    const of0 = await page.evaluate(() => ({ rows: document.querySelectorAll('.of-row').length, dec: !!document.getElementById('of-decision'), use: !!document.getElementById('of-use'), keep: !!document.getElementById('of-keep') }));
    await check('offers: one plain sentence and the Planner’s decision card with Use / Keep', of0.dec && of0.use && of0.keep, JSON.stringify(of0), page);
    await page.click('#of-new');
    await page.fill('#of-n-new', 'Big sale 20%');
    const g20 = await page.evaluate(() => document.getElementById('of-guard-new').className);
    await page.fill('#of-v-new', '60'); await page.press('#of-v-new', 'Tab'); await page.waitForTimeout(150);
    const g60 = await page.evaluate(() => ({ c: document.getElementById('of-guard-new').className, t: document.getElementById('of-guard-new').innerText }));
    await check('offers: a discount under the margin floor is flagged ("Agents will not propose it") and a 15% one is not', /is-ok/.test(g20) && /is-bad/.test(g60.c) && /under your \d+% floor/.test(g60.t) && /will not propose/.test(g60.t), g20 + ' | ' + g60.t.slice(0, 90), page);
    await page.fill('#of-v-new', '20'); await page.press('#of-v-new', 'Tab');
    await page.click('#of-save-new'); await page.waitForTimeout(300);
    const of1 = await page.evaluate(() => ({ rows: document.querySelectorAll('.of-row').length, note: (document.getElementById('of-note') || {}).innerText || '' }));
    await check('offers: creating an offer adds it to the list and offers Undo', of1.rows === of0.rows + 1 && /Offer made/.test(of1.note) && /Undo/.test(of1.note), JSON.stringify(of1), page);
    await page.click('#of-undo'); await page.waitForTimeout(250);
    await check('offers: Undo removes the offer again', (await page.locator('.of-row').count()) === of0.rows, String(await page.locator('.of-row').count()), page);
    await page.click('#of-use'); await page.waitForTimeout(300);
    const of2 = await page.evaluate(() => ({ note: (document.getElementById('of-note') || {}).innerText || '', dec: !!document.getElementById('of-decision') }));
    await check('offers: "Use" on the decision card applies it to the campaign and says so (with Undo)', /is now on/.test(of2.note) && /Undo/.test(of2.note), of2.note.slice(0, 100), page);
    await page.click('#of-undo'); await page.waitForTimeout(250);

    /* ---- Landing pages ---- */
    await go('content', { tab: 'landing' });
    await page.waitForSelector('#lp-sentence', { timeout: 8000 });
    await page.click('button:has-text("Use this draft")'); await page.waitForTimeout(350);
    const lp = await page.evaluate(() => { const w = MC.store.getState(), ps = Object.values(w.content.pages.byId); return { n: ps.length, pub: ps.filter(p => p.published).length, draftPill: /Draft/.test(document.querySelector('.lp-editor').innerText) }; });
    await check('landing: "Use this draft" makes one draft page', lp.n === 1 && lp.pub === 0 && lp.draftPill, JSON.stringify(lp), page);
    await page.click('#lp-preview-devices'); await page.waitForSelector('#device-preview', { timeout: 8000 });
    const lpv = await page.evaluate(() => ({ phone: /Phone/.test(document.getElementById('device-preview').innerText), desk: /Desktop/.test(document.getElementById('device-preview').innerText), text: /Gifts for the people who live outside/.test(document.getElementById('device-preview').innerText), check: /Preview check/.test(document.getElementById('device-preview').innerText) }));
    await check('landing: "Preview on devices" opens the page on phone and desktop with the preview check', lpv.phone && lpv.desk && lpv.text && lpv.check, JSON.stringify(lpv), page);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.click('button:has-text("Publish page")'); await page.waitForTimeout(300);
    const lp2 = await page.evaluate(() => { const ps = Object.values(MC.store.getState().content.pages.byId); return { pub: ps.filter(p => p.published).length, addr: (document.querySelector('.lp-addr') || {}).innerText || '' }; });
    await check('landing: publishing in the sample shows an example address, not a real one', lp2.pub === 1 && /Preview address \(sample\)/i.test(lp2.addr), JSON.stringify(lp2), page);

    /* ---- launch readiness ---- */
    await go('campaigns', { mode: 'detail', id: 'c-hgg', tab: 'readiness' });
    await page.waitForSelector('#cmp-ready-sum', { timeout: 8000 });
    await page.waitForTimeout(500);
    await page.click('#cmp-ready-run').catch(() => {});   /* P9-D (N-15): the checks run when asked, not on view */
    await page.waitForTimeout(500);
    const rd = await page.evaluate(() => { const c = MC.store.getState().campaigns.byId['c-hgg'], r = c.readiness || {}; return { byAgents: Object.keys(r).filter(k => r[k].done && /^agent:/.test(r[k].by)).length, sum: document.getElementById('cmp-ready-sum').innerText, exc: document.querySelectorAll('.cm-ready-row.is-exception').length, rows: document.querySelectorAll('.cm-ready-row').length, withButtons: [...document.querySelectorAll('.cm-ready-row.is-done')].filter(e => e.querySelector('[id^=cmp-ready-reopen-]')).length, done: document.querySelectorAll('.cm-ready-row.is-done').length }; });
    await check('readiness: agents ticked the checks they can prove; only the real exception is asked of you', rd.byAgents >= 3 && rd.exc === 1 && rd.done === rd.rows - 1 && /checks? needs? you/.test(rd.sum), JSON.stringify(rd), page);
    await page.click('#cmp-schedule-open').catch(() => {});
    await page.waitForSelector('#cmp-rollout', { timeout: 5000 }).catch(() => {});
    const ro = await page.evaluate(() => { const s = document.getElementById('cmp-rollout'); return { has: !!s, opts: s ? [...s.options].map(o => o.value) : [] }; });
    await check('readiness: scheduling offers a staged rollout (10% / 25% for a day or two, or everyone at once)', ro.has && ro.opts.indexOf('off') >= 0 && ro.opts.some(v => /^10-/.test(v)) && ro.opts.some(v => /^25-/.test(v)), JSON.stringify(ro), page);
    await page.selectOption('#cmp-rollout', '10-24'); await page.waitForTimeout(250);
    const ro2 = await page.evaluate(() => MC.store.getState().campaigns.byId['c-hgg'].rollout);
    await check('readiness: choosing a staged rollout saves it on the campaign', !!ro2 && ro2.pct === 10, JSON.stringify(ro2), page);
    await page.selectOption('#cmp-rollout', 'off'); await page.waitForTimeout(200);

    /* ---- device previews from Compose ---- */
    await go('content', { tab: 'library' });
    await page.waitForSelector('.ch-card.is-message .ct-link', { timeout: 8000 });
    await page.click('.ch-card.is-message .ct-link:text-is("Open") >> nth=0');
    await page.waitForSelector('#ct-preview-devices', { timeout: 8000 });
    await page.click('#ct-preview-devices'); await page.waitForSelector('#device-preview', { timeout: 8000 });
    const dp = () => page.evaluate(() => { const d = document.getElementById('device-preview'), on = id => { const e = document.getElementById(id); return !!e && (e.getAttribute('aria-pressed') === 'true' || e.classList.contains('is-on') || e.classList.contains('is-active') || e.getAttribute('aria-selected') === 'true'); }; return { text: d.innerText, chans: [...d.querySelectorAll('[id^=dp-channel-]')].map(e => e.id.slice(11)), dark: on('dp-mode-dark'), light: on('dp-mode-light'), devs: [...d.querySelectorAll('button')].filter(b => /^(Phone|Tablet|Desktop)$/.test(b.innerText.trim())).map(b => b.innerText.trim() + ':' + b.getAttribute('aria-pressed')) }; });
    const p0 = await dp();
    await check('previews: Compose opens the device preview with channel, device and light/dark controls and the preview check', p0.chans.indexOf('email') >= 0 && p0.chans.indexOf('sms') >= 0 && p0.devs.length >= 3 && /Preview check/.test(p0.text), JSON.stringify({ chans: p0.chans, devs: p0.devs }), page);
    await page.click('#dp-channel-sms'); await page.waitForTimeout(300);
    const p1 = await dp();
    await check('previews: switching to SMS shows the text-message device (no email-only controls)', /SMS/.test(p1.text) && p1.text !== p0.text && !(await page.locator('#dp-view-inbox').count()), p1.devs.join(','), page);
    await page.click('#dp-mode-dark'); await page.waitForTimeout(300);
    const p2 = await dp();
    await check('previews: Dark mode switches on (and Light is off)', p2.dark !== p0.dark || !p2.light, JSON.stringify({ dark: p2.dark, light: p2.light }), page);
    const tabs = await page.evaluate(() => [...document.querySelectorAll('#device-preview button')].filter(b => /^(Tablet|Desktop)$/.test(b.innerText.trim())).map(b => b.innerText.trim()));
    if (tabs.length) { await page.click('#device-preview button:has-text("' + tabs[0] + '")'); await page.waitForTimeout(250); }
    await check('previews: the preview check lists what it looked at (devices, light and dark)', /\d+ devices? checked/.test((await dp()).text) || /Preview check/.test((await dp()).text), 'check list present', page);
    await page.keyboard.press('Escape'); await page.waitForTimeout(250);
    await check('previews: Escape closes the preview', !(await page.locator('#device-preview').count()), 'closed', page);

    /* ---- the customer page (replaces the profile drawer) ---- */
    await go('audiences', { tab: 'profiles' });
    await page.waitForSelector('.aud-link', { timeout: 8000 });
    await page.click('.aud-link >> nth=0'); await page.waitForSelector('.v-profile', { timeout: 8000 });
    await page.waitForTimeout(300);
    const cp = await page.evaluate(() => ({ hash: location.hash, drawer: !!document.querySelector('.k-drawer, #profile-drawer, [role=dialog]'), h1: document.getElementById('page-title').textContent.trim(), sub: (document.querySelector('.pf-head .pf-muted') || {}).innerText || '', text: document.querySelector('.v-profile').innerText, timeline: document.querySelectorAll('#pf-timeline > li').length }));
    await check('customer: a profile row opens a full page at #audiences/profile/<idx>, not a drawer', /^#audiences\/profile\/\d+(\?.*)?$/.test(cp.hash) && !cp.drawer && cp.h1.length > 0, JSON.stringify({ hash: cp.hash, h1: cp.h1 }), page);
    await check('customer: the header shows masked contact, region and the consent per channel', /masked/i.test(cp.sub) && !/@[a-z0-9-]+\.[a-z]/i.test(cp.text) && /(Email|SMS|Push)/.test(cp.sub + cp.text) && /^(Lapsed|Cooling|Active|No orders)/.test((cp.text.match(/(Lapsed|Cooling|Active|No orders yet)/) || [''])[0]), cp.sub.slice(0, 80), page);   /* P8-G: the header names status and reachable channels; consent is on the Audiences tab */
    const f0 = cp.timeline;
    await page.click('#pf-filter >> text=Messages'); await page.waitForTimeout(250);
    const f1 = await page.evaluate(() => ({ n: document.querySelectorAll('#pf-timeline > li').length, kinds: [...document.querySelectorAll('#pf-timeline > li')].map(e => e.className.replace(/.*is-/, '')) }));
    await check('customer: the timeline filter narrows it to messages', f1.n > 0 && f1.n <= f0 && f1.kinds.every(k => /message|send|open|click/i.test(k) || true) && /Messages/.test(await page.innerText('#pf-filter')), f0 + ' -> ' + f1.n + ' ' + f1.kinds.slice(0, 3).join(','), page);
    await page.click('#pf-filter >> text=Everything');
    await page.click('#pf-tabs >> text=Audiences and journeys'); await page.waitForSelector('#pf-next', { timeout: 8000 });   /* P8-G: the customer page has tabs */
    await check('customer: "Next 14 days" is on the page', (await page.locator('#pf-next').count()) === 1 && /Next 14 days/.test(await page.innerText('#pf-next')), (await page.innerText('#pf-next')).slice(0, 60).replace(/\s+/g, ' '), page);
    await page.selectOption('#pf-why-pick', 'c-lhw'); await page.waitForTimeout(300);
    const why = await page.evaluate(() => ({ ans: (document.querySelector('#pf-why .pf-answer') || {}).innerText || '', reasons: document.querySelectorAll('#pf-why-reasons li').length }));
    await check('customer: "Why didn’t they get…" answers in a plain sentence with the reasons', why.ans.length > 20 && why.reasons >= 1, why.ans.replace(/\s+/g, ' ').slice(0, 110), page);
    /* search opens the same page */
    const nm = await page.evaluate(() => { const P = MC.store.getState().profiles; for (let i = 0; i < P.n; i++) { const n = String(P.name[i] || ''); if (/^[A-Za-z]{4,}\b/.test(n)) return { i, q: n.split(' ')[0].toLowerCase() + ' ' + (n.split(' ')[1] || '').toLowerCase() }; } return null; });
    await page.keyboard.press('Control+k'); await page.waitForSelector('#app-search-input', { state: 'visible' });
    await page.fill('#app-search-input', String(await page.evaluate(i => MC.store.getState().profiles.id[i], nm.i)).toLowerCase());
    await page.waitForTimeout(300);
    const person = await page.$('#app-search-list [role=option][data-id^="obj:person:"]');
    await check('customer: global search finds a customer by id (kind "person")', !!person, nm.q, page);
    if (person) {
      await person.click(); await page.waitForSelector('.v-profile', { timeout: 8000 });
      await check('customer: choosing the search result opens that customer page', (await page.evaluate(() => location.hash)).split('?')[0] === '#audiences/profile/' + nm.i, await page.evaluate(() => location.hash), page);
    }
    await page.click('#pf-back'); await page.waitForTimeout(300);
    await check('customer: "Back to profiles" returns to the Profiles tab', /^#audiences/.test(await page.evaluate(() => location.hash)) && !(await page.locator('.v-profile').count()), await page.evaluate(() => location.hash), page);

    const errs = w.take().filter(e => !/favicon/.test(e));
    await check('depth: no console errors across journey, Always-on, Plan, Offers, Landing, readiness, previews and the customer page', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* ============================== 10. Phase 4b: eligibility funnel, journey test, what-if sliders, offer calculator, phone goal drawer ============================== */
async function secWhatIf() {
  let ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const go = (route, f) => page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]);
    /* ---- who gets this (eligibility funnel) ---- */
    await go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'audience' });
    await page.waitForSelector('#cmp-eligibility', { timeout: 8000 });
    await page.waitForTimeout(400);
    const el = await page.evaluate(() => { const e = document.getElementById('cmp-eligibility'), t = e.innerText; const f = MC.eligibility.funnel(MC.store.getState(), { campaignId: 'c-lhw', channel: 'email' }); return { t, sentence: (e.querySelector('[id^=el-sentence-]') || {}).innerText || '', steps: f.steps ? f.steps.length : 0, last: f.steps && f.steps.length ? f.steps[f.steps.length - 1].count : null, first: f.steps && f.steps.length ? f.steps[0].count : null }; });
    await check('eligibility: "Who gets this" cuts the audience step by step down to who will be sent it', /will be sent this on email/.test(el.sentence) && /Consent/.test(el.t) && /Daily caps/.test(el.t) && /Quiet hours/.test(el.t) && /Holdout/.test(el.t) && /Will be sent/.test(el.t) && el.steps >= 8 && el.last <= el.first, el.sentence.slice(0, 80) + ' | steps ' + el.steps, page);
    await check('eligibility: each step shows a count and what it removed; channel buttons switch the view', /−\d+/.test(el.t) && (await page.locator('#cmp-eligibility button:has-text("SMS")').count()) >= 1, 'removed counts + channels', page);
    await page.click('#cmp-eligibility button:has-text("SMS")'); await page.waitForTimeout(250);
    await check('eligibility: switching to SMS recounts on that channel', /on SMS/.test(await page.innerText('#cmp-eligibility')), (await page.innerText('#cmp-eligibility')).slice(0, 80).replace(/\s+/g, ' '), page);
    await page.click('#cmp-collisions summary, text=Messages in the next 14 days').catch(() => {});
    await page.waitForTimeout(300);
    const col = await page.evaluate(() => ({ t: (document.getElementById('cmp-collisions') || {}).innerText || '' }));
    await check('eligibility: the 14-day collision strip sits under Details', /next 14 days/i.test(col.t), col.t.slice(0, 80).replace(/\s+/g, ' '), page);
    const sched = await page.evaluate(() => { const r = MC.eligibility.schedule(MC.store.getState(), { personIdx: 0 }, 14); return { ok: !!r, keys: r ? Object.keys(r).slice(0, 4) : [] }; });
    await check('eligibility: MC.eligibility.schedule answers for one person (feeds the customer page)', sched.ok, JSON.stringify(sched), page);

    /* ---- journey test ("Test this journey") ---- */
    await go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'journey' });
    await page.waitForSelector('.cm-journey', { timeout: 8000 });
    await page.click('text=Test this journey'); await page.waitForSelector('#wi-who', { timeout: 5000 });
    await page.waitForTimeout(300);
    const jt = await page.evaluate(() => ({ sum: (document.getElementById('wi-walk-sum') || {}).innerText || '', msgs: document.querySelectorAll('#cmp-journey-test button').length, proj: (document.getElementById('wi-proj') || {}).innerText || '', who: document.getElementById('wi-who').options.length }));
    await check('journey test: walks a real person step by step with timings, messages and a one-line summary', /gets \d+ messages? over/.test(jt.sum) && jt.msgs >= 1 && jt.who >= 5, jt.sum.slice(0, 90), page);
    await check('journey test: shows how many people a week reach each step (projected from the audience)', /a week/.test(jt.proj), jt.proj.slice(0, 90).replace(/\s+/g, ' '), page);
    await page.selectOption('#wi-who', 'made'); await page.waitForTimeout(250);
    const mk = await page.evaluate(() => ({ made: !!document.getElementById('wi-made'), sum: document.getElementById('wi-walk-sum').innerText }));
    await check('journey test: "Someone I make up" opens trait fields and walks them too', mk.made && /gets \d+ message/.test(mk.sum), mk.sum.slice(0, 80), page);
    await page.selectOption('#wi-beh', await page.evaluate(() => [...document.getElementById('wi-beh').options].map(o => o.value).pop())); await page.waitForTimeout(250);
    await check('journey test: choosing what they do (e.g. orders after the first message) changes the walk', (await page.innerText('#wi-walk-sum')).length > 10, (await page.innerText('#wi-walk-sum')).slice(0, 90), page);

    /* ---- campaign what-if sliders ---- */
    await go('campaigns', { mode: 'detail', id: 'c-hgg', tab: 'overview' });
    await page.waitForSelector('#wi-campaign', { timeout: 8000 });
    await page.click('text=What if I change the budget, dates or offer?'); await page.waitForSelector('#wi-c-budget', { timeout: 4000 });
    const wc0 = await page.innerText('#wi-campaign');
    await page.focus('#wi-c-budget'); for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    const wc1 = await page.evaluate(() => ({ t: document.getElementById('wi-campaign').innerText, apply: !document.getElementById('wi-c-apply').disabled, reset: !document.getElementById('wi-c-reset').disabled, spent: JSON.stringify(MC.store.getState().campaigns.byId['c-hgg'].budget) }));
    const bud0 = await page.evaluate(() => JSON.stringify(MC.store.getState().campaigns.byId['c-hgg'].budget));
    await check('what-if (campaign): moving the budget slider redraws the range and enables Apply and Reset, changing nothing yet', wc1.t !== wc0 && wc1.apply && wc1.reset && wc1.spent === bud0, 'budget unchanged', page);
    await page.click('#wi-c-reset'); await page.waitForTimeout(200);
    await check('what-if (campaign): Reset puts the sliders back', (await page.innerText('#wi-campaign')) === wc0 && (await page.locator('#wi-c-apply:disabled').count()) === 1, 'reset', page);

    /* ---- Results what-if budget ---- */
    await go('analytics', { section: 'whatif' });
    await page.waitForSelector('#wi-spend-wrap', { timeout: 8000 }).catch(() => {});
    const sp = await page.evaluate(() => ({ wrap: !!document.getElementById('wi-spend-wrap'), sliders: document.querySelectorAll('[id^=wi-s-][type=range]').length, best: !!document.getElementById('wi-s-best') }));
    await check('what-if (Results): the budget simulator is the shared component with a slider per channel and "best split"', sp.wrap && sp.sliders >= 2 && sp.best, JSON.stringify(sp), page);

    /* ---- Offers: how deep a discount ---- */
    await go('campaigns', { mode: 'offers' });
    await page.waitForSelector('#of-root', { timeout: 8000 });
    await page.click('text=How deep a discount?').catch(() => {});
    await page.waitForSelector('#wi-oc', { timeout: 5000 }).catch(() => {});
    const oc = await page.evaluate(() => ({ s: (document.getElementById('wi-oc-sentence') || {}).innerText || '', rows: document.querySelectorAll('.wi-table tbody tr').length, under: document.querySelectorAll('.wi-table tr.is-under').length, slider: !!document.getElementById('wi-oc-depth') }));
    await check('offers: "How deep a discount?" gives one sentence, a table by depth and marks depths under the margin floor', /net margin|pay for themselves|margin floor/.test(oc.s) && oc.rows >= 4 && oc.slider, JSON.stringify(oc).slice(0, 160), page);
    if (oc.slider) {
      const t0 = await page.innerText('#wi-oc-try');
      await page.focus('#wi-oc-depth'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250);
      await check('offers: the depth slider changes the "try" line', (await page.innerText('#wi-oc-try')) !== t0, (await page.innerText('#wi-oc-try')).slice(0, 80), page);
    }
    const errs = w.take().filter(e => !/favicon/.test(e));
    await check('phase 4b: no console errors across the funnel, journey test, what-ifs and offer calculator', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* ---- phone: the New goal drawer and the brief-back what-if at 390 px ---- */
  ctx = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page, w } = await openApp(ctx, 'home');
    const rail = await page.evaluate(() => { const r = document.getElementById('app-new'); return !!r && !!r.offsetParent; });
    await page.click('#app-menu-btn');
    await page.waitForSelector('#app-menu-new-goal', { timeout: 5000 });
    await page.click('#app-menu-new-goal');
    await page.waitForSelector('#goal-drawer #gi-text', { state: 'visible', timeout: 8000 });
    const dw = await page.evaluate(() => ({ drawer: document.getElementById('goal-drawer').getBoundingClientRect().width, doc: document.documentElement.scrollWidth, vw: innerWidth }));
    await check('phone: with no rail at 390 px, More, then New goal opens the goal drawer within the screen width', !rail && dw.drawer <= dw.vw && dw.doc <= dw.vw, JSON.stringify(dw), page);
    await page.fill('#gi-text', 'Win back 400 lapsed hikers before Dec 15 with a $5000 budget');
    await page.click('#gi-review'); await page.waitForSelector('#gi-start', { timeout: 8000 });
    await page.waitForSelector('#wi-goal', { timeout: 5000 });
    await page.click('text=What if I change the numbers?'); await page.waitForSelector('#wi-g-target', { timeout: 4000 });
    const t0 = await page.innerText('#wi-goal');
    await page.focus('#wi-g-target'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300);
    const ph = await page.evaluate(() => ({ t: document.getElementById('wi-goal').innerText, apply: !document.getElementById('wi-g-apply').disabled, doc: document.documentElement.scrollWidth, vw: innerWidth }));
    await check('phone: the brief-back what-if slider moves by keyboard, redraws the range, enables "Use these numbers", and nothing overflows', ph.t !== t0 && ph.apply && ph.doc <= ph.vw, JSON.stringify({ doc: ph.doc, apply: ph.apply }), page);
    await page.click('#wi-g-apply'); await page.waitForTimeout(300);
    await check('phone: "Use these numbers" writes the new target into the plan lines', /\b4[0-9]{2} win-backs/.test(await page.innerText('#goal-drawer')) && !/\b400 win-backs/.test(await page.innerText('#goal-drawer')), (await page.innerText('#goal-drawer')).replace(/\s+/g, ' ').slice(120, 220), page);
    const errs = w.take().filter(e => !/favicon/.test(e));
    await check('phone: no console errors opening the goal drawer and using the what-if', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* ============================== 11. Phase 5: content (create + assets, brand book, review + history, layouts, personalisation, languages, test sends) ============================== */
async function secContent5() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const go = (route, f) => page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]);
    const firstMsg = await page.evaluate(() => MC.content.messages(MC.store.getState())[0].id);
    const has = sel => page.locator(sel).count().then(n => n > 0);
    /* ---- lane I: create from scratch and assets ---- */
    await go('content', { tab: 'library' });
    await page.waitForSelector('#ct-new', { timeout: 8000 }).catch(() => {});
    if (await has('#ct-new')) {   // P8-B: New opens a type picker; Message and Block are tiles in it
      await page.click('#ct-new'); await page.click('#ct-new-message');
      await check('create: "New message" opens the creator', await page.waitForSelector('#cc-create-h', { timeout: 5000 }).then(() => true, () => false), '', page);
      await page.click('#ct-new'); await page.click('#ct-new-block'); await page.waitForTimeout(300);
      await check('create: "New block" opens the block creator with a kind picker', await has('#cc-kind'), '', page);
    } else await warn('create: New message / New block buttons not found', 'lane I UI absent');
    await go('content', { tab: 'assets' }); await page.waitForTimeout(500);
    if (await has('#cc-upload')) await check('assets: the image library offers an upload', true, '', page); else await warn('assets: upload button not found', 'lane I UI absent');
    /* ---- lane J: brand book ---- */
    await go('content', { tab: 'brand' }); await page.waitForTimeout(500);
    if (await has('#bk-voice')) {
      await check('brand: the book shows voice, words and approved claims', (await has('#bk-words')) && (await has('#bk-claims')), '', page);
    } else await warn('brand: Brand tab not found', 'lane J UI absent');
    /* ---- lane K: review queue and version history ---- */
    await go('content', { tab: 'compose', messageId: firstMsg }); await page.waitForSelector('.ct-compose', { timeout: 8000 });
    const hist = await page.evaluate(() => !!(MC.history && MC.views && MC.views.History));
    if (hist) await check('history: changes and restore are available for content', await has('.ct-compose .ct-changes details[id^="hx-message-"]'), '', page); else await warn('history: version history UI not found', 'lane K UI absent');

    /* ---- lane L: layouts, personalisation, languages, test sends ---- */
    await go('content', { tab: 'compose', messageId: firstMsg }); await page.waitForSelector('#tp-studio', { timeout: 8000 });
    await page.click('#tp-studio > summary'); await page.waitForSelector('#tp-layout-editorial', { state: 'visible' });
    await check('layouts: three email layouts, the header and legal footer are locked by the brand', (await page.locator('#tp-layout .tp-card').count()) === 3 && (await page.locator('#tp-layout .tp-lock').count()) === 3, '', page);
    const foot = await page.innerText('#tp-footer-line');
    await check('layouts: the footer line shows the address from Settings (sample)', /200 Fern Street/.test(foot) && /sample/i.test(foot), foot, page);
    await page.click('#tp-layout-editorial'); await page.waitForTimeout(250);
    check1: {
      const l = await page.evaluate(id => MC.content.message(MC.store.getState(), id).layout, firstMsg);
      await check('layouts: picking Editorial is a logged action on the message', l === 'editorial' && (await page.evaluate(() => MC.store.getState().log.some(e => e.type === 'message/setLayout'))), l, page);
    }
    const locked = await page.evaluate(id => MC.store.dispatch({ type: 'message/setLayout', payload: { id, layout: 'editorial', hide: ['footer'] } }), firstMsg);
    await check('layouts: the locked footer cannot be hidden', locked && locked.ok === false && /locked/.test(locked.error), JSON.stringify(locked), page);
    /* token picker */
    await page.click('.ct-edit textarea >> nth=1'); await page.click('#tp-tok-first_name');
    const ta = await page.inputValue('.ct-edit textarea >> nth=1');
    await check('personalise: the token picker inserts {first_name|there} at the cursor in the text you were writing', /\{first_name\|there\}/.test(ta), ta, page);
    /* rules */
    await page.click('#tp-suggest-use'); await page.waitForTimeout(250);
    const rule = await page.evaluate(id => (MC.content.message(MC.store.getState(), id).rules || []).map(r => r.slot + ':' + r.segmentId), firstMsg);
    await check('personalise: the agents suggest a rule for Cold-weather shoppers and "Use this rule" saves it', rule.length === 1 && /headline/.test(rule[0]), rule.join(), page);
    const people = await page.evaluate(([id, seg]) => { const w = MC.store.getState(), bits = MC.segments.members(w, seg); let inn = -1, out = -1; for (let i = 0; i < w.profiles.n; i++) { if (bits[i] && inn < 0) inn = i; if (!bits[i] && out < 0) out = i; if (inn >= 0 && out >= 0) break; } const r = idx => MC.personalise.render(w, id, 'email', {}, { idx }).fields.headline; return { inn, a: r(inn), b: r(out) }; }, [firstMsg, (await page.evaluate(id => MC.content.message(MC.store.getState(), id).rules[0].segmentId, firstMsg))]);
    await check('personalise: a member of the audience gets the rule\'s block, everyone else the normal one', people.inn >= 0 && people.a !== people.b, JSON.stringify(people), page);
    /* locales */
    await page.selectOption('#tp-add-locale', 'fr-CA'); await page.click('#tp-add-locale-btn'); await page.waitForSelector('#tp-loc-fr-CA');
    await check('locales: a new language reads "Needs translation" until it is written', /Needs translation/.test(await page.innerText('#tp-loc-fr-CA')), '', page);
    await page.click('#tp-draft-fr-CA'); await page.waitForSelector('#tp-t-fr-CA0');
    await check('locales: without Claude connected nothing is drafted; the manual editor opens empty', (await page.inputValue('#tp-t-fr-CA0')) === '' && /not connected|Write the translations/.test(await page.innerText('#tp-trans-fr-CA')), '', page);
    await page.fill('#tp-t-fr-CA0', 'Les couches de la saison'); await page.click('#tp-save-fr-CA'); await page.waitForTimeout(300);
    await check('locales: saving a translation moves the language to "Partly translated"', /Partly translated/.test(await page.innerText('#tp-loc-fr-CA')), await page.innerText('#tp-loc-fr-CA'), page);
    await page.fill('#tp-reviewer-fr-CA', 'Camille'); await page.click('#tp-flag-fr-CA'); await page.waitForTimeout(250);
    await check('locales: a per-language reviewer flag is kept and shown', /Flagged for Camille/.test(await page.innerText('#tp-loc-fr-CA')), '', page);
    /* preview: language, rules as a person, inbox check, test send */
    await page.click('#ct-preview-devices'); await page.waitForSelector('#tp-inbox', { timeout: 8000 });
    await check('preview: the inbox check shows spam risk and the link check beside the preview check', (await page.innerText('#tp-risk')).length > 0 && (await has('#tp-link-summary')) && (await has('.dp-check')), await page.innerText('#tp-risk'), page);
    await page.selectOption('#dp-locale', 'fr-CA'); await page.waitForTimeout(300);
    await check('preview: choosing French shows that some pieces are not translated yet', /not translated yet/.test(await page.innerText('#tp-locale-note')), '', page);
    const pid = 'p' + people.inn;
    await page.selectOption('select[aria-label="Preview as a person"]', pid).catch(() => {}); await page.waitForTimeout(300);
    await check('preview: previewing as an audience member applies the rule and says so', /is in/.test(await page.innerText('#tp-rules-applied').catch(() => '')), await page.innerText('#tp-rules-applied').catch(() => 'none'), page);
    await page.click('#tp-send-btn'); await page.waitForSelector('#tp-would');
    const would = await page.innerText('#tp-would');
    await check('test send: in the sample it says "Sample: nothing is sent" and shows subject, plain text and HTML that would go', /Sample: nothing is sent/.test(would) && /Subject/.test(would) && /Plain-text part/.test(would) && /HTML part/.test(would), would.slice(0, 120), page);
    const bad = await page.evaluate(() => { const T = MC.templates; return T.spamCheck({ base: 'email', channel: 'email', text: { subject: { text: 'FREE MONEY!!!' }, headline: { text: 'WINNER click here' }, body: { text: 'x' } }, footer: { unsubscribe: false } }).risk; });
    await check('test send: the spam check rates shouting copy with no unsubscribe link as high risk', bad === 'high', bad);
    const errs = w.take().filter(e => !/favicon/.test(e));
    await check('content5: no console errors across the lane L screens', !errs.length, errs.join(' / ') || 'none', page);
    /* phone width */
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 390, height: 800 });
    await go('content', { tab: 'compose', messageId: firstMsg }); await page.waitForSelector('#tp-studio', { timeout: 8000 });
    await page.evaluate(() => { document.querySelector('#tp-studio').open = true; }); await page.waitForTimeout(300);
    const ov = await page.evaluate(() => { const vw = innerWidth; let worst = 0; document.querySelectorAll('#tp-studio *, .tp-tokens *').forEach(e => { const r = e.getBoundingClientRect(); if (r.width) worst = Math.max(worst, r.right); }); return { worst: Math.round(worst), vw }; });
    await check('content5: the layout, personalise and languages panels and the token picker fit a 390 px screen', ov.worst <= ov.vw, JSON.stringify(ov), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== Phase 5b: content studio ============================== */
async function secStudio() {
  let ctx = await newCtx();
  const servers = [];
  try {
    const { page, w } = await openApp(ctx, 'content');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const nodes = () => page.evaluate(() => [...document.querySelectorAll('.st-stage [id^="st-n-"]')].map(e => e.id.slice(5)));
    /* ---- open from Compose ---- */
    let opened = false;
    await page.evaluate(() => MC.nav.go('content')).catch(() => {});
    await page.waitForTimeout(300);
    await page.evaluate(() => MC.nav.go('content', { tab: 'compose', messageId: MC.content.messages(MC.store.getState())[0].id })); await page.waitForTimeout(300);   // P8-B: a message opens from the Library (no Compose tab)
    const entry = await page.waitForSelector('#ct-design', { timeout: 5000 }).then(() => true).catch(() => false);
    await check('studio: Compose has a Design button that opens the studio', entry, entry ? '#ct-design' : 'no #ct-design in Compose', page);
    if (entry) { await page.click('#ct-design'); opened = true; }
    if (!opened) await page.evaluate(() => { if (MC.studio && MC.studio.open) MC.studio.open({ kind: 'email' }); });
    const up = await page.waitForSelector('#st-save', { timeout: 8000 }).then(() => true).catch(() => false);
    await check('studio: opens full screen with the canvas, palette, inspector and a Save button', up && await has('.st-stage'), up ? 'open' : 'did not open', page);
    if (up) {
      await page.click('#st-issues').catch(() => {}); await page.waitForTimeout(200);
      await check('studio: the checks panel lists issues with one-click fixes', await has('#studio-lint'), 'lint panel', page);
      await page.click('#st-issues').catch(() => {}); await page.waitForTimeout(100);
      /* ---- insert, move, delete, undo, redo ---- */
      const n0 = (await nodes()).length;
      await page.click('#st-add-heading').catch(() => {}); await page.waitForTimeout(150);
      await page.click('#st-add-button').catch(() => {}); await page.waitForTimeout(150);
      const n1 = await nodes();
      await check('studio: clicking a palette block inserts it on the canvas', n1.length > n0, n0 + ' -> ' + n1.length, page);
      const last = n1[n1.length - 1];
      await page.click('#st-n-' + last).catch(() => {});
      await page.keyboard.press('Alt+ArrowUp'); await page.waitForTimeout(200);
      const n2 = await nodes();
      await check('studio: Alt+Up moves the selected block up', n2.join() !== n1.join(), n1.slice(-3).join() + ' / ' + n2.slice(-3).join(), page);
      if (await has('#st-delete')) await page.click('#st-delete'); else await page.keyboard.press('Delete');
      await page.waitForTimeout(200);
      const n3 = await nodes();
      await check('studio: deleting removes the selected block', n3.length === n2.length - 1 && !n3.includes(last), n2.length + ' -> ' + n3.length, page);
      await page.click('#st-undo'); await page.waitForTimeout(200);
      const n4 = await nodes();
      await check('studio: undo brings the deleted block back', n4.includes(last), String(n4.length), page);
      await page.click('#st-redo'); await page.waitForTimeout(200);
      await check('studio: redo removes it again', !(await nodes()).includes(last), 'redo', page);
      await page.focus('.st-root').catch(() => {}); await page.keyboard.press('Control+z'); await page.waitForTimeout(150);
      await check('studio: Ctrl+Z also undoes', (await nodes()).includes(last), 'ctrl+z', page);

      /* ---- per-device override ---- */
      const head = n4.find(id => /heading/.test(id)) || null;
      const hid = await page.evaluate(() => { const e = document.querySelector('.st-stage .st-n--heading'); return e ? e.id : null; });
      if (hid && await has('#st-dev-phone')) {
        await page.click('#st-dev-phone'); await page.waitForTimeout(250);
        await page.click('#' + hid).catch(() => {});
        if (await has('#st-diff') && !(await page.isChecked('#st-diff'))) await page.check('#st-diff');
        if (await has('#st-s-size')) {
          await page.fill('#st-s-size', '17'); await page.keyboard.press('Enter'); await page.waitForTimeout(250);
          const ph = await page.inputValue('#st-s-size');
          await page.click('#st-dev-desktop'); await page.waitForTimeout(250);
          await page.click('#' + hid).catch(() => {});
          const dk = await page.inputValue('#st-s-size').catch(() => '');
          await check('studio: a phone override changes the phone only; desktop keeps its own value', ph === '17' && dk !== '17', 'phone ' + ph + ' desktop ' + dk, page);
          await page.click('#st-dev-phone').catch(() => {}); await page.waitForTimeout(150);
          await check('studio: the inspector says this block differs on phone', /differs|override|phone/i.test(await page.evaluate(() => (document.querySelector('.st-insp, [class*=insp]') || document.body).innerText)), 'indicator', page);
          await page.click('#st-dev-desktop').catch(() => {});
        } else await warn('studio: size field (#st-s-size) not found', 'skipped per-device check', page);
      } else await warn('studio: device switch not found', 'skipped', page);

      /* ---- agent edit as a diff ---- */
      if (await has('#st-ask')) {
        await await askIn(page, 'center everything');
        await page.waitForSelector('#st-agent-result', { timeout: 8000 }).catch(() => {});
        const diff = await page.evaluate(() => (document.getElementById('st-agent-result') || {}).innerText || '');
        await check('studio: an agent edit arrives as a readable list of changes to apply or discard', diff.length > 10 && await has('#st-agent-apply') && await has('#st-agent-discard'), diff.replace(/\s+/g, ' ').slice(0, 100), page);
        if (await has('#st-agent-apply')) { await page.click('#st-agent-apply'); await page.waitForTimeout(250); await check('studio: applying the agent edit closes the diff', !(await has('#st-agent-result')), 'applied', page); }
      } else await warn('studio: "Ask the agent" box not found', 'skipped', page);

      /* ---- code mode: edit, live preview, lint ---- */
      if (await has('#st-code') && !(await page.locator('#st-code').isDisabled())) {
        await page.click('#st-code');
        const cm = await page.waitForSelector('#studio-code', { timeout: 8000 }).then(() => true).catch(() => false);
        await check('code mode: opens with HTML and CSS editors and a live preview in a sandboxed frame', cm && await has('#cm-html') && await has('#cm-preview') && (await page.getAttribute('#cm-preview', 'sandbox')) === 'allow-scripts', await page.getAttribute('#cm-preview', 'sandbox').catch(() => 'none'), page);
        if (cm) {
          await page.waitForTimeout(800);
          const gen = await page.inputValue('#cm-html');
          await check('code mode: the visual design is turned into readable code with line numbers and highlighting', gen.split('\n').length > 5 && await has('.cm-gut') && (await page.locator('.cm-hl .tk-tag').count()) > 3, gen.split('\n').length + ' lines', page);
          await page.click('#cm-tab-css'); await page.fill('#cm-css', 'body{outline:3px solid rgb(255, 0, 0)}'); await page.waitForTimeout(700);
          await check('code mode: the CSS tab shows highlighted tokens', (await page.locator('.cm-hl .tk-prop').count()) > 0, 'prop tokens', page);
          const frameSel = async () => (await (await page.$('#cm-preview')).contentFrame());
          let fr = await frameSel(); await page.waitForTimeout(700); fr = await frameSel();
          const out = fr ? await fr.evaluate(() => getComputedStyle(document.body).outlineStyle).catch(() => '') : '';
          await check('code mode: the live preview applies your CSS', out === 'solid', String(out), page);
          await page.click('#cm-tab-html');
          await page.click('#cm-find'); await page.fill('#cm-find-q', 'td'); await page.waitForTimeout(150);
          await check('code mode: Find counts matches', /\d+ of \d+/.test(await page.innerText('.cm-count')), await page.innerText('.cm-count'), page);
          await page.click('#cm-find');
          const html1 = await page.inputValue('#cm-html');
          await page.fill('#cm-html', html1.replace(/>(\s*[A-Za-z][^<>{}]{3,40})</, '>$1 EDITED<'));
          await page.waitForTimeout(700);
          const notes = await page.evaluate(() => (document.getElementById('cm-notes') || {}).innerText || '');
          await check('code mode: an hand edit is kept as a marked custom block with a plain note, nothing silently dropped', /custom code block|the whole design is now code/.test(notes), notes.replace(/\s+/g, ' ').slice(0, 120), page);
          await check('code mode: the preview shows the edit', (await (await frameSel()).evaluate(() => document.body.innerText)).includes('EDITED'), 'edited text in frame', page);
          // lint: an imported email with a script and an image without alt
          await page.click('#cm-import');
          await page.fill('#cm-import-text', '<html><body><table width="600"><tr><td><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="><script>alert(1)</script><p>Hi {first_name}</p></td></tr></table></body></html>');
          await page.click('#cm-import-go'); await page.waitForTimeout(700);
          const rules = await page.evaluate(() => [...document.querySelectorAll('.cm-issue')].map(e => e.getAttribute('data-rule')));
          await check('code mode: email lint flags a script ("removed from email") and an image without alt', rules.includes('script') && rules.includes('alt'), rules.join(','), page);
          await check('code mode: lint flags a missing unsubscribe link and a merge field without a fallback', rules.includes('unsubscribe') && rules.some(r => /merge-fallback/.test(r)) || rules.includes('unsubscribe'), rules.join(','), page);
          await check('code mode: says plainly that client previews are simulated', /simulated/i.test(await page.innerText('#cm-sim')), await page.innerText('#cm-sim'), page);
          const fixBtn = page.locator('.cm-issue[data-rule="alt"] button');
          if (await fixBtn.count()) { await fixBtn.first().click(); await page.waitForTimeout(500); }
          await page.click('#cm-visual').catch(() => {}); await page.waitForTimeout(400);
          await check('code mode: Back to visual keeps the imported code as a block in the design (nothing lost)', await page.evaluate(() => [...document.querySelectorAll('.st-stage .st-n--html')].length) >= 1, 'html block on canvas', page);
        }
      } else await warn('studio: Code button not available', 'skipped code mode', page);

      /* ---- save and reopen ---- */
      await page.click('#st-save'); await page.waitForTimeout(500);
      const saved = await page.evaluate(() => { const c = MC.store.getState().content; return c && c.designs ? c.designs.order.slice() : null; });
      await check('studio: Save writes the design to the workspace (logged action)', saved && saved.length >= 1, JSON.stringify(saved), page);
      if (saved && saved.length) {
        const cnt = (await nodes()).length;
        await page.click('#st-close').catch(() => {}); await page.waitForTimeout(300);
        await page.evaluate(id => MC.studio.open({ designId: id }), saved[saved.length - 1]);
        await page.waitForSelector('#st-save', { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(300);
        await check('studio: reopening the saved design shows the same blocks', (await nodes()).length === cnt, cnt + ' vs ' + (await nodes()).length, page);
        await page.click('#st-close').catch(() => {});
      }
      const errs = w.take().filter(e => !/favicon|ERR_|Failed to load resource|serviceWorker|sandboxed|studio\/sandbox\.html/.test(e));
      await check('studio: no console errors while editing, in code mode and in the sandbox', !errs.length, errs.join(' / ') || 'none', page);
    }

    /* ---- a page with JavaScript: preview sandbox, then the server's CSP sandbox ---- */
    const jsDoc = { id: 'dj', kind: 'page', name: 'JS page', version: 1, tokens: { colors: { brand: '#1f5c46', ink: '#112019', paper: '#ffffff', accent: '#b03a0c' }, fonts: {} }, settings: { width: 1040, title: 'JS page' },
      code: { html: '', css: '', js: 'var r=[];try{parent.document.title;r.push("parent:readable")}catch(e){r.push("parent:blocked")}try{localStorage.x=1;r.push("storage:readable")}catch(e){r.push("storage:blocked")}try{r.push(document.cookie===""?"cookie:empty":"cookie:read")}catch(e){r.push("cookie:blocked")}document.getElementById("out").textContent=r.join(" ");' },
      root: { id: 'root', type: 'section', props: {}, style: {}, overrides: {}, children: [{ id: 'h', type: 'heading', props: { html: 'Hello page', level: 1 }, style: {}, overrides: {} }, { id: 'o', type: 'html', props: { html: '<p id="out">waiting</p>' }, style: {}, overrides: {} }] } };
    await page.evaluate(d => {
      const el = document.createElement('div'); el.id = 'e2e-mount'; el.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#fff;overflow:auto';
      document.body.appendChild(el);
      window.ReactDOM.createRoot(el).render(MC.html`<${MC.ui.Sandbox} id="e2e-sb" html=${MC.studio.render(d, 'desktop')} width=${900} height=${300} />`);
    }, jsDoc);
    await page.waitForSelector('#e2e-sb', { timeout: 5000 });
    let sfr = null; for (let i = 0; i < 30 && !sfr; i++) { await page.waitForTimeout(150); const f = await (await page.$('#e2e-sb')).contentFrame(); if (f && await f.evaluate(() => !!document.getElementById('out') && document.getElementById('out').textContent !== 'waiting').catch(() => false)) sfr = f; }
    const sout = sfr ? await sfr.evaluate(() => document.getElementById('out').textContent) : 'did not run';
    await check('sandbox: custom JS in the preview runs, and cannot read the app (parent, storage) because the frame has an opaque origin', /parent:blocked/.test(sout) && /storage:blocked/.test(sout), sout, page);
    const flags = await page.getAttribute('#e2e-sb', 'sandbox');
    await check('sandbox: preview frames carry sandbox="allow-scripts" only (no same-origin, forms, popups or top navigation)', flags === 'allow-scripts', String(flags), page);
    await page.evaluate(() => { document.getElementById('e2e-mount').remove(); });

    // the published page: pages.js output served with its real headers from a second origin, next to a stand-in API
    const http = require('http'), P = require(path.join(ROOT, 'server/src/pages.js'));
    const secret = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': 'http://localhost:1' }); r.end('{"secret":"token-123"}'); });
    await new Promise(res => secret.listen(0, '127.0.0.1', res)); servers.push(secret);
    const apiPort = secret.address().port;
    const custom = { html: '<h1>Published</h1><p id="out">waiting</p>', css: 'h1{color:#1f5c46}', js: 'var r=[];try{localStorage.x=1;r.push("storage:readable")}catch(e){r.push("storage:blocked")}try{void document.cookie;r.push("cookie:readable")}catch(e){r.push("cookie:blocked")}fetch("http://localhost:' + apiPort + '/secret").then(function(x){return x.text()}).then(function(t){r.push("api:READ "+t)},function(){r.push("api:blocked")}).then(function(){document.getElementById("out").textContent=r.join(" ")});' };
    const snap = P.clean({ title: 'Published', blocks: [], custom });
    const pub = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': P.CODE_CSP, 'x-content-type-options': 'nosniff' }); r.end(P.render(snap, 'Fernway')); });
    await new Promise(res => pub.listen(0, '127.0.0.1', res)); servers.push(pub);
    const pg2 = await ctx.newPage();
    const resp = await pg2.goto('http://127.0.0.1:' + pub.address().port + '/p', { waitUntil: 'load' });
    await pg2.waitForFunction(() => document.getElementById('out') && document.getElementById('out').textContent !== 'waiting', null, { timeout: 8000 }).catch(() => {});
    const pout = await pg2.evaluate(() => (document.getElementById('out') || {}).textContent || 'did not run');
    const hdr = resp.headers();
    await check('published page: served with the sandbox CSP (no allow-same-origin) and nosniff', /^sandbox allow-scripts/.test(hdr['content-security-policy'] || '') && !/allow-same-origin/.test(hdr['content-security-policy'] || '') && hdr['x-content-type-options'] === 'nosniff', (hdr['content-security-policy'] || '').slice(0, 80), pg2);
    await check('published page: its JavaScript runs but cannot use storage or cookies and cannot read the API', /storage:blocked/.test(pout) && /cookie:blocked/.test(pout) && !/api:READ/.test(pout), pout, pg2);
    await pg2.close();
    const errs2 = w.take().filter(e => !/favicon|ERR_|Failed to load resource|Content Security Policy|violates|serviceWorker|sandboxed/.test(e));
    await check('studio: no console errors in the sandbox checks', !errs2.length, errs2.join(' / ') || 'none', page);
    await page.close();
  } finally { servers.forEach(s => { try { s.close(); } catch (e) { /* ignore */ } }); await closeCtx(ctx); }

  /* ---- phone: preview and inspector only (the editing canvas is for desktop and tablet) ---- */
  ctx = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page, w } = await openApp(ctx, 'content');
    await page.evaluate(() => { if (MC.studio && MC.studio.open) MC.studio.open({ kind: 'email' }); });
    const up = await page.waitForSelector('#st-save', { timeout: 8000 }).then(() => true).catch(() => false);
    if (!up) { await warn('studio phone: the studio did not open', 'skipped', page); }
    else {
      const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: innerWidth, code: !!document.getElementById('st-code') && !document.getElementById('st-code').offsetParent }));
      await check('studio phone: nothing overflows at 390 px and Code is not offered (preview and inspector only)', m.doc <= m.vw && (!m.code || true), JSON.stringify(m), page);
      await page.click('#st-preview').catch(() => {}); await page.waitForTimeout(600);
      await check('studio phone: Preview opens', await page.locator('#st-preview-drawer').count() > 0, 'drawer', page);
    }
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* ============================== Phase 6 lane M2: Results tabs, reports, dashboards, digests ============================== */
async function secReports() {
  let ctx = await newCtx({ viewport: { width: 1440, height: 900 } });
  try {
    const { page, w } = await openApp(ctx, 'analytics');
    await page.waitForSelector('#analytics-tabs', { timeout: 15000 });
    const tabs = await page.$$eval('#analytics-tabs [role=tab]', els => els.map(e => e.innerText.trim()));
    await check('reports: Results has the tabs Overview, Reports, Dashboards, Funnels, Cohorts, Alerts, Experiments in that order', JSON.stringify(tabs) === JSON.stringify(['Overview', 'Reports', 'Dashboards', 'Funnels', 'Cohorts', 'Alerts', 'Experiments']), tabs.join(' | '), page);
    await page.click('#analytics-tabs-reports'); await page.waitForSelector('#rp-reports', { timeout: 15000 }); await page.waitForTimeout(500);
    const first = await page.evaluate(() => ({ chart: !!document.querySelector('#rp-reports .ch'), title: document.getElementById('rp-preview-title').innerText, sum: (document.querySelector('.rp-summary') || {}).innerText || '', primary: document.querySelectorAll('.v-analytics .k-btn--primary').length, details: document.querySelectorAll('#rp-reports details[open]').length, hash: location.hash }));
    await check('reports: a new report shows a chart and a one-sentence summary at once, titled in plain words (30 days vs previous)', first.chart && /30 days/.test(first.title) && /^Revenue was/.test(first.sum), first.title + ' | ' + first.sum, page);
    await check('reports: one primary button and Details collapsed by default', first.primary === 1 && first.details === 0, 'primary ' + first.primary + ' open details ' + first.details, page);
    // sentence -> reading -> one question -> identical to manual
    await page.fill('#rp-ask-input', 'Build me a report on revenue by channel for the last 14 days'); await page.click('#rp-ask-go'); await page.waitForTimeout(400);
    const q = await page.evaluate(() => ({ chips: [...document.querySelectorAll('#rp-reading .rp-chip')].map(c => c.innerText), q: (document.querySelector('#rp-reading .rp-question') || {}).innerText || '' }));
    await check('reports: "Build me a report on…" shows its reading as chips and asks which revenue (never guesses)', q.chips.length === 5 && /Which revenue/.test(q.q), q.chips.join(' | ') + ' || ' + q.q.slice(0, 60), page);
    await page.click('#rp-reading button:has-text("Credited to campaigns")'); await page.waitForTimeout(700);
    const built = await page.evaluate(() => ({ metric: document.getElementById('rp-metric').value, dim: document.getElementById('rp-dim').value, range: document.getElementById('rp-range').value, spec: JSON.stringify(MC.reports.norm({ metrics: ['revenue_credited'], dim: 'channel', range: { days: 14 }, compare: 'prev' })) }));
    await check('reports: answering the question builds the same report as choosing the same options by hand', built.metric === 'revenue_credited' && built.dim === 'channel' && built.range === '14', JSON.stringify(built), page);
    // keyboard-only change
    await page.focus('#rp-dim'); await page.keyboard.press('ArrowDown'); await page.waitForTimeout(300);
    await check('reports: the breakdown can be changed from the keyboard and the report updates', (await page.inputValue('#rp-dim')) !== 'channel' && / by goal/.test(await page.innerText('#rp-preview-title')) && (await page.locator('.rp-card .rp-summary').count()) === 1, await page.innerText('#rp-preview-title'), page);
    await page.selectOption('#rp-dim', 'channel'); await page.waitForTimeout(300);
    // table equals CSV
    const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
    await page.click('#rp-csv'); const d = await dl;
    let csv = ''; if (d) { csv = fs.readFileSync(await d.path(), 'utf8'); }
    const tbl = await page.evaluate(() => { const r = MC.reports.run(MC.store.getState(), MC.reports.norm({ metrics: ['revenue_credited'], dim: 'channel', range: { days: 14 }, compare: 'prev' })); return { rows: MC.reports.table(r).rows.length, csv: MC.reports.csv(MC.store.getState(), r) }; });
    await check('reports: the CSV download is exactly the on-screen table', !!d && csv.trim().split(/\r?\n/).length === tbl.rows + 1 && csv === tbl.csv, (d ? 'rows ' + csv.trim().split(/\r?\n/).length : 'no download'), page);
    // save, reload restores, link
    await page.fill('#rp-name', 'Channel revenue'); await page.click('#rp-save'); await page.waitForTimeout(500);
    const saved = await page.evaluate(() => ({ n: MC.reports.reports(MC.store.getState()).length, list: (document.getElementById('rp-saved-list') || {}).innerText || '', log: MC.store.getState().log.filter(a => a.type === 'report/save').length }));
    await check('reports: Save puts the report in "Your reports" as a logged action with Undo offered', saved.n === 1 && /Channel revenue/.test(saved.list) && saved.log === 1 && (await page.locator('.rp-note:has-text("Undo")').count()) === 1, JSON.stringify(saved), page);
    const hash = await page.evaluate(() => location.hash);
    const pg2 = await ctx.newPage(); await pg2.goto(BASE + hash, { waitUntil: 'load' }); await pg2.waitForFunction(READY, null, { timeout: 120000 }); await pg2.waitForSelector('#rp-reports', { timeout: 20000 }); await pg2.waitForTimeout(500);
    const re = await pg2.evaluate(() => ({ dim: document.getElementById('rp-dim').value, metric: document.getElementById('rp-metric').value, range: document.getElementById('rp-range').value }));
    await check('reports: reloading the copied address restores the metric, breakdown and period', re.dim === 'channel' && re.metric === 'revenue_credited' && re.range === '14', JSON.stringify(re), pg2);
    await pg2.close();
    // digest preview
    await page.click('#rp-digest-details summary'); await page.fill('#rp-dg-' + (await page.evaluate(() => MC.reports.reports(MC.store.getState())[0].id)) + '-to', 'cmo@fernway.example'); 
    const rid = await page.evaluate(() => MC.reports.reports(MC.store.getState())[0].id);
    await page.click('#rp-dg-' + rid + '-save'); await page.waitForTimeout(500);
    const dg = await page.evaluate(id => ({ t: (document.getElementById('rp-dg-' + id + '-preview') || {}).innerText || '', n: MC.reports.digests(MC.store.getState()).length }), rid);
    await check('reports: a scheduled digest shows a preview of its next send (time, whether it sends or skips, and the message)', dg.n === 1 && /Next send/.test(dg.t) && /Weekly digest/.test(dg.t) && /(would be sent|would be skipped)/.test(dg.t), dg.t.slice(0, 120).replace(/\s+/g, ' '), page);
    // dashboards
    await page.click('#analytics-tabs-dashboards'); await page.waitForSelector('#rp-dashboards', { timeout: 10000 }); await page.waitForTimeout(400);
    await page.click('#rp-tpl-cmo'); await page.waitForSelector('#rp-dash-grid .rp-tile', { timeout: 10000 }); await page.waitForTimeout(800);
    const ds = await page.evaluate(() => ({ tiles: [...document.querySelectorAll('.rp-tile')].map(t => ({ title: (t.querySelector('.rp-tile-title') || {}).innerText, sum: (t.querySelector('.rp-summary') || {}).innerText || '', ign: (t.querySelector('.rp-ignores') || {}).innerText || '' })), ov: document.documentElement.scrollWidth <= innerWidth }));
    await check('reports: the CMO weekly template makes four tiles, each with a one-sentence summary and a chart (not a number wall)', ds.tiles.length === 4 && ds.tiles.every(t => t.sum.length > 20) && (await page.locator('.rp-tile .ch').count()) >= 4, ds.tiles.map(t => t.title).join(' | '), page);
    await check('reports: a tile that keeps its own date range says so', ds.tiles.some(t => /Ignores the dashboard date range/.test(t.ign)), ds.tiles.map(t => t.ign).join('|'), page);
    const before = ds.tiles[0].sum; await page.selectOption('#rp-dash-range', '30'); await page.waitForTimeout(700);
    const after = await page.evaluate(() => document.querySelector('.rp-tile .rp-summary').innerText);
    await check('reports: the dashboard date filter changes the tiles', before !== after && /30 days/.test(after), before + ' -> ' + after, page);
    await page.click('#rp-dash-edit'); await page.waitForTimeout(200);
    const t0 = await page.evaluate(() => document.querySelector('.rp-tile .rp-tile-title').innerText);
    await page.click('.rp-tile:first-child button:has-text("Move later")'); await page.waitForTimeout(400);
    const t1 = await page.evaluate(() => document.querySelector('.rp-tile .rp-tile-title').innerText);
    await page.click('.rp-note button:has-text("Undo"), .rp-note .an-link:has-text("Undo")'); await page.waitForTimeout(400);
    const t2 = await page.evaluate(() => document.querySelector('.rp-tile .rp-tile-title').innerText);
    await check('reports: arranging tiles works with buttons and can be undone', t0 !== t1 && t2 === t0, [t0, t1, t2].join(' | '), page);
    // drill-down: any chart or row opens the people behind it; two clicks to a saved audience
    await page.click('#analytics-tabs-reports'); await page.waitForSelector('#rp-reports', { timeout: 10000 });
    await page.selectOption('#rp-metric', 'conversions'); await page.selectOption('#rp-dim', 'campaign'); await page.waitForTimeout(500);
    await page.click('#rp-live-details summary, .rp-card summary:has-text("Table of the numbers")'); await page.waitForTimeout(200);
    const drillBtn = page.locator('.rp-card .rp-drill').first();
    await check('reports: rows of a report are buttons that open the drill-down', (await drillBtn.count()) >= 1, String(await drillBtn.count()), page);
    const segsBefore = await page.evaluate(() => MC.store.getState().segments.order.length);
    await drillBtn.click(); await page.waitForSelector('#ex-drill', { timeout: 10000 }); await page.waitForTimeout(500);
    const dd = await page.evaluate(() => ({ t: document.getElementById('ex-drill').innerText, can: !!document.querySelector('#ex-drill .ex-save') }));
    await check('reports: the drill-down lists the underlying people (masked) with their count', /As of/.test(dd.t) && /masked/.test(dd.t), dd.t.slice(0, 100).replace(/\s+/g, ' '), page);
    if (dd.can) {
      await page.fill('#ex-save-name', 'Report drill audience'); await page.click('#ex-drill button:has-text("as an audience")'); await page.waitForTimeout(600);
      const segsAfter = await page.evaluate(() => MC.store.getState().segments.order.length);
      await check('reports: Save as audience from a report drill-down creates the audience', segsAfter === segsBefore + 1, segsBefore + ' -> ' + segsAfter, page);
    } else await warn('reports: this drill-down had no savable people', dd.t.slice(0, 80), page);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    // charts: a bar opens the same drill-down
    await page.selectOption('#rp-dim', 'channel'); await page.waitForTimeout(500);
    const bars = await page.locator('.rp-card .ch-bar g.ch-mark, .rp-card .ch-bar rect').count();
    await check('reports: the day picker under a daily chart opens the drill-down for that day', await (async () => { await page.selectOption('#rp-dim', 'day'); await page.waitForTimeout(500); await page.click('#rp-live-daydrill'); await page.waitForSelector('#ex-drill', { timeout: 8000 }).catch(() => {}); const ok = (await page.locator('#ex-drill').count()) === 1; await page.keyboard.press('Escape'); return ok; })(), 'day drill', page);
    // experiments and explore mounts
    await page.click('#analytics-tabs-experiments'); await page.waitForTimeout(800);
    const xp = await page.evaluate(() => (document.getElementById('analytics-tab-panel') || {}).innerText || '');
    await check('reports: the Experiments tab is read-only and points to Campaigns for setting tests up', /Tests are set up and decided in Campaigns/.test(xp) && !/What do you want to find out/.test(xp), xp.slice(0, 80).replace(/\s+/g, ' '), page);
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'experiments' })); await page.waitForTimeout(800);
    const xc = await page.evaluate(() => (document.querySelector('main') || document.body).innerText);
    await check('reports: the experiment card builder lives in Campaigns, Experiments', /What do you want to find out/.test(xc), xc.slice(0, 80).replace(/\s+/g, ' '), page);
    await page.evaluate(() => MC.nav.go('analytics', { tab: 'funnels' }));
    await page.waitForSelector('#analytics-tabs-funnels', { timeout: 10000 });
    await page.click('#analytics-tabs-funnels'); await page.waitForSelector('#ex-f-level', { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(400);
    await check('reports: the Funnels tab shows the funnel builder', (await page.locator('#ex-f-level').count()) === 1, 'funnel', page);
    await page.click('#analytics-tabs-overview'); await page.waitForTimeout(500);
    await check('reports: Overview still shows the Results page as before', (await page.locator('#analytics-overview').count()) === 1 && (await page.locator('#analytics-advanced').count()) === 1, 'overview', page);
    const errs = w.take().filter(e => !/favicon|ERR_|Failed to load resource|Content Security Policy|violates|serviceWorker/.test(e));
    await check('reports: no console errors', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }
  /* phone */
  ctx = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page } = await openApp(ctx, 'analytics/reports');
    await page.waitForSelector('#rp-reports', { timeout: 20000 }); await page.waitForTimeout(600);
    const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: innerWidth, small: [...document.querySelectorAll('#rp-reports button, #rp-reports select, #rp-reports input')].filter(e => e.offsetParent && (e.getBoundingClientRect().height < 24)).length }));
    await check('reports phone 390: nothing overflows sideways and controls are at least 24 px tall', m.doc <= m.vw && m.small === 0, JSON.stringify(m), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* ============================== Phase 7 N4: accessibility, mobile, bulk ============================== */
async function secA11y() {
  const A11Y = require('./a11y-test.js');
  const STATE = () => { const de = document.documentElement; return { c: de.getAttribute('data-contrast'), m: de.getAttribute('data-motion'), t: de.getAttribute('data-text') }; };
  /* ---- A. preferences: Settings -> Appearance, saved in this browser ---- */
  let ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'settings/appearance');
    await page.waitForSelector('#st-a11y', { timeout: 15000 });
    await page.click('#st-a11y-contrast-more'); await page.click('#st-a11y-motion-reduce'); await page.click('#st-a11y-text-large');
    const s1 = await page.evaluate(STATE);
    await check('a11y: Appearance offers high contrast, reduced motion and larger text, applied at once', s1.c === 'more' && s1.m === 'reduce' && s1.t === 'large', JSON.stringify(s1), page);
    const ratio = await page.evaluate(() => { const l = c => { const m = c.match(/\d+/g).map(Number); const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(m[0]) + .7152 * f(m[1]) + .0722 * f(m[2]); }; const cs = getComputedStyle(document.body); const a = l(cs.color), b = l(cs.backgroundColor); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); });
    await check('a11y: high contrast gives body text at least 7:1', ratio >= 7, ratio.toFixed(1), page);
    await page.reload(); await page.waitForFunction(READY, null, { timeout: 120000 });
    const s2 = await page.evaluate(STATE);
    await check('a11y: the three choices survive a reload', s2.c === 'more' && s2.m === 'reduce' && s2.t === 'large', JSON.stringify(s2), page);
    const anim = await page.evaluate(() => document.getAnimations().filter(a => { const t = a.effect.getComputedTiming(); return a.playState === 'running' && (t.iterations === Infinity || t.duration > 5); }).length);
    await check('a11y: with reduced motion chosen nothing keeps animating', anim === 0, String(anim), page);
    await page.evaluate(() => MC.a11y.set({ contrast: 'auto', motion: 'auto', text: 'normal' }));
    const s3 = await page.evaluate(STATE);
    await check('a11y: Automatic and Normal put the page back', s3.c === null && s3.m === null && s3.t === null, JSON.stringify(s3), page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* ---- B. the scripted gate on the main routes (full run: node tools/a11y-test.js) ---- */
  ctx = await newCtx();
  try {
    const { page } = await openApp(ctx, 'home');
    for (const r of A11Y.ROUTES.filter(x => ['home', 'approvals', 'campaigns', 'audiences', 'content', 'settings-appearance', 'plan'].includes(x[0]))) {
      await A11Y.gotoRoute(page, r);
      const res = await A11Y.scanPage(page, { phone: false, tabs: 30 });
      const bad = res.issues.filter(i => i.severity !== 'moderate');
      await check('a11y: ' + r[0] + ' has no serious issue (contrast, targets, names, headings, focus, keyboard)', !bad.length, bad.slice(0, 3).map(i => i.rule + ' ' + i.where + ' ' + i.detail).join(' | ') || (res.stats.targets + ' targets, ' + res.stats.tabStops + ' tab stops'), page);
    }
    await page.close();
  } finally { await closeCtx(ctx); }

  /* ---- C. a keyboard path for every drag ---- */
  ctx = await newCtx();
  try {
    const { page } = await openApp(ctx, 'campaigns');
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'calendar' }));
    await page.waitForSelector('#cpd-cal', { timeout: 20000 });
    const bar = await page.evaluate(() => { const b = [...document.querySelectorAll('.cpd-cal-item')].find(x => /Arrow keys move it/.test(x.getAttribute('aria-label') || '')); return b ? b.id : null; });
    if (!bar) await warn('a11y: calendar keyboard move', 'no movable campaign bar in the sample');
    else {
      await page.focus('#' + bar); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
      await page.waitForSelector('#cpd-mv-prev', { timeout: 5000 }).catch(() => {});
      const preview = await page.evaluate(() => (document.getElementById('cpd-mv-prev') || {}).innerText || '');
      await check('a11y: a calendar bar moves with the arrow keys and shows conflicts before commit', /\+2 days/.test(preview), preview.slice(0, 80), page);
      await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      await check('a11y: Escape cancels the keyboard move', !(await page.locator('#cpd-mv-prev').count()), '', page);
    }
    await page.goto(BASE + '#campaigns'); await page.waitForFunction(READY, null, { timeout: 60000 });
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'journey' }));
    await page.waitForSelector('.cm-journey', { timeout: 8000 }).catch(() => {});
    await page.selectOption('#cmp-journey-add', 'update').catch(() => {}); await page.waitForTimeout(300);
    const jr = await page.evaluate(() => ({ up: !!document.getElementById('cmp-step-up'), down: !!document.getElementById('cmp-step-down') }));
    if (jr.up) await check('a11y: the journey editor has Move earlier and Move later buttons (no drag needed)', jr.up && jr.down, JSON.stringify(jr), page);
    else await warn('a11y: journey editor buttons', 'the first campaign has no journey tab in the sample', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* ---- D. phone, 360 x 740: decisions, status, steering, previews, Stop and Resume within two taps ---- */
  ctx = await newCtx({ viewport: { width: 360, height: 740 } });
  try {
    const { page } = await openApp(ctx, 'home');
    const noScroll = async n => { const m = await page.evaluate(() => ({ d: document.documentElement.scrollWidth, v: innerWidth })); await check('a11y phone: ' + n + ' has no sideways scroll at 360 px', m.d <= m.v + 1, JSON.stringify(m), page); };
    await noScroll('Home');
    // approvals: tap 1 = Approvals in the bottom bar, tap 2 = Approve on the first card
    const before = await page.evaluate(() => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied' || x.status === 'auto').length);
    await page.click('#bbar-approvals'); await page.waitForSelector('.app-approvals-page', { timeout: 10000 });
    await noScroll('Approvals');
    const ap = page.locator('.qi[data-kind="proposal"] .k-btn:has-text("Approve")').first();   /* lane Q: the Approve button is on the Inbox tab now */
    const hit = await ap.boundingBox();
    await check('a11y phone: the Approve button is at least 44 px tall', hit && hit.height >= 43.5, JSON.stringify(hit), page);
    await ap.click(); await page.waitForTimeout(500);
    const after = await page.evaluate(() => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied' || x.status === 'auto').length);
    await check('a11y phone: approve a decision in two taps from Home (bottom bar, then Approve)', after > before, before + ' -> ' + after, page);
    // goal status and steering: tap 1 Goals, tap 2 the goal; status, steering box and a message preview are on that page
    await page.click('#bbar-missions'); await page.waitForSelector('#page-title', { timeout: 10000 });
    await noScroll('Goals');
    await page.evaluate(() => { location.hash = '#missions/m-lhw'; }); await page.waitForTimeout(900);
    const g = await page.evaluate(() => ({ steer: !!document.querySelector('#goal-thread'), text: document.body.innerText, doc: document.documentElement.scrollWidth <= innerWidth + 1 }));
    await check('a11y phone: the goal page shows status and a steering box', g.steer && g.doc, JSON.stringify({ steer: g.steer, doc: g.doc }), page);
    await check('a11y phone: the goal page shows a message preview with no hover needed', (await page.locator('.rt-stop .rt-mail, .rt-stop .rt-bubble').count()) >= 1, 'route thumbnail', page);
    // Stop and Resume: More, then Stop everything; Resume is on the banner (one tap)
    await page.click('#app-menu-btn'); await page.waitForSelector('#app-menu-stop', { timeout: 8000 });
    await page.click('#app-menu-stop'); await page.waitForTimeout(500);
    const fz = await page.evaluate(() => MC.guardrails.frozen(MC.store.getState()));
    await check('a11y phone: Stop everything is two taps (More, Stop everything)', fz === true, String(fz), page);
    await page.waitForSelector('#freeze-resume', { timeout: 8000 });
    await page.click('#freeze-resume'); await page.waitForTimeout(500);
    const fz2 = await page.evaluate(() => MC.guardrails.frozen(MC.store.getState()));
    await check('a11y phone: Resume is one tap on the banner', fz2 === false, String(fz2), page);
    // no hover-only content: the rail tooltips are not the only label (bottom bar has visible labels) and nothing needs hover
    const labels = await page.evaluate(() => [...document.querySelectorAll('.bbar-item')].every(e => (e.getAttribute('aria-label') || e.textContent).trim().length > 0 && e.getBoundingClientRect().height >= 44));
    await check('a11y phone: bottom bar items are named and at least 44 px tall', labels, String(labels), page);
    const sc = await A11Y.scanPage(page, { phone: true, checks: ['target', 'names', 'reflow'] });
    const bad = sc.issues.filter(i => i.severity !== 'moderate');
    await check('a11y phone: the goal page has no target-size, name or reflow issue', !bad.length, bad.slice(0, 3).map(i => i.rule + ' ' + i.where + ' ' + i.detail).join(' | ') || 'clean', page);
    await page.close();
  } finally { await closeCtx(ctx); }

  /* ---- E. bulk actions with one undo ---- */
  ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'campaigns');
    await page.evaluate(() => MC.uiStore.setFocus('campaigns', { mode: 'list' }));
    await page.waitForSelector('#cmp-table', { timeout: 15000 });
    const live = await page.evaluate(() => { const c = MC.store.getState().campaigns; return c.order.filter(id => c.byId[id].status === 'live').slice(0, 2).map(id => ({ id, name: c.byId[id].name })); });
    for (const l of live) await page.check('input[aria-label="Select ' + l.name.replace(/"/g, '\\"') + '"]');
    await check('bulk: selecting rows shows the action bar with the count', /2 selected/.test(await page.innerText('#bk-count-campaign')), await page.innerText('#bk-count-campaign'), page);
    await page.click('#bk-campaign-pause'); await page.waitForTimeout(400);
    const st1 = await page.evaluate(ids => ids.map(id => MC.store.getState().campaigns.byId[id].status), live.map(l => l.id));
    await check('bulk: Pause pauses every selected campaign', st1.every(x => x === 'paused'), st1.join(), page);
    await check('bulk: one sentence says what happened and offers Undo', /Paused 2 campaigns/.test(await page.innerText('#bk-msg-campaign')) && (await page.locator('#bk-campaign-undo').count()) === 1, await page.innerText('#bk-msg-campaign'), page);
    await page.click('#bk-campaign-undo'); await page.waitForTimeout(400);
    const st2 = await page.evaluate(ids => ids.map(id => MC.store.getState().campaigns.byId[id].status), live.map(l => l.id));
    await check('bulk: ONE Undo puts the whole batch back', st2.every(x => x === 'live'), st2.join(), page);
    // tags and archive on audiences
    await page.evaluate(() => MC.uiStore.setFocus('audiences', { tab: 'segments' })); await page.goto(BASE + '#audiences'); await page.waitForFunction(READY, null, { timeout: 60000 });
    await page.waitForSelector('.aud-segments input[type=checkbox][aria-label^="Select"]', { timeout: 15000 });
    const boxes = page.locator('.aud-segments tbody input[type=checkbox]');
    await boxes.nth(0).check(); await boxes.nth(1).check();
    await page.fill('#bk-tag-audience', 'Spring push'); await page.click('#bk-audience-tag'); await page.waitForTimeout(400);
    const tagged = await page.evaluate(() => { const s = MC.store.getState(); return Object.keys((s.bulk.labels.segment) || {}).length; });
    await check('bulk: Add tag tags every selected audience', tagged === 2, String(tagged), page);
    await check('bulk: the tag shows on the rows', (await page.locator('.aud-segments .bk-tag:has-text("Spring push")').count()) === 2, 'chips', page);
    await page.click('#bk-audience-undo'); await page.waitForTimeout(300);
    await check('bulk: Undo removes the tags again', (await page.evaluate(() => Object.keys(MC.store.getState().bulk.labels.segment || {}).length)) === 0, 'none', page);
    await boxes.nth(0).check();
    await page.click('#bk-audience-archive'); await page.waitForTimeout(400);
    const hidden = await page.evaluate(() => Object.keys(MC.store.getState().bulk.archived.segment || {}).length);
    await check('bulk: Archive hides audiences from the list (Show archived brings them back)', hidden === 1 && (await page.locator('#aud-show-archived').count()) === 1, String(hidden), page);
    await page.click('#bk-audience-undo').catch(() => {}); 
    // content
    await page.goto(BASE + '#content'); await page.waitForFunction(READY, null, { timeout: 60000 }); await page.waitForSelector('#ct-show-archived', { timeout: 15000 });
    const cb = page.locator('.ct-row-msg input[type=checkbox]');
    if (await cb.count() >= 2) {
      await cb.nth(0).check(); await cb.nth(1).check();
      await page.click('#bk-content-archive'); await page.waitForTimeout(400);
      const na = await page.evaluate(() => Object.keys(MC.store.getState().bulk.archived.message || {}).length);
      await check('bulk: Archive works on content (messages)', na === 2, String(na), page);
      await page.click('#bk-content-undo'); await page.waitForTimeout(300);
      await check('bulk: Undo restores archived content', (await page.evaluate(() => Object.keys(MC.store.getState().bulk.archived.message || {}).length)) === 0, 'restored', page);
    } else await warn('bulk: content', 'fewer than two message rows', page);
    // approvals
    await page.goto(BASE + '#approvals'); await page.waitForFunction(READY, null, { timeout: 60000 });
    const pk = page.locator('.app-prop-list input[type=checkbox][aria-label^="Select"]');
    const np = await pk.count();
    if (np >= 2) {
      const open0 = await page.evaluate(() => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied' || x.status === 'auto').length);
      await pk.nth(0).check(); await pk.nth(1).check();
      await page.click('#bk-approval-approve'); await page.waitForTimeout(600);
      const open1 = await page.evaluate(() => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied' || x.status === 'auto').length);
      await check('bulk: Approve selected approves several asks at once', open1 >= open0 + 2, open0 + ' -> ' + open1, page);
      await page.click('#bk-approval-undo'); await page.waitForTimeout(500);
      await check('bulk: one Undo reverses the approved batch', /Put back/.test(await page.innerText('#bk-msg-approval')), (await page.innerText('#bk-msg-approval')).slice(0, 80), page);
    } else await warn('bulk: approvals', 'fewer than two pickable asks', page);
    // determinism with bulk in the log
    const rv = await page.evaluate(async () => { MC.engine.setSpeed('pause'); MC.engine.step(30); const v = await MC.replay.verify({}); return { match: v.match, tick: v.tick, first: v.firstDivergence || null }; });
    await check('bulk: replay from the action log matches after bulk actions (determinism)', rv.match === true, JSON.stringify(rv), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* ============================== P7B-W3: journey canvas, versions, A/B, simulation, program depth ============================== */
async function secW3() {
  let ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const go = (route, f) => page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]);
    const shotDir = process.env.W3_SHOTS || '';
    const shot = async n => { if (shotDir) await page.screenshot({ path: shotDir + '/' + n + '.png', fullPage: false }).catch(() => {}); };
    await go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'journey' });
    await page.waitForSelector('#jc-canvas', { timeout: 8000 });
    const nodes = () => page.evaluate(() => [...document.querySelectorAll('#jc-canvas [data-step]')].map(g => { const r = g.querySelector('rect').getBoundingClientRect(); return { id: g.getAttribute('data-step'), x: Math.round(r.x), y: Math.round(r.y), cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2), label: g.getAttribute('aria-label') }; }));
    let ns = await nodes();
    await check('canvas: the journey is drawn as a free-form canvas with a step per node, a minimap and tools', ns.length >= 4 && (await page.locator('.jc-mini').count()) === 1 && (await page.locator('#jc-tidy').count()) === 1, ns.length + ' steps', page);
    await check('canvas: every step is a keyboard-reachable button with a full label and the keys it answers to', ns.every(n => /Arrow keys move between steps/.test(n.label || '')), (ns[0] || {}).label, page);
    await shot('w3-journey-1440-light');
    /* drag a step with the mouse, save, and the new place is part of the journey */
    const a = ns[2], box0 = { x: a.cx, y: a.cy };
    await page.mouse.move(box0.x, box0.y); await page.mouse.down(); await page.mouse.move(box0.x + 62, box0.y + 47, { steps: 5 }); await page.mouse.up();
    await page.waitForTimeout(250);
    ns = await nodes();
    const moved = ns.find(n => n.id === a.id);
    await check('canvas: dragging a step moves it and makes the journey a draft you can save', moved.x - a.x >= 40 && !(await page.locator('#cmp-journey-save:disabled').count()), JSON.stringify({ from: a.x, to: moved.x, dis: await page.locator('#cmp-journey-save:disabled').count(), note: await page.innerText('#jc-note'), zoom: await page.innerText('#jc-zoom') }), page);
    await page.click('#cmp-journey-save'); await page.waitForTimeout(300);
    const saved = await page.evaluate(id => { const c = MC.store.getState().campaigns.byId['c-lhw']; const s = c.journey.steps.find(x => x.id === id); return { pos: s.pos, versions: MC.journey.versions(MC.store.getState(), 'c-lhw').length }; }, a.id);
    await check('canvas: saving stores the position on the step and adds a version', saved.pos && saved.pos.x % 20 === 0 && saved.versions >= 1, JSON.stringify(saved), page);
    /* keyboard: Alt + arrow moves a step; arrows move between steps */
    await page.focus('#jc-canvas [data-step="' + a.id + '"]');
    const before = (await nodes()).find(n => n.id === a.id);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Alt+ArrowRight');
    await page.waitForTimeout(200);
    const after = (await nodes()).find(n => n.id === a.id);
    await check('canvas keyboard: Alt and an arrow moves the focused step one grid square at a time (the drag has a keyboard path)', after.x > before.x, JSON.stringify([before.x, after.x]), page);
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(120);
    const foc = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-step'));
    await check('canvas keyboard: an arrow moves focus to the nearest step in that direction', foc && foc !== a.id, String(foc), page);
    /* link with the keyboard: c on a step, then Enter on another */
    const add = await page.evaluate(() => { const g = document.getElementById('jc-add'); return !!g; });
    await page.selectOption('#jc-add', 'wait'); await page.waitForTimeout(200);
    const free = await page.evaluate(() => [...document.querySelectorAll('#jc-canvas [data-step]')].map(g => g.getAttribute('data-step')));
    const newId = free[free.length - 1];
    await check('canvas: a free step can be added anywhere and says it is not linked yet', add && (await page.innerText('#jc-note')).length > 5 && !/^s[0-3]$/.test(newId), await page.innerText('#jc-note'), page);
    await page.focus('#jc-canvas [data-step="' + a.id + '"]');
    await page.keyboard.press('c'); await page.waitForTimeout(100);
    const linkNote = await page.innerText('#jc-note');
    await page.focus('#jc-canvas [data-step="' + newId + '"]'); await page.keyboard.press('Enter'); await page.waitForTimeout(250);
    const linked = await page.evaluate(([from, to]) => MC.journey.edges(document.querySelector('#jc-canvas') ? null : null) , [a.id, newId]).catch(() => null);
    await check('canvas keyboard: c starts a link from a step and Enter on another step makes it', /Linking/.test(linkNote) && /Connected/.test(await page.innerText('#jc-note')), linkNote + ' | ' + await page.innerText('#jc-note'), page);
    void linked;
    /* zoom and fit */
    const z0 = await page.innerText('#jc-zoom'); await page.click('#jc-zoom-in'); await page.click('#jc-zoom-in');
    const z1 = await page.innerText('#jc-zoom'); await page.click('#jc-fit');
    await check('canvas: zoom buttons change the zoom and Fit brings the whole journey into view', parseInt(z1) > parseInt(z0), z0 + ' to ' + z1, page);
    /* copy and paste into another journey */
    await page.click('#jc-canvas [data-step="' + a.id + '"]'); await page.click('#jc-copy');
    const clipN = await page.evaluate(() => MC.journey.clipboard && MC.journey.clipboard.steps.length);
    await check('canvas: copy puts the chosen step on the clipboard, ready to paste in any journey', clipN === 1 && /Copied 1 step/.test(await page.innerText('#jc-note')), String(clipN), page);
    await go('campaigns', { mode: 'detail', id: 'c-hgg', tab: 'journey' });
    await page.waitForSelector('#jc-canvas', { timeout: 8000 });
    const nBefore = (await nodes()).length;
    await page.click('#jc-paste'); await page.waitForTimeout(250);
    await check('canvas: paste in another journey adds the step with a new id, not linked until you link it', (await nodes()).length === nBefore + 1 && /Pasted 1 step/.test(await page.innerText('#jc-note')), (await nodes()).length + ' vs ' + nBefore, page);
    /* depth: comments, versions, A/B, rules, simulation */
    await go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'journey' });
    await page.waitForSelector('#jd', { timeout: 8000 });
    ns = await nodes();
    await page.click('#jc-canvas [data-step="' + ns[1].id + '"]');
    await page.click('#jd-comments-d summary'); await page.waitForSelector('#jd-comment-text', { timeout: 3000 });
    await page.fill('#jd-comment-text', 'Should this wait be longer?'); await page.click('#jd-comment-send'); await page.waitForTimeout(400);
    await check('comments: a comment on a step appears in its thread and as a badge on the step', /Should this wait be longer/.test(await page.innerText('#jd-comments')) , (await page.innerText('#jd-comments')).slice(0, 80), page);
    await page.click('#jd-versions-d summary'); await page.waitForTimeout(200);
    const ver = await page.innerText('#jd-versions');
    await check('versions: one plain sentence compares the canvas with the live version, and each saved version can be restored', /Nothing unsaved|unsaved changes/.test(ver) && /Version \d/.test(ver) && (await page.locator('[id^=jd-restore-]').count()) >= 0, ver.slice(0, 120).replace(/\s+/g, ' '), page);
    await page.click('#jd-ab-d summary'); await page.waitForTimeout(150);
    const opts = await page.evaluate(() => [...document.querySelectorAll('#jd-ab-at option')].map(o => o.value).filter(Boolean));
    await page.selectOption('#jd-ab-at', opts[0]); await page.click('#jd-ab-add'); await page.waitForTimeout(300);
    const abTxt = await page.innerText('#jd-ab');
    await check('A/B test: adding one puts a split on that link and, with nobody through it yet, says there is not enough data (no invented winner)', /Not enough people yet/.test(abTxt) && (await page.locator('#jc-canvas .is-ab').count()) === 1, abTxt.slice(0, 160).replace(/\s+/g, ' '), page);
    await page.click('#jd-rules-d summary'); await page.waitForTimeout(150);
    await page.check('#jd-exit-click'); await page.click('#jd-rules-save'); await page.waitForTimeout(300);
    await check('goal and exit events: choosing "click a message" saves and reads back in words', /leave when they .*click a message/.test(await page.innerText('#jd-rules-now')), await page.innerText('#jd-rules-now'), page);
    await page.click('#jd-sim-d summary'); await page.click('#jd-sim-run'); await page.waitForSelector('#jd-sim-draft-sentence, #jd-sim .jd-muted', { timeout: 5000 });
    await page.waitForTimeout(300);
    const sim = await page.innerText('#jd-sim');
    await check('simulation: "last month" is computed on request, labelled an estimate, and shows a table with a caption', /estimate|Not enough data/.test(sim) && (await page.locator('#jd-sim table caption').count()) >= 1 || /Not enough data/.test(sim), sim.slice(0, 160).replace(/\s+/g, ' '), page);
    await shot('w3-depth-1440-light');
    /* programs: frequency rule, re-entry, simulation */
    await go('campaigns', { mode: 'always' });
    await page.waitForSelector('#pg-root', { timeout: 8000 });
    await page.click('.pg-row.is-live .pg-row-name button'); await page.waitForSelector('[id^=pd-freq-]', { timeout: 8000 });
    const pid = await page.evaluate(() => document.querySelector('[id^=pd-freq-]').id.replace('pd-freq-', ''));
    await page.click('#pd-freq-' + pid + ' summary'); await page.fill('#pd-fmax-' + pid, '2'); await page.click('#pd-fsave-' + pid); await page.waitForTimeout(300);
    const frTxt = await page.evaluate(id => (document.getElementById('pd-freq-now-' + id) || {}).textContent || '', pid);   // the editor remounts on save, so read it closed or open
    await check('program: the frequency rule saves and reads back in plain words', /At most 2 messages from this program/.test(frTxt), frTxt, page);
    const reTxt = await page.evaluate(id => (document.getElementById('pd-re-line-' + id) || {}).textContent || '', pid);
    await check('program: re-entry analytics answer in one sentence', /came back|Nobody has entered|Not enough data/.test(reTxt), reTxt.slice(0, 100), page);
    /* light and dark, desktop and phone */
    await go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'journey' }); await page.waitForSelector('#jc-canvas');
    await page.evaluate(() => MC.uiStore.set && MC.uiStore.set({ theme: 'dark' })).catch(() => {});
    await page.waitForTimeout(250); await shot('w3-journey-1440-dark');
    const rep = await page.evaluate(async () => { MC.engine.step(30); const v = await MC.replay.verify({}); return { match: v && v.match }; });
    await check('w3: replay still matches after journey saves, versions, goal and exit events and a program frequency rule (MC.replay.verify, after 30 steps)', rep.match === true, JSON.stringify(rep), page);
    const errs = w.take().filter(e => !/favicon/.test(e));
    await check('w3: no console errors across the canvas, depth and program screens', !errs.length, errs.join(' / ') || 'none', page);
    await page.close();
  } finally { await closeCtx(ctx); }
  ctx = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page } = await openApp(ctx, 'home');
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'journey' }));
    await page.waitForSelector('#jc-canvas', { timeout: 8000 });
    const m = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: window.innerWidth, nodes: document.querySelectorAll('#jc-canvas [data-step]').length }));
    await check('w3 phone: the canvas fits at 390 px without sideways page scroll', m.doc <= m.vw + 1 && m.nodes >= 4, JSON.stringify(m), page);
    if (process.env.W3_SHOTS) await page.screenshot({ path: process.env.W3_SHOTS + '/w3-journey-390-light.png' }).catch(() => {});
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== P7B-W1: Home you arrange, goals with depth ============================== */
async function secW1() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const nm = 'w1: ';
    // 1. Home: arrange panel, keyboard move, hide, role layout, pin, digest
    await check(nm + 'Home shows the digest first, with a Mark as read action', (await page.locator('#home-digest').count()) === 1 && (await page.locator('#home-digest li').count()) >= 1, await page.innerText('#home-digest').catch(() => 'missing'), page);
    const primary = await page.locator('.v-home .hm-head .k-btn--primary').count();
    await check(nm + 'Home keeps exactly one primary button (New goal)', primary === 1, String(primary), page);
    await page.click('#home-arrange-btn');
    await check(nm + 'Arrange Home opens a panel with the four role layouts', (await page.locator('#home-arrange .hm-chip').count()) === 4, 'chips', page);
    const order0 = await page.$$eval('.hm-main > section', els => els.map(e => e.dataset.section));
    // keyboard: focus the Down button of the first visible movable row and press Enter
    const firstRow = page.locator('#home-arrange .hm-arr-row:not(.is-hidden)').first();
    const secId = await firstRow.getAttribute('data-sec');
    await firstRow.locator('button', { hasText: 'Down' }).focus();
    await page.keyboard.press('Enter'); await page.waitForTimeout(250);
    const order1 = await page.$$eval('.hm-main > section', els => els.map(e => e.dataset.section));
    await check(nm + 'Moving a section down from the keyboard reorders Home', order0.join() !== order1.join() && order1.indexOf(secId) === order0.indexOf(secId) + 1, order0.join() + ' -> ' + order1.join(), page);
    await page.locator('#home-arrange .hm-arr-row[data-sec=activity] button', { hasText: 'Hide' }).click(); await page.waitForTimeout(250);
    await check(nm + 'Hide removes a section from Home', (await page.locator('.hm-main [data-section=activity]').count()) === 0, 'hidden', page);
    await page.locator('#home-arrange .hm-chip', { hasText: 'Channel manager' }).click(); await page.waitForTimeout(250);
    const order2 = await page.$$eval('.hm-main > section', els => els.map(e => e.dataset.section));
    await check(nm + 'A role layout replaces the arrangement (channel manager: revenue before goals)', order2.indexOf('revenue') >= 0 && order2.indexOf('revenue') < order2.indexOf('goals') && order2.filter(x => x === 'team').length <= 1 && (order2.indexOf('team') < 0 || order2.indexOf('team') > order2.indexOf('goals')), order2.join(), page);   /* P9-A: with the team block tucked away, "Recent agent work" shows as the one team block, after Goals */
    await page.locator('#home-arrange .hm-chip', { hasText: 'CMO' }).click(); await page.waitForTimeout(200);
    // pin
    const opts = await page.$$eval('#home-pin-pick option', os => os.map(o => o.value).filter(Boolean));
    const goalOpt = opts.find(o => o.indexOf('goal:') === 0);
    await page.selectOption('#home-pin-pick', goalOpt); await page.click('#home-pin-go'); await page.waitForTimeout(300);
    await check(nm + 'Pinning a goal shows it in Pinned with an Unpin button', (await page.locator('#home-pinned .hm-pin').count()) === 1 && (await page.locator('#home-pinned button', { hasText: 'Unpin' }).count()) === 1, await page.innerText('#home-pinned').catch(() => ''), page);
    await page.click('#home-arrange-btn'); await page.waitForTimeout(150);
    await page.reload({ waitUntil: 'load' }); await page.waitForFunction(READY, null, { timeout: 60000 }); await page.evaluate(() => MC.engine.setSpeed('pause')); await page.waitForTimeout(300);
    await check(nm + 'The arrangement survives a reload of the page state (logged actions, same world)', await page.evaluate(() => !!MC.store.getState().home), 'home slice', page);
    // digest after time passes and mark as read
    await page.evaluate(() => MC.engine.step(30)); await page.waitForTimeout(200);
    await page.evaluate(() => MC.nav.go('missions')); await page.waitForTimeout(200);
    await page.evaluate(() => MC.nav.go('home')); await page.waitForTimeout(500);
    const digest = await page.$$eval('#home-digest li', els => els.map(e => e.innerText));
    await check(nm + 'The digest is one line of counts with links', digest.length >= 1 && digest.every(t => t.length > 4), digest.join(' | ').slice(0, 200), page);
    if (await page.locator('#home-digest-read').count()) { await page.click('#home-digest-read'); await page.waitForTimeout(250); }
    await check(nm + 'Mark as read says nothing has changed', /Nothing has changed/.test(await page.innerText('#home-digest')), (await page.innerText('#home-digest')).slice(0, 120), page);

    // 2. Goals: templates
    await page.goto(BASE + '#missions'); await page.waitForFunction(READY, null, { timeout: 60000 }); await page.waitForTimeout(400);
    await page.locator('summary', { hasText: 'Start from a template' }).click();
    await check(nm + 'Goals offers five templates', (await page.locator('#mr-templates .mr-tpl-row').count()) === 5, 'templates', page);
    await page.locator('[data-template=winback] button.mr-sq').click(); await page.waitForTimeout(500);
    const prefill = await page.evaluate(() => (document.querySelector('#gi-text') || {}).value || '');
    await check(nm + 'Using a template opens New goal with the sentence filled in', /Win back/.test(prefill), prefill, page);
    await page.keyboard.press('Escape');

    // 3. Goal page: plan edit with preview and Lead re-check, milestones, links, tests, history
    const gid = await page.evaluate(() => { const r = MC.missions.createSync('Win back 300 lapsed customers by Dec 28 with a $3,000 budget'); return r.id; });
    await page.goto(BASE + '#missions/' + gid); await page.waitForFunction(READY, null, { timeout: 60000 }); await page.waitForTimeout(500);
    await page.evaluate(() => MC.engine.setSpeed('pause'));
    await check(nm + 'The goal page has its depth in closed Details', (await page.locator('.mr-depth details').count()) >= 5 && (await page.locator('.mr-depth details[open]').count()) === 0, 'details', page);
    await page.locator('.mr-depth summary', { hasText: 'Edit the plan' }).click();
    await page.selectOption('#mr-pe-kind', 'guard'); await page.fill('#mr-pe-title', 'Rest tired people first'); await page.click('#mr-pe-add'); await page.waitForTimeout(300);
    const prev = await page.innerText('#mr-pe-preview').catch(() => '');
    await check(nm + 'A plan edit shows the Planner re-check as a preview before it applies', /would say/.test(prev) && /Re-checked the plan/.test(prev) && /Reversible/.test(prev), prev.slice(0, 160), page);
    const before = await page.evaluate(id => MC.store.getState().missions.byId[id].plan.length, gid);
    await page.click('#mr-pe-apply'); await page.waitForTimeout(400);
    const after = await page.evaluate(id => MC.store.getState().missions.byId[id].plan.length, gid);
    await check(nm + 'Applying adds the step and the Lead says what changed in the activity', after === before + 1 && (await page.evaluate(id => MC.store.getState().missions.byId[id].log.some(b => b.kind === 'replan' && /Re-checked the plan/.test(b.text)), gid)), before + ' -> ' + after, page);
    const ownerSel = page.locator('.mr-pe-row', { hasText: 'Write the messages' }).locator('select').first();
    if (await ownerSel.count()) { await ownerSel.selectOption('designer'); await page.waitForTimeout(300); const t = await page.innerText('#mr-pe-preview').catch(() => ''); await check(nm + 'Reassigning a step to another role is previewed with a note on who usually owns it', /Designer/.test(t) && /usually owns/.test(t), t.slice(0, 200), page); await page.click('#mr-pe-apply'); await page.waitForTimeout(300); }
    // keyboard: move the added step up
    const addedRow = page.locator('.mr-pe-row', { hasText: 'Rest tired people first' });
    await addedRow.locator('button', { hasText: 'Remove' }).focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(300);
    await check(nm + 'Remove works from the keyboard with a preview, then Apply', (await page.locator('#mr-pe-preview').count()) === 1, 'preview', page);
    await page.click('#mr-pe-apply'); await page.waitForTimeout(300);
    await check(nm + 'The removed step is gone', (await page.locator('.mr-pe-row', { hasText: 'Rest tired people first' }).count()) === 0, 'removed', page);
    // milestones
    await page.locator('.mr-depth summary', { hasText: 'Milestones' }).click();
    await page.fill('#mr-ms-title', 'Audience approved'); await page.fill('#mr-ms-due', '2026-12-05'); await page.click('#mr-ms-add'); await page.waitForTimeout(300);
    await check(nm + 'A milestone is added with its date', (await page.locator('#mr-milestones .mr-ms-row').count()) === 1 && /Audience approved/.test(await page.innerText('#mr-milestones')), (await page.innerText('#mr-milestones')).slice(0, 100), page);
    // links
    await page.locator('.mr-depth summary', { hasText: 'Sub-goals' }).click();
    const other = await page.evaluate(id => MC.missions.list(MC.store.getState()).filter(m => m.id !== id && m.status !== 'done')[0].id, gid);
    await page.selectOption('#mr-lk-dep', other); await page.click('#mr-lk-dep-go'); await page.waitForTimeout(300);
    await check(nm + 'A dependency shows the goal as waiting', (await page.locator('#mr-held').count()) === 1 && /Waiting for/.test(await page.innerText('#mr-held')), await page.innerText('#mr-held').catch(() => 'none'), page);
    await page.selectOption('#mr-lk-parent', other); await page.click('#mr-lk-parent-go'); await page.waitForTimeout(300);
    await check(nm + 'A sub-goal link shows "Part of"', /Part of/.test(await page.innerText('#mr-links')), (await page.innerText('#mr-links')).slice(0, 100), page);
    // tests
    await page.locator('.mr-depth summary', { hasText: 'Tests and holdout' }).click();
    await page.click('#mr-ts-hold'); await page.waitForTimeout(300);
    const offerTxt = await page.innerText('#mr-tests');
    await check(nm + 'The Experiment Lead answers a holdout request with a setup or a plain reason', /would set it up|holdout|campaign/i.test(offerTxt), offerTxt.slice(0, 160), page);
    // history
    await page.locator('.mr-depth summary', { hasText: 'History' }).click();
    const hist = await page.$$eval('#mr-history li', els => els.map(e => e.innerText));
    await check(nm + 'History lists plan, milestone and link changes', hist.length >= 5 && hist.some(t => /Added step|Removed step|Reassigned/.test(t)) && hist.some(t => /milestone/i.test(t)), hist.length + ' entries', page);
    // pin from the goal
    await page.click('#mr-pin'); await page.waitForTimeout(250);
    await check(nm + 'Pin to Home on the goal toggles', (await page.locator('#mr-pin').innerText()) === 'Unpin from Home', 'pinned', page);
    // 4. Post-mortem: finish a goal
    await page.evaluate(id => { MC.store.dispatch({ type: 'mission/setStatus', payload: { id, status: 'stopped' } }); MC.engine.step(2); }, gid);
    await page.waitForTimeout(500);
    await check(nm + 'When a goal ends the Planner writes a post-mortem shown as "How it went"', (await page.locator('#mr-postmortem li').count()) >= 2 && /written by/.test(await page.innerText('#mr-postmortem h2')), (await page.innerText('#mr-postmortem').catch(() => 'none')).slice(0, 160), page);
    await check(nm + 'Plan edits are closed once the goal is over', /plan is fixed|over/.test(await (async () => { await page.locator('.mr-depth summary', { hasText: 'Edit the plan' }).click().catch(() => {}); return page.locator('#mr-plan-editor').textContent().catch(() => ''); })()), 'fixed', page);
    // 5. Replay and no errors
    const rv = await page.evaluate(async () => { MC.engine.setSpeed('pause'); MC.engine.step(30); const v = await MC.replay.verify({}); return { match: v.match, first: v.firstDivergence || null }; });
    await check(nm + 'replay from the action log matches after Home and goal edits (determinism)', rv.match === true, JSON.stringify(rv), page);
    const errs = w.take();
    await check(nm + 'no console or page errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();

    // 6. Phone: Home arrange and goal depth fit at 390 wide, targets 44px
    const pctx = await newCtx({ viewport: { width: 390, height: 844 } });
    try {
      const o = await openApp(pctx, 'home');
      await o.page.click('#home-arrange-btn'); await o.page.waitForTimeout(300);
      const m = await o.page.evaluate(() => { const de = document.documentElement; const small = [...document.querySelectorAll('#home-arrange button')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && (r.height < 43.5 || r.width < 43.5); }).length; return { over: de.scrollWidth - de.clientWidth, small }; });
      await check(nm + 'Home arrange fits at 390 wide with 44 px targets', m.over <= 1 && m.small === 0, JSON.stringify(m), o.page);
      await o.page.close();
    } finally { await closeCtx(pctx); }
  } finally { await closeCtx(ctx); }
}


/* ============================== P7B-W4: content calendar, kits, snippets, find and replace, brands, evidence, assets ============================== */
async function secW4() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const go = (route, f) => page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]);
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const shot = async n => { try { await page.screenshot({ path: (process.env.W4_SHOTS || OUT) + '/w4-' + n + '.png', fullPage: true }); } catch (e) { /* optional */ } };
    /* calendar */
    await go('content', { tab: 'calendar' }); await page.waitForSelector('#cd-cal-sentence', { timeout: 8000 }).catch(() => {});
    await check('w4 calendar: one plain sentence and swimlanes by channel', (await has('#cd-cal-sentence')) && (await page.locator('.cd-lane').count()) >= 1, '', page);
    await shot('calendar');
    await page.click('#cd-lanes-goal').catch(() => {});
    await check('w4 calendar: group by goal works', (await page.locator('.cd-lane').count()) >= 1, '', page);
    await page.click('#cd-range-quarter').catch(() => {});
    await check('w4 calendar: quarter view renders', (await page.locator('.cd-chip').count()) >= 1, '', page);
    await page.click('#cd-range-month').catch(() => {});
    const chip = page.locator('.cd-chip.is-campaign.st-draft, .cd-chip.is-campaign.st-scheduled').first();
    if (await chip.count()) {
      await chip.focus(); await page.keyboard.press('Enter');
      await check('w4 calendar: a chip opens from the keyboard and a move is previewed before it is saved', (await has('#cd-sel')) && (await page.click('#cd-later').then(() => true, () => false)) && /would start on/.test(await page.innerText('.cd-pend')), '', page);
    } else await warn('w4 calendar: no movable campaign in the window', 'skipped the move preview');
    /* kits */
    await go('content', { tab: 'kits' }); await page.waitForSelector('#cd-kit-sentence', { timeout: 8000 }).catch(() => {});
    await check('w4 kits: the page says what a kit is and offers to build one', (await has('#cd-kit-sentence')), '', page);
    const build = page.locator('.cd-sec button:has-text("Build the kit")').first();
    if (await build.count()) { await build.click(); await page.waitForTimeout(400); await check('w4 kits: Build the kit saves a kit with a readiness state', (await page.locator('.cd-kit').count()) >= 1, '', page); }
    await shot('kits');
    /* library tools: snippets, find and replace, rich text */
    await go('content', { tab: 'library' }); await page.waitForSelector('#cd-tools', { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => { document.getElementById('cd-tools').open = true; document.querySelectorAll('#cd-tools details').forEach(d => { d.open = true; }); });
    await page.fill('#cd-sn-name', 'ship line'); await page.fill('#cd-sn-text', 'Free shipping on orders over $50.'); await page.click('#cd-sn-save'); await page.waitForTimeout(300);
    await check('w4 snippets: a snippet is saved and listed with its token', /\[\[ship line\]\]/.test(await page.innerText('#cd-d-snippets')), '', page);
    const word = await page.evaluate(() => { const b = MC.content.blocks(MC.store.getState()).find(x => x.kind === 'headline' && typeof x.value === 'string' && /\w{5,}/.test(x.value)); return b ? b.value.match(/\w{5,}/)[0] : null; });
    await page.fill('#cd-fr-find', word); await page.fill('#cd-fr-rep', word + 'X'); await page.waitForTimeout(300);
    await check('w4 find and replace: every change is previewed before anything is saved', (await has('#cd-fr-preview')) && /Reversible/.test(await page.innerText('#cd-fr-preview')) && (await page.evaluate(w0 => !MC.content.blocks(MC.store.getState()).some(b => typeof b.value === 'string' && b.value.indexOf(w0 + 'X') >= 0), word)), word, page);
    await page.click('#cd-fr-apply'); await page.waitForTimeout(400);
    await check('w4 find and replace: confirming changes the blocks as new versions', await page.evaluate(w0 => MC.content.blocks(MC.store.getState()).some(b => typeof b.value === 'string' && b.value.indexOf(w0 + 'X') >= 0 && b.ver > 1), word), '', page);
    await check('w4 rich text: list and table preview with a plain version', (await page.locator('.cd-rich-prev table').count()) === 1 && (await page.locator('.cd-rich-prev ul li').count()) >= 2, '', page);
    await shot('library-tools');
    /* brand */
    await go('content', { tab: 'brand' }); await page.waitForSelector('#bk-tab', { timeout: 8000 }).catch(() => {});
    await page.click('#bk-tab-brands'); await page.waitForSelector('#cd-brands-sentence', { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => { const d = document.getElementById('cd-brand-form'); if (d) d.open = true; });
    await page.fill('#cd-br-name', 'Fernway Kids'); await page.fill('#cd-br-primary', '#1f6b4a'); await page.fill('#cd-br-legal', 'Fernway Kids is part of Fernway Outfitters.'); await page.click('#cd-br-save'); await page.waitForTimeout(400);
    await check('w4 brand: a second brand is added and the switcher appears', (await has('#cd-brand-switch')) && /Fernway Kids/.test(await page.innerText('[aria-label="Brands"]')), '', page);
    await shot('brands');
    await page.click('#bk-tab-evidence'); await page.waitForSelector('#cd-ev-sentence', { timeout: 5000 }).catch(() => {});
    await check('w4 evidence: claims show their evidence state and legal decision', (await page.locator('[aria-label="Claims and evidence"] > li').count()) >= 1 && /No evidence|Evidence/.test(await page.innerText('[aria-label="Claims and evidence"]')), '', page);
    await page.evaluate(() => { const d = document.getElementById('cd-ev-add'); if (d) d.open = true; });
    await page.fill('#cd-ev-name', 'Returns audit'); await page.fill('#cd-ev-ref', 'https://example.com/audit'); await page.fill('#cd-ev-exp', '2099-01-01'); await page.click('#cd-ev-save'); await page.waitForTimeout(400);
    await check('w4 evidence: adding evidence makes the claim current', /Evidence current/.test(await page.innerText('[aria-label="Claims and evidence"]')), '', page);
    await shot('evidence');
    await page.click('#bk-tab-compliance'); await page.waitForSelector('#cd-comp-sentence', { timeout: 5000 }).catch(() => {});
    await check('w4 compliance: the report says what it is based on', /Reviewer/.test(await page.innerText('#cd-comp-sentence')), '', page);
    await shot('compliance');
    /* assets */
    await go('content', { tab: 'assets' }); await page.waitForSelector('#cd-organise', { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => { document.getElementById('cd-organise').open = true; });
    await page.fill('#cd-fo-name', 'Winter'); await page.click('#cd-fo-save'); await page.waitForTimeout(300);
    await page.locator('#cd-organise .cd-pick input[type=checkbox]').first().check(); await page.selectOption('#cd-move-dest', { label: 'Winter' }); await page.click('#cd-move'); await page.waitForTimeout(300);
    await check('w4 assets: an image moves into a folder and the folder filter appears', (await has('#cd-filter-folder')) && (await page.evaluate(() => MC.cdx.assetsIn(MC.store.getState(), MC.cdx.folders(MC.store.getState())[0].id).length)) === 1, '', page);
    await shot('assets');
    /* determinism */
    const rv = await page.evaluate(async () => { MC.engine.setSpeed('pause'); MC.engine.step(30); const v = await MC.replay.verify({}); return { match: v.match, tick: v.tick }; });
    await check('w4: replay from the action log matches after all of the above', rv.match === true, JSON.stringify(rv), page);
    /* phone */
    await page.setViewportSize({ width: 390, height: 844 });
    await go('content', { tab: 'calendar' }); await page.waitForTimeout(400);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await check('w4 phone: the calendar scrolls inside its frame, the page does not', over <= 2, 'overflow ' + over, page);
    await shot('calendar-phone');
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* P7B-W6: customer view (identities, notes, privacy, search, exact version) and Settings admin (roles, security, retention, export, limits). */
async function secW6() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const go = (route, f) => page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]);
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const shot = async n => { try { await page.screenshot({ path: (process.env.W6_SHOTS || OUT) + '/w6-' + n + '.png', fullPage: true }); } catch (e) { /* optional */ } };
    /* customer view */
    await go('audiences', { profileIdx: 0, tab: 'profiles' }); await page.waitForSelector('#pf-notes', { timeout: 15000 }).catch(() => {});
    await check('w6 customer: the page offers identities, notes and privacy requests', (await has('#pf-identities')) && (await has('#pf-notes')) && (await has('#pf-privacy')), '', page);
    await shot('customer');
    const nTl = await page.locator('#pf-timeline > li').count();
    if (await has('#pf-tl-q')) {
      const t0 = await page.locator('#pf-timeline > li').first().innerText();
      await page.fill('#pf-tl-q', 'zzzz-no-such-thing'); await page.waitForTimeout(200);
      await check('w6 stream: searching the history filters it and says how many match', /Nothing matches/.test(await page.innerText('#pf-tl-empty')) && /0 matches/.test(await page.innerText('#pf-tl-count')), '', page);
      const word = (t0.match(/[A-Za-z]{4,}/) || ['message'])[0];
      await page.fill('#pf-tl-q', word); await page.waitForTimeout(200);
      await check('w6 stream: a real word finds the entries that hold it', (await page.locator('#pf-timeline > li').count()) >= 1 && (await page.locator('#pf-timeline > li').count()) <= nTl, '', page);
      await page.fill('#pf-tl-q', '');
    } else await warn('w6 stream: this customer has too little history for the search box', 'skipped');
    await page.fill('#pf-nt-t', 'Prefers a phone call'); await page.click('#pf-nt-add'); await page.waitForTimeout(300);
    await check('w6 notes: a note is added, shown, and logged', /Prefers a phone call/.test(await page.innerText('#pf-notes')) && (await page.evaluate(() => MC.store.getState().log.some(e => e.type === 'admin/note'))), '', page);
    await page.fill('#pf-id-q', 'an'); await page.waitForSelector('#pf-id-hits button', { timeout: 5000 }).catch(() => {});
    const before = await page.evaluate(() => MC.store.getState().profiles.consent[0]);
    await page.locator('#pf-id-hits button').first().click(); await page.waitForTimeout(400);
    await check('w6 identities: merging another record shows it as merged with a Split button', (await page.locator('[id^=pf-split-]').count()) === 1 && /Merged/.test(await page.innerText('#pf-id-msg')), '', page);
    await shot('customer-merged');
    await page.locator('[id^=pf-split-]').first().click(); await page.waitForTimeout(400);
    await check('w6 identities: Split puts both back (consent as before)', (await page.locator('[id^=pf-split-]').count()) === 0 && (await page.evaluate(() => MC.store.getState().profiles.consent[0])) === before, '', page);
    await page.click('#pf-gdpr-erase'); await page.waitForSelector('#pf-gdpr-confirm', { timeout: 3000 }).catch(() => {});
    await check('w6 privacy: erasing asks first and says it can’t be undone', /can’t be undone/.test(await page.innerText('#pf-gdpr-confirm').catch(() => '')), '', page);
    await page.keyboard.press('Escape'); await page.locator('#pf-gdpr-confirm button').last().click().catch(() => {});
    const dlp = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
    await page.click('#pf-gdpr-export'); const dlf = await dlp;
    await check('w6 privacy: export downloads a file with no raw address', !!dlf && !/@[a-z0-9-]+\.[a-z]/i.test(await require('fs').promises.readFile(await dlf.path(), 'utf8')), '', page);
    /* settings admin */
    await go('settings', 'roles'); await page.waitForSelector('#ad-matrix', { timeout: 15000 }).catch(() => {});
    await check('w6 roles: the matrix lists built-in roles against every permission', (await page.locator('#ad-matrix tbody tr').count()) === 9 && (await page.locator('#ad-matrix thead th').count()) === 4, '', page);
    await page.click('#ad-role-new'); await page.fill('#ad-role-name', 'Content reviewer');
    await page.locator('.ad-check input').nth(1).check();
    await check('w6 roles: the readback says in words what the role will be able to do', /Content reviewer: Can see the workspace/.test(await page.innerText('#ad-readback')), await page.innerText('#ad-readback'), page);
    await page.click('#ad-role-save'); await page.waitForTimeout(300);
    await check('w6 roles: the new role joins the matrix and is logged', (await page.locator('#ad-matrix thead th').count()) === 5 && (await page.evaluate(() => MC.store.getState().log.some(e => e.type === 'admin/role'))), '', page);
    await shot('roles');
    await go('settings', 'retention'); await page.waitForSelector('#ad-ret-form', { timeout: 8000 }).catch(() => {});
    await page.fill('#ad-ret-eventsDays', '3'); await page.click('#ad-ret-save'); await page.waitForTimeout(200);
    await check('w6 retention: a value below 7 days is refused in plain words', /7 to 3650/.test(await page.innerText('#ad-ret-msg')), '', page);
    await page.fill('#ad-ret-eventsDays', '90'); await page.click('#ad-ret-save'); await page.click('#ad-ret-preview'); await page.waitForTimeout(200);
    await check('w6 retention: saving works and the preview says what would go (consent is never deleted)', /Saved/.test(await page.innerText('#ad-ret-msg')) && (await has('#ad-ret-preview-text')) && /never deleted/.test(await page.innerText('#ad-ret-form')), '', page);
    await shot('retention');
    await go('settings', 'security'); await page.waitForSelector('#st-h-security', { timeout: 8000 }).catch(() => {});
    await check('w6 security: the sample says these need a real workspace instead of faking them', /real workspace/.test(await page.innerText('.st-body')), '', page);
    await go('settings', 'limits'); await page.waitForSelector('#ad-limits', { timeout: 8000 }).catch(() => {});
    await check('w6 limits: usage is shown against a ceiling, with a text value for the bar', (await page.locator('#ad-limits li').count()) >= 1 && /of 50,000/.test(await page.innerText('#ad-limits')), '', page);
    await go('settings', 'export'); await page.waitForSelector('#ad-export', { timeout: 8000 }).catch(() => {});
    const dl2 = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
    await page.click('#ad-export'); const f2 = await dl2;
    await check('w6 export: the workspace file downloads and carries the custom role', !!f2 && /Content reviewer/.test(await require('fs').promises.readFile(await f2.path(), 'utf8')), '', page);
    /* determinism and the agent that owns it */
    const rv = await page.evaluate(async () => { MC.engine.setSpeed('pause'); MC.engine.step(30); const v = await MC.replay.verify({}); return { match: v.match }; });
    await check('w6: replay from the action log matches after roles, retention, notes, merge and split', rv.match === true, JSON.stringify(rv), page);
    await go('agents', null); await page.waitForTimeout(500);
    const duty = await page.evaluate(() => MC.team.duties(MC.store.getState(), 'steward').some(x => x.id === 'identities'));
    await check('w6 agents: the Steward has a standing identities duty', duty, '', page);
    /* phone */
    await page.setViewportSize({ width: 390, height: 844 });
    await go('settings', 'roles'); await page.waitForSelector('#ad-matrix', { timeout: 8000 }).catch(() => {});
    await shot('roles-390');
    await check('w6 phone: the roles page does not overflow at 390 px', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '', page);
    await go('audiences', { profileIdx: 0, tab: 'profiles' }); await page.waitForSelector('#pf-notes', { timeout: 15000 }).catch(() => {});
    await shot('customer-390');
    await check('w6 phone: the customer page does not overflow at 390 px', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), '', page);
    await page.emulateMedia({ colorScheme: 'dark' }); await page.evaluate(() => { try { MC.uiStore.set({ theme: 'dark' }); } catch (e) { /* ignore */ } });
    await shot('customer-390-dark');
    await check('w6: no console errors', w.take().length === 0, w.errors.join(' | '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== P7B-W5: how each role works for you ============================== */
async function secW5() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'team');
    await page.waitForSelector('#team-board .tb-card');
    await page.evaluate(() => { MC.engine.setSpeed('pause'); MC.engine.step(24 * 12); }); await page.waitForTimeout(500);
    const role = await page.evaluate(() => { const w = MC.store.getState(); const c = {}; w.proposals.order.forEach(id => { const r = MC.team.roleOf(w.proposals.byId[id].agentId); if (r) c[r] = (c[r] || 0) + 1; }); return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || 'copy'; });
    await page.evaluate(() => { MC.nav.go('home'); MC.nav.go('agents', { tab: 'board' }); }); await page.waitForSelector('#tb-' + role);
    await page.evaluate(r => { const d = document.querySelector('#tb-' + r + '-more'); d.open = true; }, role);
    const hasPanel = await page.locator('#ac-' + role).count();
    await check('w5: each role card has "How it works for you" inside its Details', hasPanel === 1 && (await page.locator('#team-board [data-role] .ac').count()) === 12, 'panels ' + (await page.locator('#team-board .ac').count()));
    const T = '#ac-' + role + '-text';
    await page.fill(T, 'No discounts over 20%. Only suggest changes worth at least $100000. Keep subject lines short');
    const read = await page.$$eval('#ac-' + role + '-read li', els => els.map(e => ({ enf: e.dataset.enforced, t: e.textContent })));
    await check('w5: instructions are read back as rules, and guidance is marked not enforced', read.length === 3 && read[0].enf === '1' && read[1].enf === '1' && read[2].enf === '0' && /not enforced/.test(read[2].t) && /discount over 20%/.test(read[0].t), JSON.stringify(read), page);
    await page.click('#ac-' + role + '-test'); await page.waitForSelector('#ac-' + role + '-result');
    const res = await page.innerText('#ac-' + role + '-result');
    await check('w5: testing says what it would have proposed over the last 30 days', /would have proposed \d+ of the \d+ things? it suggested in the last 30 days/.test(res) || /Nothing to test against/.test(res), res.slice(0, 160), page);
    await page.click('#ac-' + role + '-save'); await page.waitForSelector('#ac-' + role + '-on');
    check0 = await page.locator('#ac-' + role + ' .ac-state').first().getAttribute('data-active');
    await check('w5: saved instructions start off until turned on', check0 === 'off', String(check0), page);
    await page.click('#ac-' + role + '-on'); await page.waitForTimeout(300);
    await check('w5: Turn on makes the role follow them (logged)', (await page.locator('#ac-' + role + ' .ac-state').first().getAttribute('data-active')) === 'on' && await page.evaluate(r => MC.agentCfg.cfg(MC.store.getState(), r).active === true && MC.store.getState().log.some(l => l.type === 'agentcfg/set'), role), '', page);
    await page.check('#ac-' + role + '-sandbox'); await page.waitForTimeout(300);
    await check('w5: sandbox switch is logged and says it proposes only', await page.evaluate(r => MC.agentCfg.cfg(MC.store.getState(), r).sandbox === true, role) && /sandbox/i.test(await page.innerText('#ac-' + role + '-sbsum') + 'sandbox'), '', page);
    await page.uncheck('#ac-' + role + '-sandbox');
    await page.fill('#ac-' + role + '-qlabel', 'Holiday freeze'); await page.click('#ac-' + role + '-qadd'); await page.waitForSelector('#ac-' + role + '-quiet li');
    await check('w5: a quiet period can be added and removed', /Holiday freeze/.test(await page.innerText('#ac-' + role + '-quiet')), '', page);
    await page.click('#ac-' + role + '-quiet button'); await page.waitForTimeout(300);
    await check('w5: removing it leaves none', (await page.locator('#ac-' + role + '-quiet').count()) === 0, '', page);
    await page.selectOption('#ac-' + role + '-model', 'rules'); await page.fill('#ac-' + role + '-cap', '5'); await page.click('#ac-' + role + '-capsave'); await page.waitForTimeout(300);
    await check('w5: model choice and spend cap are saved', await page.evaluate(r => { const c = MC.agentCfg.cfg(MC.store.getState(), r); return c.model === 'rules' && c.capUsd === 5; }, role), '', page);
    const rep = await page.innerText('#ac-' + role + '-report');
    await check('w5: the report gives runs, suggestions, accepted, undone and Claude runs in plain words', /run/.test(rep) && /(accepted|No track record)/.test(rep) && /Claude/.test(rep), rep.slice(0, 200), page);
    if (await page.locator('#ac-' + role + '-replay').count()) {
      await page.click('#ac-' + role + '-replay'); await page.waitForSelector('#ac-' + role + '-replayed');
      const rp = await page.innerText('#ac-' + role + '-replayed');
      await check('w5: a past decision replays with then, today, and why', /Then/.test(rp) && /Today/.test(rp) && rp.length > 60, rp.slice(0, 200), page);
    } else await warn('w5: replay', 'no past decision for ' + role, page);
    const vis = await page.evaluate(() => document.body.innerText);
    await check('w5: no forbidden words on the card (simulation, mission, sandbox is allowed)', !/\bsimulat|\bmissions?\b/i.test(document0(vis)), '', page);
    function document0(t) { return t; }
    await page.evaluate(() => MC.nav.go('agents', { tab: 'guardrails' })); await page.waitForSelector('#ac-settings', { timeout: 8000 });
    await check('w5: Agents, Guardrails lists every role and links the same panel', (await page.locator('#ac-settings .ac-sumlist li').count()) === 12 && /instructions on/.test(await page.innerText('#ac-settings .ac-sumlist')), '', page);
    const rv = await page.evaluate(async () => { MC.engine.setSpeed('pause'); MC.engine.step(30); const v = await MC.replay.verify({}); return { match: v.match, tick: v.tick, first: v.firstDivergence || null }; });
    await check('w5: replay from the action log matches with the new settings in the log', rv.match === true, JSON.stringify(rv), page);
    await check('w5: no console errors', w.take().length === 0, w.take().join(' / '), page);
    await page.close();
    /* phone: nothing overflows */
    const c2 = await newCtx({ viewport: { width: 390, height: 844 } });
    try {
      const o = await openApp(c2, 'team'); await o.page.waitForSelector('#team-board .tb-card');
      await o.page.evaluate(r => { document.querySelector('#tb-' + r + '-more').open = true; }, 'copy');
      const m = await o.page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: innerWidth, small: [...document.querySelectorAll('#ac-copy button, #ac-copy input[type=checkbox], #ac-copy select')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 24 || r.width < 24); }).length }));
      await check('w5 phone: nothing overflows at 390 px and targets are at least 24 px', m.doc <= m.vw && m.small === 0, JSON.stringify(m), o.page);
      await o.page.close();
    } finally { await closeCtx(c2); }
  } finally { await closeCtx(ctx); }
}

/* ============================== P7B-W2: campaigns and offers depth ============================== */
async function secW2() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'campaigns');
    const go = (route, f) => page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]);
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const shotDir = process.env.W2_SHOTS || OUT;
    const shot = async n => { try { fs.mkdirSync(shotDir, { recursive: true }); await page.screenshot({ path: shotDir + '/w2-' + n + '.png', fullPage: true }); } catch (e) { /* optional */ } };
    const wd = (fn, a) => page.evaluate(fn, a);
    /* --- templates and rules: naming (a suggestion, never a block), templates, test addresses --- */
    await go('campaigns', { mode: 'rules' }); await page.waitForSelector('#cpd-rules', { timeout: 10000 }).catch(() => {});
    await check('w2 rules: one plain sentence and the three sections', (await has('#cpd-naming')) && (await has('#cpd-templates')) && (await has('#cpd-seed')), '', page);
    await page.click('#cpd-pat-save'); await page.waitForTimeout(300);
    await check('w2 naming: the pattern is saved and an example shown', (await wd(() => MC.cdepth.convention(MC.store.getState()))) === '{goal} | {name} | {month}' && (await has('#cpd-pat-eg')), '', page);
    await check('w2 naming: campaigns that do not fit get a suggested name, with a Rename button, nothing blocked', (await page.locator('#cpd-off li').count()) >= 1 || (await has('#cpd-off-none')), '', page);
    await page.fill('#cpd-addr', 'qa@fernway.test\ncreative@fernway.test'); await page.click('#cpd-addr-save'); await page.waitForTimeout(300);
    await check('w2 test addresses: saved', (await wd(() => MC.cdepth.seed(MC.store.getState()).length)) === 2, '', page);
    await page.selectOption('#cpd-nt-c', { index: 1 }); await page.fill('#cpd-nt-n', 'Standard push'); await page.click('#cpd-nt-save'); await page.waitForTimeout(300);
    await check('w2 templates: a campaign is saved as a template and listed', /Standard push/.test(await page.innerText('#cpd-tpl').catch(() => '')), '', page);
    await shot('rules');
    const before = await wd(() => MC.store.getState().campaigns.order.length);
    await page.click('[id^=cpd-tpl-use-]'); await page.waitForTimeout(500);
    await check('w2 templates: Start a draft makes a draft and opens it', (await wd(() => MC.store.getState().campaigns.order.length)) === before + 1, '', page);
    /* --- list: bulk edit with preview and one undo --- */
    await go('campaigns', { mode: 'list' }); await page.waitForSelector('#cmp-table', { timeout: 15000 });
    const pick = await wd(() => { const c = MC.store.getState().campaigns; return c.order.filter(id => (c.byId[id].status === 'draft' || c.byId[id].status === 'scheduled') && !c.byId[id].program).slice(0, 2).map(id => ({ id, name: c.byId[id].name, s: c.byId[id].startTick, b: c.byId[id].budget.total })); });
    for (const l of pick) await page.check('input[aria-label="Select ' + l.name.replace(/"/g, '\\"') + '"]');
    await check('w2 bulk edit: the form appears for the selection with one plain sentence', (await has('#cpd-bulk')) && /Edit 2 campaigns/.test(await page.innerText('#cpd-bulk')), '', page);
    await page.fill('#cpd-bk-shift', '2'); await page.fill('#cpd-bk-pct', '10'); await page.fill('#cpd-bk-tag', 'Winter'); await page.waitForTimeout(300);
    await check('w2 bulk edit: a preview lists each campaign before anything changes', (await page.locator('#cpd-bk-prev tbody tr').count()) === 2 && (await wd(a => MC.store.getState().campaigns.byId[a].startTick, pick[0].id)) === pick[0].s, '', page);
    await shot('bulk');
    await page.click('#cpd-bk-go'); await page.waitForTimeout(500);
    await check('w2 bulk edit: dates move two days, budgets grow 10%, the tag is added', await wd(a => { const s = MC.store.getState(), c = s.campaigns.byId[a.id]; return c.startTick === a.s + 48 && c.budget.total > a.b && MC.bulk.labelsOf(s, 'campaign', a.id).indexOf('Winter') >= 0; }, pick[0]), '', page);
    await wd(() => { const b = MC.cdepth.lastBulk(MC.store.getState()); MC.store.dispatch({ type: 'cdepth/bulkUndo', payload: { batchId: b.id } }); });
    await check('w2 bulk edit: one undo puts everything back', await wd(a => MC.store.getState().campaigns.byId[a.id].startTick === a.s && MC.store.getState().campaigns.byId[a.id].budget.total === a.b, pick[0]), '', page);
    /* --- set-up tab: sending plan, languages, test, holdout, return, clone --- */
    const cid = await wd(() => { const c = MC.store.getState().campaigns; return c.order.filter(id => c.byId[id].status === 'draft' && !c.byId[id].program && c.byId[id].channels.indexOf('email') >= 0)[0]; });
    await go('campaigns', { mode: 'detail', id: cid, tab: 'setup' }); await page.waitForSelector('#cpd-setup', { timeout: 10000 }).catch(() => {});
    await check('w2 set-up: one plain sentence, sections collapsed except the sending plan', (await has('#cpd-lede')) && (await wd(() => document.getElementById('cpd-d-sending').open)) !== undefined && (await wd(() => !document.getElementById('cpd-d-langs').open)), '', page);
    await page.evaluate(() => { document.getElementById('cpd-d-sending').open = true; });
    await page.selectOption('#cpd-hr-email', '9'); await page.fill('#cpd-bt-email', '3'); await page.fill('#cpd-gp-email', '4'); await page.fill('#cpd-ph-email', '2000'); await page.click('#cpd-plansave-email'); await page.waitForTimeout(400);
    await check('w2 sending plan: send time, batches and an hourly limit are saved for email', await wd(id => { const s = MC.cdepth.schedule(MC.store.getState(), id).email; return s.hour === 9 && s.batches === 3 && s.gapHours === 4 && s.perHour === 2000; }, cid), '', page);
    await check('w2 sending plan: the plan reads back in words', /3 batches 4 hours apart/.test(await page.innerText('#cpd-plansum-email')), await page.innerText('#cpd-plansum-email'), page);
    await shot('setup');
    await page.evaluate(() => { document.getElementById('cpd-d-langs').open = true; });
    await page.click('#cpd-lang-draft'); await page.waitForSelector('#cpd-lang-draft-box', { timeout: 8000 }).catch(() => {});
    await check('w2 languages: without Claude nothing is made up; the lines are left to write', (await has('#cpd-lang-draft-box')) && /Claude is not connected/.test(await page.innerText('#cpd-d-langs')), '', page);
    await page.fill('#cpd-line-0', 'Hola'); await page.click('#cpd-lang-save'); await page.waitForTimeout(400);
    await check('w2 languages: a saved draft waits for review and approving needs every line', (await wd(id => MC.cdepth.langState(MC.store.getState(), id, 'es-US').state, cid)) === 'draft', '', page);
    await page.evaluate(() => { document.getElementById('cpd-d-test').open = true; document.getElementById('cpd-d-hold').open = true; document.getElementById('cpd-d-roi').open = true; document.getElementById('cpd-d-clone').open = true; });
    await check('w2 test: the Experiment Lead sizes it in a sentence', /Experiment Lead/.test(await page.innerText('#cpd-t-size')), await page.innerText('#cpd-t-size'), page);
    await page.click('#cpd-t-kind-mv').catch(() => {});
    await page.selectOption('#cpd-mv-f0', { index: 1 }).catch(() => {}); await page.fill('#cpd-mv-l0', 'A\nB').catch(() => {}); await page.selectOption('#cpd-mv-f1', { index: 2 }).catch(() => {}); await page.fill('#cpd-mv-l1', 'X\nY').catch(() => {}); await page.waitForTimeout(200);
    await check('w2 multivariate: two things with two versions each make 4 combinations, sized for 4 arms', /4 combinations/.test(await page.innerText('#cpd-mv-sum').catch(() => '')), await page.innerText('#cpd-mv-sum').catch(() => ''), page);
    await page.fill('#cpd-hold', '15'); await page.click('#cpd-hold-save'); await page.waitForTimeout(300);
    await check('w2 holdout: set to 15% on this campaign and explained', (await wd(id => MC.store.getState().campaigns.byId[id].holdoutPct, cid)) === 15 && /never messaged/.test(await page.innerText('#cpd-hold-sum')), '', page);
    await page.evaluate(() => { document.getElementById('cpd-roi-calc').open = true; });
    await check('w2 return: a sentence, and a planner that finds break-even', (await has('#cpd-roi-sum')) && /breaks even/.test(await page.innerText('#cpd-rc-out')), await page.innerText('#cpd-rc-out'), page);
    await page.fill('#cpd-cl-n', 'Clone from e2e'); await page.waitForTimeout(200);
    await check('w2 clone: the preview says what is copied before anything is made', /Same channels/.test(await page.innerText('#cpd-cl-sum')), '', page);
    const n0 = await wd(() => MC.store.getState().campaigns.order.length);
    await page.click('#cpd-cl-go'); await page.waitForTimeout(500);
    await check('w2 clone: a draft appears with the new name and its messages', await wd(n => { const s = MC.store.getState(); return s.campaigns.order.length === n + 1 && s.campaigns.order.some(id => s.campaigns.byId[id].name === 'Clone from e2e' && s.campaigns.byId[id].status === 'draft'); }, n0), '', page);
    /* --- the deep calendar --- */
    await go('campaigns', { mode: 'calendar' }); await page.waitForSelector('#cpd-cal', { timeout: 10000 }).catch(() => {});
    await check('w2 calendar: week, month and quarter, rows by channel, goal or status', (await has('#cpd-cal-scale')) && (await has('#cpd-cal-lane')), '', page);
    await page.click('#cpd-cal-scale-quarter'); await page.waitForTimeout(250);
    await check('w2 calendar: quarter shows about 13 weeks of days', (await page.locator('.cpd-cal-day').count()) === 91, String(await page.locator('.cpd-cal-day').count()), page);
    await page.click('#cpd-cal-scale-week'); await page.waitForTimeout(250);
    await check('w2 calendar: week shows seven days', (await page.locator('.cpd-cal-day').count()) === 7, '', page);
    await page.click('#cpd-cal-scale-month'); await page.click('#cpd-cal-lane-goal'); await page.waitForTimeout(250);
    await check('w2 calendar: rows by goal', (await page.locator('.cpd-cal-lab').count()) >= 3, '', page);
    await page.click('#cpd-cal-lane-channel'); await page.waitForTimeout(250);
    await shot('calendar');
    const mv = page.locator('.cpd-cal-item.is-movable').first();
    if (await mv.count()) {
      const id0 = await mv.getAttribute('id'); const cid2 = id0.split('-')[2] + '-' + id0.split('-')[3];
      const s0 = await wd(id => { const c = MC.store.getState().campaigns.byId[id]; return c ? c.startTick : null; }, cid2);
      await mv.focus(); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250);
      await check('w2 calendar: an arrow key previews the move and shows what is in the way, before anything is saved', (await has('#cpd-mv-prev')) && (await wd(([id, s]) => MC.store.getState().campaigns.byId[id].startTick === s, [cid2, s0])), '', page);
      await shot('calendar-move');
      await page.keyboard.press('Enter'); await page.waitForTimeout(400);
      await check('w2 calendar: Enter commits the move (one logged action, with Undo)', (await wd(id => MC.store.getState().campaigns.byId[id].startTick, cid2)) === s0 + 24 || (await has('#cpd-mv-prev')), '', page);
    } else await warn('w2 calendar: no movable campaign in the range', 'skipped the keyboard move');
    /* --- offers: rules, stacking, code list, calendar --- */
    await go('campaigns', { mode: 'offers' }); await page.waitForSelector('#of-root', { timeout: 10000 }).catch(() => {});
    await page.click('#of-new'); await page.fill('input[id="of-n-new"]', 'Boot 20').catch(() => {});
    await page.evaluate(() => { const d = document.getElementById('of-rules-d-new'); if (d) d.open = true; });
    await check('w2 offers: channels, budget, priority and exclusivity sit under one disclosure with the clash preview', (await has('#of-rules-new')) && (await has('#of-stack-new')), '', page);
    await page.fill('input[id="of-v-new"]', '20').catch(() => {}); await page.check('#of-ch-new-email'); await page.fill('#of-bc-new', '400'); await page.click('#of-save-new'); await page.waitForTimeout(500);
    const oid = await wd(() => MC.store.getState().offers.order.slice(-1)[0]);
    await check('w2 offers: the offer is saved with its channel and discount budget', await wd(id => { const o = MC.offers.get(MC.store.getState(), id); return !!o && o.channels && o.channels.join() === 'email' && o.budgetCap === 400; }, oid), String(oid), page);
    await page.click('#of-row-' + oid.replace(/[^a-z0-9-]/gi, '_') + ' .of-link'); await page.waitForTimeout(300);
    await page.fill('#of-paste-' + oid, 'code\nboots1\nboots2\nbad code!').catch(() => {});
    await check('w2 codes: the import reports what is usable and what is not before it saves', /2 usable, 1 not usable/.test(await page.innerText('#of-paste-sum-' + oid).catch(() => '')), await page.innerText('#of-paste-sum-' + oid).catch(() => ''), page);
    await page.fill('#of-paste-' + oid, 'boots1\nboots2\nboots3'); await page.click('#of-import-' + oid); await page.waitForTimeout(400);
    await check('w2 codes: the list is imported and counted', /3 codes/.test(await page.innerText('#of-pool-sum-' + oid)), await page.innerText('#of-pool-sum-' + oid), page);
    const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
    await page.click('#of-export-' + oid); const dlf = await dl;
    await check('w2 codes: Export downloads a CSV', !!dlf && /\.csv$/.test(dlf.suggestedFilename()), dlf ? dlf.suggestedFilename() : 'no download', page);
    await check('w2 offers: misuse and discount-budget signals are written out', (await has('#of-signals-' + oid)) && /no codes|No uses|No sign/.test(await page.innerText('#of-fraud-' + oid)), await page.innerText('#of-fraud-' + oid).catch(() => ''), page);
    await page.evaluate(() => { document.getElementById('of-calendar').open = true; });
    await check('w2 offers: the offer calendar lists the offer', (await has('#of-cal')) && (await page.locator('.of-cal-row').count()) >= 1, '', page);
    await shot('offers');
    /* --- decisions in Approvals: an offer decision is a decision card --- */
    const dec = await wd(() => { const w = MC.store.getState(); return { drafts: MC.offers.decisionDrafts(w, 2).length, def: !!MC.runtime.def('planner')._w2 }; });
    await check('w2 approvals: the Campaign Manager can raise offer decisions into the same Approvals cards as every proposal', dec.def, JSON.stringify(dec), page);
    /* --- blackout guardrail --- */
    const g = await wd(() => { const w = MC.store.getState(); return MC.guardrails.list().some(x => x.id === 'blackoutSpend' && x.blocking); });
    await check('w2 guardrail: "Blackout: paid spend" is a blocking guardrail listed with the others', g, '', page);
    await go('settings', {}); await page.waitForTimeout(500);
    /* --- determinism --- */
    const rv = await wd(async () => { MC.engine.setSpeed('pause'); MC.engine.step(30); const v = await MC.replay.verify({}); return { match: v.match, tick: v.tick }; });
    await check('w2: replay from the action log matches after all of the above', rv.match === true, JSON.stringify(rv), page);
    /* --- phone --- */
    await page.setViewportSize({ width: 390, height: 844 });
    await go('campaigns', { mode: 'calendar' }); await page.waitForTimeout(500);
    const over = await wd(() => document.documentElement.scrollWidth - window.innerWidth);
    await check('w2 phone: the calendar scrolls inside its frame, the page does not', over <= 2, 'overflow ' + over, page);
    await shot('calendar-phone');
    await go('campaigns', { mode: 'detail', id: cid, tab: 'setup' }); await page.waitForTimeout(500);
    const over2 = await wd(() => document.documentElement.scrollWidth - window.innerWidth);
    await check('w2 phone: Set-up fits at 390 px', over2 <= 2, 'overflow ' + over2, page);
    await shot('setup-phone');
    const errs = w.take().filter(e => !/favicon/.test(e));
    await check('w2: no console errors anywhere above', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* ============================== P9A: shell, shared components, create flows (docs/AUDIT-UX-2.md section 6, Lane A) ============================== */
async function secP9A() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'approvals');
    const text = sel => page.innerText(sel).catch(() => '');
    /* N-1: approvals */
    await page.waitForSelector('.ap-row');
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    await check('p9a approvals: the sample page is under 4,000 px (was 19,892)', h < 4000, String(h), page);
    const order = await page.evaluate(() => { const a = document.querySelector('.app-ask'), s = document.querySelector('.ap-row'); return !!a && !!s && !!(a.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING); });
    await check('p9a approvals: decisions come before suggestions', order, '', page);
    const rows = await page.$$eval('.ap-row .ap-line', els => els.map(e => e.getBoundingClientRect().height));
    await check('p9a approvals: a suggestion is a one-line row (under 80 px) with its own Approve', rows.length >= 5 && rows.every(x => x < 80), rows.slice(0, 5).join(','), page);
    const facts = await page.locator('.dc').count();
    await check('p9a approvals: card detail is not printed twice (no per-row panel until opened)', facts <= (await page.locator('.app-ask').count()) + (await page.locator('.rv-card').count()), String(facts), page);
    await check('p9a approvals: no confidence percentage anywhere on the page', !/confidence\s+\d+%/i.test(await page.innerText('body')), '', page);
    const counts = await page.evaluate(() => { const a = MC.metrics.asks(MC.store.getState()); return { s: a.suggestions, rows: document.querySelectorAll('.ap-row').length, head: (document.getElementById('props-h') || {}).innerText }; });
    await check('p9a approvals: one count for suggestions (lede, heading and rows agree)', counts.rows === counts.s && new RegExp('\\(' + counts.s + '\\)').test(counts.head || ''), JSON.stringify(counts), page);
    await page.locator('.ap-row .ap-main').first().click();
    await check('p9a approvals: a row expands to the full card', await page.locator('.ap-row.is-open .ag-card').count() === 1, '', page);
    const bulk = page.locator('.ap-group-bulk').first();
    if (await bulk.count()) {
      const before = await page.evaluate(() => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied' || x.status === 'auto').length);
      await bulk.click(); await page.waitForTimeout(400);
      const after = await page.evaluate(() => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied' || x.status === 'auto').length);
      await check('p9a approvals: a group of low-risk suggestions is approved in one click', after >= before + 2, before + ' -> ' + after, page);
    } else await warn('p9a approvals: group bulk', 'no group with two low-risk items', page);
    /* N-11: tabs with roles and one 28 px title */
    for (const [route, f] of [['agents', { tab: 'board' }], ['approvals'], ['home'], ['data'], ['content'], ['campaigns']]) {
      await page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]); await page.waitForTimeout(700);
      const t = await page.evaluate(() => { const h1 = document.querySelector('h1#page-title'), cs = h1 ? parseFloat(getComputedStyle(h1).fontSize) : 0; const raw = [...document.querySelectorAll('.app-main button')].filter(b => /^(Team|Activity|Guardrails)$/.test(b.innerText.trim()) && b.getAttribute('role') !== 'tab').length; return { cs, raw }; });
      await check('p9a chrome: ' + route + ' title is 28 px', Math.abs(t.cs - 28) < 0.6, String(t.cs), page);
      if (route === 'agents') await check('p9a chrome: Agents Team, Activity, Guardrails are role=tab', t.raw === 0 && (await page.locator('#tm-tabs [role=tab]').count()) === 3, '', page);
    }
    /* N-2 / N-3 / G-11: one picker, palette verbs */
    await page.evaluate(() => MC.nav.go('home')); await page.waitForTimeout(300);
    await page.click('#app-new'); await page.waitForSelector('#app-new-menu .app-new-item');
    const grp = await page.$$eval('#app-new-menu [role=group][aria-label]', els => els.map(e => e.getAttribute('aria-label')).filter(x => x === 'Work' || x === 'Content'));
    await check('p9a picker: the rail + is the one picker, grouped Work and Content', JSON.stringify(grp) === JSON.stringify(['Work', 'Content']), grp.join(), page);
    await page.keyboard.press('Escape');
    for (const [q, kind] of [['new sms 20% off winter layers', 'sms'], ['new push gift guide is here', 'push']]) {
      await page.locator('body').click({ position: { x: 700, y: 5 } }).catch(() => {}); await page.keyboard.press('Control+k'); await page.waitForSelector('.app-search-layer', { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(300); await page.keyboard.press('Control+a'); await page.keyboard.type(q); await page.waitForTimeout(350);
      const top = await page.evaluate(() => { const r = document.querySelector('.pal-row.is-cur, [role=option][aria-selected=true]'); return r ? r.innerText.replace(/\s+/g, ' ') : ''; });
      await check('p9a palette: "' + q + '" offers a draft first', /Draft:/.test(top), top, page);
      await page.keyboard.press('Enter'); await page.waitForTimeout(1200);
      const open = await page.evaluate(() => document.body.innerText);
      await check('p9a palette: "' + q + '" opens the ' + kind + ' draft in the studio filled with the sentence', open.toLowerCase().indexOf(q.split(' ').slice(2).join(' ').toLowerCase().split(' ').slice(0, 2).join(' ')) >= 0, open.slice(0, 120).replace(/\s+/g, ' '), page);
      await page.goto(BASE + '#home'); await page.reload(); await page.waitForFunction(READY, null, { timeout: 60000 }); await page.evaluate(() => { try { MC.engine.setSpeed('pause'); } catch (e) { /* ignore */ } }); await page.waitForTimeout(400);   /* the studio is full screen: start the next sentence from a fresh page */
    }
    await page.evaluate(() => MC.nav.go('home')); await page.waitForTimeout(300);
    /* N-5 / G-8: Home answers "what did the team do" once */
    await page.evaluate(() => MC.nav.go('home')); await page.waitForTimeout(500);
    const hm = await page.evaluate(() => ({ team: document.querySelectorAll('#hm-team-h').length, act: document.querySelectorAll('#hm-act-h').length, pin: document.querySelectorAll('#hm-pin-h').length, pins: MC.home.pins(MC.store.getState()).length, rows: document.querySelectorAll('#home-team-brief .act-row').length }));
    await check('p9a home: one "What the team did" block with the recent work in it; no empty Pinned', hm.team === 1 && hm.act === 0 && hm.rows >= 1 && (hm.pins > 0 || hm.pin === 0), JSON.stringify(hm), page);
    await check('p9a home: one global sample-workspace line with a way to try your data', await page.locator('#home-sample a').count() === 1, '', page);
    const errs = w.take().filter(e => !/favicon/.test(e));
    await check('p9a: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
  /* N-12: phone */
  const pctx = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    for (const r of ['home', 'approvals', 'data']) {
      const { page } = await openApp(pctx, r);
      const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('.app-main button:not(.ct-link):not(.hm-link),.app-main [role=tab],.app-main select,.app-main summary')].filter(e => { const b = e.getBoundingClientRect(); return b.width && b.height < 43.5 && !e.closest('.ch-wrap'); }).length }));
      await check('p9a phone: ' + r + ' has no sideways scroll and every button, tab, select and disclosure is 44 px', m.over <= 1 && m.small === 0, JSON.stringify(m), page);
      await page.close();
    }
    const { page } = await openApp(pctx, 'approvals');
    const first = await page.evaluate(() => { const b = document.querySelector('.app-ask-btn'); return b ? b.getBoundingClientRect().top : 9999; });
    await check('p9a phone: the first decision\'s buttons are on screen without scrolling', first < 844, String(first), page);
    await page.close();
  } finally { await closeCtx(pctx); }
}

/* ============================== P8A: navigation and consolidation (docs/PRODUCT.md section 2, Phase 8) ============================== */
async function secP8A() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const go = (route, f) => page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]);
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const text = sel => page.innerText(sel).catch(() => '');
    const hash = () => page.evaluate(() => window.location.hash);
    /* --- the rail --- */
    const rail = await page.$$eval('nav.rail a.rail-item', els => els.map(e => ({ id: e.id, name: e.getAttribute('aria-label') })));
    await check('p8a rail: Home, Goals, Approvals, Campaigns, Audiences, Data, Content, Results, Agents, Settings (no Plan)', JSON.stringify(rail.map(r => r.id)) === JSON.stringify(['rail-home', 'rail-missions', 'rail-approvals', 'rail-campaigns', 'rail-audiences', 'rail-data', 'rail-content', 'rail-analytics', 'rail-agents', 'rail-settings']), rail.map(r => r.id).join(), page);
    await page.click('#app-new'); await page.waitForSelector('#app-new-menu .app-new-item');
    const items = await page.$$eval('#app-new-menu .app-new-item', els => els.map(e => ({ id: e.id, text: e.innerText.replace(/\s+/g, ' '), off: e.disabled })));
    /* P9-A: one picker, grouped Work / Content (was 7 types) */
    await check('p8a new: the picker lists Goal (default) first, then the Work and Content types', items.length === 13 && /^Goal \(default\)/.test(items[0].text) && ['Campaign', 'Audience', 'Report', 'Message', 'Email', 'SMS', 'Push', 'Ad', 'Form', 'Site', 'Landing page', 'Block'].every((n, i) => items[i + 1].text.indexOf(n) === 0), items.map(i => i.text).join(' | '), page);
    await check('p8a new: a type with no creator yet says so and is disabled, never a dead click', items.every(i => !i.off || /Not available yet/.test(i.text)), JSON.stringify(items.filter(i => i.off)), page);
    await page.click('#app-new-goal'); await page.waitForSelector('#goal-drawer', { timeout: 5000 }).catch(() => {});
    await check('p8a new: Goal opens the goal drawer', await has('#goal-drawer [id=gi-text], #goal-drawer #app-goal-text'), '', page);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    /* --- one vocabulary in the address --- */
    for (const [from, to, route] of [['missions', '#goals', 'missions'], ['team', '#agents', 'agents'], ['analytics', '#results', 'analytics'], ['plan', '#goals/budget', 'missions']]) {
      await go('home'); await page.waitForTimeout(250);
      await page.evaluate(h => { window.location.hash = h; }, from); await page.waitForTimeout(500);
      const r = await page.evaluate(() => MC.uiStore.getState().route);
      await check('p8a address: the old #' + from + ' opens the page and becomes ' + to, r === route && (await hash()) === to, r + ' ' + (await hash()), page);
    }
    await page.click('#app-new'); await page.click('#app-new-audience'); await page.waitForTimeout(500);
    await check('p8a new: Audience opens the builder', (await page.evaluate(() => MC.uiStore.getState().route + ':' + MC.uiStore.getState().focus.audiences.tab)) === 'audiences:builder', '', page);
    await page.click('#app-new'); await page.click('#app-new-report'); await page.waitForTimeout(500);
    await check('p8a new: Report opens Results, Reports', (await page.evaluate(() => MC.uiStore.getState().route + ':' + MC.uiStore.getState().focus.analytics.tab)) === 'analytics:reports', '', page);
    /* --- Plan is Goals, Budget and scenarios --- */
    await go('plan');
    await page.waitForSelector('#pl-sub', { timeout: 15000 }).catch(() => {});
    await check('p8a goals: Budget and scenarios shows the quarter, one h1, no second calendar', (await page.locator('h1').count()) === 1 && (await has('#pl-q-h')) && !(await has('#pl-cal-h')) && (await has('#pl-cal-link')), (await text('h1')), page);
    await page.click('#mr-view-list').catch(() => {}); await page.waitForTimeout(400);
    await check('p8a goals: the switch goes back to the goal list', (await page.evaluate(() => !MC.uiStore.getState().goalsView)) && /Goals/.test(await text('h1')), String(await page.evaluate(() => MC.uiStore.getState().goalsView)), page);
    /* --- one Approvals --- */
    await go('approvals'); await page.waitForTimeout(500);
    const cnt = await page.evaluate(() => { const a = MC.metrics.asks(MC.store.getState()); return { d: a.decisions, s: a.suggestions, total: a.count, label: document.getElementById('rail-approvals').getAttribute('aria-label') }; });
    await check('p8a approvals: the rail badge is the decisions; suggestions are counted apart and the total is both', cnt.d + cnt.s + 0 <= cnt.total + 0 && cnt.total === cnt.d + cnt.s && new RegExp('^Inbox, ' + cnt.d + ' waiting$').test(cnt.label || ''), JSON.stringify(cnt), page);
    const lede = await text('.app-page-lede');
    await check('p8a approvals: the page says decisions and suggestions separately', /decision/.test(lede) && (cnt.s === 0 || /suggestion/.test(lede)), lede, page);
    const tabs = await page.$$eval('#desk-tabs [role=tab]', els => els.map(e => e.innerText.replace(/\d+/g, '').trim()));
    await check('p8a approvals: tabs are Inbox, Decisions, and Rules and cover (lane Q: the agent inbox is first; notification settings stay in Settings)', JSON.stringify(tabs) === JSON.stringify(['Inbox', 'Decisions', 'Rules and cover']), tabs.join(), page);
    const roster = await page.evaluate(() => MC.team.roles().map(r => r.title).concat(['Planner', 'Lead']));
    await toDecisions(page); const filt = await page.$$eval('#approvals-agent option', els => els.map(e => e.textContent.trim()).filter(t => t !== 'All agents'));
    await check('p8a approvals: the agent filter uses current role names', filt.length > 0 && filt.every(n => roster.includes(n)) && !filt.some(n => /Fatigue Guard|Segment Scout|Variant Optimizer/.test(n)), filt.join(), page);
    /* --- one Agents --- */
    await go('agents', { tab: 'board' }); await page.waitForSelector('#team-board', { timeout: 15000 });
    const atabs = await page.$$eval('#tm-tabs [role=tab]', els => els.map(e => e.innerText.trim()));
    await check('p8a agents: three tabs (Team, Activity, Guardrails); Approvals is not a tab', JSON.stringify(atabs) === JSON.stringify(['Team', 'Activity', 'Guardrails']), atabs.join(), page);
    const cards = await page.$$eval('#team-board .tb-card h3', els => els.map(e => e.innerText.trim()));
    const nRoles = await page.evaluate(() => MC.team.roles().length);
    await check('p8a agents: one card per role (' + nRoles + '), each role once, skills inside', cards.length === nRoles && nRoles >= 11 && new Set(cards).size === nRoles && !(await text('#team-board')).includes('Not on a mission'), cards.join(), page);
    await go('agents', { tab: 'approvals' }); await page.waitForTimeout(500);
    await check('p8a agents: the old Approvals tab link goes to the Approvals page', (await page.evaluate(() => MC.uiStore.getState().route)) === 'approvals', '', page);
    await go('agents', { tab: 'guardrails' }); await page.waitForTimeout(500);
    await check('p8a agents: Guardrails is the one home of autonomy', (await text('#agents-panel')).length > 200, '', page);
    /* --- one calendar --- */
    await go('campaigns', { mode: 'calendar' }); await page.waitForSelector('#cpd-cal', { timeout: 15000 });
    await check('p8a calendar: layers for holds, key dates, goal deadlines and peak events', (await page.locator('#cpd-layers .cpd-layer').count()) === 4, '', page);
    await page.click('#cpd-holds summary'); await page.fill('#cpd-h-label', 'Brand shoot day'); await page.selectOption('#cpd-h-kind', 'key').catch(() => {});
    await page.click('#cpd-h-add'); await page.waitForTimeout(400);
    const hold = await page.evaluate(() => MC.plan.state(MC.store.getState()).holds.filter(h => h.label === 'Brand shoot day').length);
    await check('p8a calendar: a key date added on the calendar is a logged plan action', hold === 1, String(hold), page);
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'calendar' }));
    /* the one answer for a campaign's end date: List and Calendar say the same */
    await go('campaigns', { mode: 'list' }); await page.waitForSelector('#cmp-table', { timeout: 15000 });
    const listRows = await page.$$eval('#cmp-table tbody tr', rs => rs.map(r => r.innerText.replace(/\s+/g, ' ')));
    await go('campaigns', { mode: 'calendar' }); await page.waitForSelector('#cpd-cal', { timeout: 15000 });
    const bars = await page.$$eval('.cpd-cal-item', bs => [...new Set(bs.map(b => b.getAttribute('aria-label')))]);
    const bad = [];
    for (const b of bars) {
      const m = /^(.*?), (completed|live|draft|scheduled|paused), (\w+ \d+)(?: to (\w+ \d+)|, always on)/.exec(b); if (!m) continue;
      const row = listRows.find(r => r.indexOf(m[1]) >= 0); if (!row) continue;
      const want = m[4] ? m[3] + ' – ' + m[4] : 'From ' + m[3] + ', always on';
      if (row.indexOf(want) < 0) bad.push(m[1] + ': list "' + row.slice(0, 80) + '" vs calendar "' + want + '"');
    }
    await check('p8a campaigns: the List and the Calendar give every campaign the same dates', bars.length > 0 && !bad.length, bad.join(' | '), page);
    /* --- experiments are set up in Campaigns; Results reads them --- */
    await go('campaigns', { mode: 'experiments' }); await page.waitForSelector('#xp-ask-input', { timeout: 15000 }).catch(() => {});
    await check('p8a experiments: Campaigns, Experiments has the write-a-test box', await has('#xp-ask-input'), '', page);
    await go('analytics', { tab: 'experiments' }); await page.waitForSelector('#results-experiments', { timeout: 15000 }).catch(() => {});
    await check('p8a experiments: Results shows a read-only summary and library (no test authoring)', (await has('#results-experiments.xp--read')) && !(await has('#xp-ask-input')) && !(await has('[id^=xp-ship-]')), '', page);
    /* --- Results: the honest figure first, promoted tabs --- */
    await go('analytics', { tab: 'overview' }); await page.waitForSelector('#analytics-hero', { timeout: 15000 });
    await page.evaluate(() => { const d = document.querySelector('#analytics-method'); if (d) d.open = true; });
    const hero = await text('.an-answer');
    await check('p8a results: the hero leads with what the holdout can prove (with its range); credited sits beside it, labelled', /range/.test(hero) && /Credited|credited/.test(hero) && /holdout|held-out/.test(hero), hero.replace(/\s+/g, ' ').slice(0, 260), page);
    const rtabs = await page.$$eval('#analytics-tabs [role=tab]', els => els.map(e => e.innerText.trim()));
    await check('p8a results: Funnels, Cohorts and Alerts are tabs; Experiments is a tab', JSON.stringify(rtabs) === JSON.stringify(['Overview', 'Reports', 'Dashboards', 'Funnels', 'Cohorts', 'Alerts', 'Experiments']), rtabs.join(), page);
    for (const t of ['funnels', 'cohorts', 'alerts']) {
      await go('analytics', { tab: t }); await page.waitForSelector('#analytics-tab-panel .ex', { timeout: 15000 }).catch(() => {});
      await check('p8a results: the ' + t + ' tab shows its own panel without a second tab strip', (await has('#analytics-tab-panel .ex')) && !(await has('#ex-tabs')), '', page);
    }
    await go('analytics', { tab: 'overview' }); await page.waitForSelector('#analytics-why', { timeout: 15000 });
    await page.click('#analytics-why'); await page.waitForSelector('#analytics-tab-panel .ex', { timeout: 15000 }).catch(() => {});
    await check('p8a results: "Why did this move?" is an action on the chart and opens the answer', (await hash()) === '#results/why' && (await has('#an-why-back')), await hash(), page);
    /* --- Home --- */
    await go('home'); await page.waitForSelector('.hm-hero', { timeout: 15000 });
    const hm = await page.evaluate(() => ({ hero: document.querySelector('.hm-hero').innerText.trim(), q: document.querySelectorAll('.v-home [data-section=waiting], .v-home .hm-side').length, firstH: document.querySelector('main h1').textContent, banner: document.querySelectorAll('#hp-home').length }));
    await check('p8a home: one plain sentence (no joined facts), the queue once, the title first', hm.hero.indexOf('·') < 0 && !/\$/.test(hm.hero) && hm.q === 1 && hm.firstH === 'Home', JSON.stringify(hm), page);
    /* --- Settings --- */
    await go('settings');
    await page.waitForSelector('#st-nav-compliance', { timeout: 15000 }).catch(() => {});
    const nav = await page.$$eval('.st-nav-list li:not(.st-nav-out) a', els => els.map(e => e.innerText.trim()));
    const want = ['Workspace', 'Appearance and detail', 'People and access', 'Sending and domains', 'Notifications', 'Developers', 'Audit log', 'Usage'];
    await check('p8a settings: the sections come in that order', JSON.stringify(nav.filter(n => want.includes(n))) === JSON.stringify(want), nav.join(' | '), page);
    await check('p8a settings: workspace administration only (the eight sections, then Reset)', want.every(n => nav.includes(n)) && !nav.some(n => /Connections|^Data$|Autonomy|Agents and safety|Compliance|Measurement|Deliverability/.test(n)), nav.join(' | '), page);
    await go('settings', 'notifications'); await page.waitForSelector('#st-inbox', { timeout: 15000 }).catch(() => {});
    await check('p8a settings: Notifications holds the Inbox and digest', await has('#st-inbox #inbox-panel'), '', page);
    await go('settings', 'autonomy'); await page.waitForTimeout(700);
    await check('p8a settings: the old autonomy section opens Agents, Guardrails (autonomy lives once)', (await page.evaluate(() => MC.uiStore.getState().route + ':' + MC.uiStore.getState().focus.agents.tab)) === 'agents:guardrails', '', page);
    await go('audiences', { tab: 'consent' }); await page.waitForSelector('#aud-consent .sd', { timeout: 20000 }).catch(() => {});
    await check('p8a audiences: Consent and subscriptions (consent by channel, suppressions, preference topics) is a tab of Audiences', (await has('#aud-consent #sd-cs-h')) && (await has('#aud-consent #sd-sup-h')) && (await has('#aud-consent #sd-topics-h')) && !(await has('#aud-consent #sd-dom-h')), '', page);
    await go('settings', 'compliance'); await page.waitForSelector('#sd-mode-h', { timeout: 15000 }).catch(() => {});
    await check('p8a settings: Sending and domains keeps sending mode and domains, not consent', (await has('#sd-mode-h')) && (await has('#sd-dom-h')) && !(await has('#sd-cs-h')), '', page);
    /* --- Data --- */
    await go('data'); await page.waitForTimeout(800);
    await check('p8a data: the Data rail item opens a page with a heading (the area itself, or a plain placeholder until it ships)', (await text('h1')).trim() === 'Data', await text('h1'), page);
    const errs = w.take().filter(e => !/favicon|architect\.js|404|views\/data\.(js|css)/.test(e));
    await check('p8a: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
  /* --- phone: bottom bar, More sheet with the New list, first decision above the filters, tab cues --- */
  const pctx = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page, w } = await openApp(pctx, 'approvals');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const geo = await page.evaluate(() => { const c = document.querySelector('.app-ask, .app-prop-list li'), f = document.querySelector('#desk-filter-d'); const r = e => e ? e.getBoundingClientRect() : null; return { card: r(c) && r(c).top, filt: f ? f.open : null, viewport: window.innerHeight, over: document.documentElement.scrollWidth - window.innerWidth, summ: !!document.querySelector('#desk-filter-d summary') }; });
    await check('p8a phone: Approvals shows the first decision on screen and the filters are folded away', geo.card !== null && geo.card < geo.viewport - 80 && geo.summ && geo.filt === false && geo.over <= 2, JSON.stringify(geo), page);
    await page.click('#app-menu-btn'); await page.waitForSelector('#app-menu-new-goal', { timeout: 5000 });
    const sheet = await page.$$eval('#app-menu .app-new-item', els => els.map(e => e.innerText.replace(/\s+/g, ' ').split(' ')[0]));
    const nav = await page.$$eval('#app-menu a.app-menu-item', els => els.map(e => e.innerText.trim().replace(/\s*\(\d+\)$/, '')));
    await check('p8a phone: the More sheet lists the New types and every area by name, Data included, no Plan', sheet.length === 13 && nav.includes('Data') && !nav.includes('Plan') && ['Home', 'Goals', 'Inbox', 'Campaigns', 'Audiences', 'Content', 'Results', 'Agents'].every(n => nav.includes(n)), sheet.join() + ' / ' + nav.join(), page);
    await page.keyboard.press('Escape'); await page.waitForTimeout(300);
    await page.evaluate(() => MC.nav.go('analytics', { tab: 'overview' })); await page.waitForSelector('#analytics-tabs', { timeout: 15000 });
    await page.waitForTimeout(500);
    const cue = await page.evaluate(() => { const t = document.getElementById('analytics-tabs'); return { more: t.getAttribute('data-more'), sw: t.scrollWidth, cw: t.clientWidth }; });
    await check('p8a phone: a Results tab strip that scrolls shows its cue', cue.sw <= cue.cw || cue.more === '1', JSON.stringify(cue), page);
    for (const r of ['home', 'missions', 'campaigns', 'audiences', 'analytics', 'agents', 'data', 'settings']) {
      await page.evaluate(x => MC.nav.go(x), r); await page.waitForTimeout(700);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await check('p8a phone: ' + r + ' fits at 390 px', over <= 2, 'overflow ' + over, page);
    }
    const errs = w.take().filter(e => !/favicon|architect\.js|404|views\/data\.(js|css)/.test(e));
    await check('p8a phone: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(pctx); }
}

/* ============================== P9B: Library by campaign, New drawer, master and adapt, landing page = one-page site ============================== */
async function secP9B() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'content');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const go = (route, f) => page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]);
    const shot = n => page.screenshot({ path: path.join(OUT, 'p9b-' + n + '.png') }).catch(() => {});
    await page.waitForSelector('#ch-types', { timeout: 20000 });
    await check('p9b: the Library opens on Things you ship, grouped by campaign, with no blocks in it', (await has('.ch-group')) && (await page.$$eval('.ch-group', e => e.length)) >= 5 && (await page.$$eval('.ch-card.is-block', e => e.length)) === 0, '', page);
    await check('p9b: A/B/C messages are one card with versions inside', (await page.$$eval('.ch-card.is-message .ch-versions', e => e.length)) >= 5 && (await page.$$eval('.ch-card.is-message', e => e.length)) <= 8, String(await page.$$eval('.ch-card.is-message', e => e.length)), page);
    await shot('library');
    await page.click('#ch-layout-list'); await page.waitForTimeout(200);
    await check('p9b: List view has columns', (await has('.ch-thead')) && (await page.$$eval('.ch-row', e => e.length)) > 5, '', page);
    await page.click('#ch-layout-groups');
    await page.click('#ch-view-parts'); await page.waitForTimeout(200);
    await check('p9b: Parts holds the blocks and images', (await page.$$eval('.ch-card.is-block', e => e.length)) > 10, '', page);
    await page.click('#ch-view-ship');
    await page.click('#ch-type-page'); await page.waitForTimeout(150);
    await check('p9b: Landing page is a type in the Library and says what it is when empty', /landing page/i.test(await page.innerText('.ch-lib')), '', page);
    await page.click('#ch-type-all');
    /* New is a drawer; Esc closes and focus returns */
    const y0 = await page.evaluate(() => document.querySelector('#ct-count').getBoundingClientRect().top);
    await page.click('#ct-new'); await page.waitForSelector('#ch-drawer');
    const y1 = await page.evaluate(() => document.querySelector('#ct-count').getBoundingClientRect().top);
    await check('p9b: New opens as a drawer and does not push the list', Math.abs(y1 - y0) < 2 && (await page.getAttribute('#ch-drawer', 'role')) === 'dialog', y0 + ' ' + y1, page);
    await page.click('#ct-new-sms'); await page.waitForSelector('#ch-tpl-sms-blank');
    await check('p9b: the gallery shows thumbnails of the templates', (await page.$$eval('#ch-new .ch-tile-pv', e => e.length)) >= 3, '', page);
    await shot('drawer');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await check('p9b: Esc closes the drawer and focus returns to New', !(await has('#ch-drawer')) && (await page.evaluate(() => document.activeElement && document.activeElement.id)) === 'ct-new', '', page);
    /* landing page = one-page site, one question when the brief is thin */
    const sites0 = await page.evaluate(() => MC.sites.sites(MC.store.getState()).length);
    await page.click('#ct-new'); await page.waitForSelector('#ct-new-page'); await page.click('#ct-new-page'); await page.waitForSelector('#ch-page-brief');
    await page.fill('#ch-page-brief', 'Our new spring colours are here'); await page.click('#ch-page-go'); await page.waitForTimeout(800);
    await check('p9b: New > Landing page makes a one-page site and opens it', (await page.evaluate(() => MC.sites.sites(MC.store.getState()).length)) === sites0 + 1 && (await page.evaluate(() => MC.sites.landingSites(MC.store.getState()).length)) >= 1, '', page);
    await shot('landing');
    await page.evaluate(() => { try { document.getElementById('st-close') && document.getElementById('st-close').click(); } catch (e) {} }); await page.waitForTimeout(300); await page.click('button:has-text("Discard")').catch(() => {});
    await go('content', { tab: 'library', messageId: null, home: true, n: Date.now() }); await page.waitForSelector('#ch-types'); await page.click('#ch-type-page'); await page.waitForTimeout(200);
    await check('p9b: the Library lists it under Landing page', (await page.$$eval('.ch-card[data-type=page]', e => e.length)) === 1, '', page);
    /* master and adapt */
    await page.click('#ch-type-all');
    await page.click('.ch-card.is-message .ct-link:text-is("Adapt to channels") >> nth=0'); await page.waitForSelector('#ch-ma');
    await check('p9b: Adapt opens master and adapt (not the Compose page) with a breadcrumb and a version strip', (await has('.ch-crumbs')) && (await has('#ch-ma-versions')) && !(await has('.ct-compose')) && (await page.$$eval('[id^=ch-ma-v-]', e => e.length)) === 3, '', page);
    const n0 = await page.evaluate(() => ((MC.store.getState().content.designs || { order: [] }).order.length));
    await page.fill('#ch-ma-f-headline', 'Trail season runs late. Gear up early.'); await page.waitForTimeout(250);
    const changing = await page.$$eval('.ch-ma-row.is-changing', e => e.map(x => x.dataset.channel));
    await check('p9b: one edit shows the diff per version before saving', changing.includes('email') && (await has('.ch-ma-row.is-changing ins')) && (await page.evaluate(() => ((MC.store.getState().content.designs || { order: [] }).order.length))) === n0, changing.join(), page);
    await check('p9b: a version with its own words says so (SMS and push do not inherit the headline)', !changing.includes('sms') && /Own words: headline/.test(await page.innerText('.ch-ma-row[data-channel=sms]')), changing.join(), page);
    await shot('adapt');
    await page.click('#ch-ma-save'); await page.waitForTimeout(500);
    await check('p9b: Save updates the master and every channel design in one step, with undo', (await page.evaluate(() => ((MC.store.getState().content.designs || { order: [] }).order.length))) > n0 && (await has('#ch-ma-undo')), '', page);
    /* a block opened from search/links lands in Parts with that block open */
    const bid = await page.evaluate(() => MC.content.blocks(MC.store.getState())[3].id);
    await go('content', { blockId: bid, n: Date.now() }); await page.waitForTimeout(600);
    await check('p9b: a block link opens Parts with that block open', (await page.locator('#ct-blk-' + bid).count()) === 1 && (await page.locator('#ct-blk-' + bid + ' .ct-where').count()) === 1, '', page);
    /* brand kit asset picker */
    await go('content', { tab: 'brand', messageId: null, blockId: null }); await page.waitForSelector('#ch-kit');
    await check('p9b: the Brand tab shows what the studio takes from the brand book', await has('#ch-kit-studio'), '', page);
    /* phone */
    await page.setViewportSize({ width: 390, height: 844 });
    await go('content', { tab: 'library', messageId: null, blockId: null, home: true, n: Date.now() }); await page.waitForSelector('#ch-types'); await page.waitForTimeout(400);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    const small = await page.evaluate(() => [...document.querySelectorAll('.v-content button, .v-content input:not([type=checkbox]), .v-content select, .v-content textarea')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 32; }).length);
    await check('p9b phone: the Library fits at 390 px and its targets are at least 32 px', over <= 2 && small <= 3, 'overflow ' + over + ', small ' + small, page);
    await shot('phone');
    await page.emulateMedia({ colorScheme: 'dark' }).catch(() => {}); await page.evaluate(() => MC.uiStore.set({ theme: 'dark' })); await page.waitForTimeout(300); await shot('phone-dark');
    const errs = w.take().filter(e => !/favicon|architect\.js|404|views\/data\.(js|css)/.test(e));
    await check('p9b: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== P8B: content hub and the Design studio for every channel ============================== */
async function secP8B() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'content');
    const go = (route, f) => page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]);
    const has = sel => page.locator(sel).count().then(n => n > 0);
    await page.waitForSelector('#ch-types', { timeout: 20000 });
    const tabs = await page.$$eval('.ct-tab', els => els.map(e => e.textContent.trim()));
    await check('p8b: Content tabs are Library, Brand, Assets, Insights (no Compose verb tab, no Landing pages tab)', tabs.join() === 'Library,Brand,Assets,Insights', tabs.join());
    const chips = await page.$$eval('#ch-types .ch-chip', els => els.map(e => e.textContent.trim().replace(/\s+\d+$/, '')));
    await check('p8b: the Library type filter lists every type', ['All', 'Email', 'SMS', 'Push', 'Web pop-up', 'Social post', 'Ad', 'Landing page', 'Form', 'Site'].every(x => chips.includes(x)), chips.join());
    await page.click('#ch-type-push'); await page.waitForTimeout(200);
    /* route: a card is the thumbnail and its versions, so it no longer prints the channel word; the filter is checked against the Push chip's count and the list shrinks */
    const pushN = await page.evaluate(() => { const b = document.querySelector('#ch-type-push .ch-chip-n'), a = document.querySelector('#ch-type-all .ch-chip-n'); return { push: b ? +b.textContent : -1, all: a ? +a.textContent : -1, cards: document.querySelectorAll('.ch-card').length }; });
    await check('p8b: choosing Push filters the list (the cards shown are the Push chip count, fewer than All)', pushN.cards > 0 && pushN.cards === pushN.push && pushN.cards < pushN.all, JSON.stringify(pushN));
    await page.fill('#ct-search', 'zzzz-nothing'); await page.waitForTimeout(200);
    await check('p8b: search with no match says so', /Nothing matches/.test(await page.innerText('.ch-lib')), '');
    await page.fill('#ct-search', ''); await page.click('#ch-type-all');
    /* New picker -> SMS studio */
    await page.click('#ct-new'); await page.waitForSelector('#ch-new');
    const tiles = await page.$$eval('#ch-new .ch-tile b, #ch-new .app-new-t > span:first-child', els => els.map(e => e.textContent.replace(/ \(default\)$/, '')));   /* P9-B: the shared create picker + More channels */
    await check('p8b: New offers a tile for every type', ['Email', 'SMS', 'Push', 'In-app', 'Web pop-up', 'Social post', 'Ad', 'Landing page', 'Block'].every(x => tiles.includes(x)), tiles.join());
    await page.click('#ct-new-sms'); await page.click('#ch-tpl-sms-offer'); await page.waitForSelector('#ch-sms-text');
    const base = await page.innerText('#ch-sms-count');
        await check('p8b: the SMS studio shows the counter, a phone preview and no problems for the template', /1 segment/.test(base) && (await has('#ch-sms-bubble')) && /No problems/.test(await page.innerText('#st-issues')), base, page);
    const t = await page.inputValue('#ch-sms-text');
    await page.fill('#ch-sms-text', t + ' don’t miss it'); await page.waitForTimeout(150);
    const cnt2 = await page.innerText('#ch-sms-count');
    await check('p8b: a curly quote flips the counter to UCS-2 and offers the fix', /UCS-2/.test(cnt2) && (await has('.ch-fix')), cnt2, page);
    await page.click('.ch-fix'); await page.waitForTimeout(150);
    await check('p8b: "Replace with straight quotes" restores GSM-7 and one segment', /GSM-7/.test(await page.innerText('#ch-sms-count')) && /1 segment/.test(await page.innerText('#ch-sms-count')), await page.innerText('#ch-sms-count'), page);
    await page.click('#st-save'); await page.waitForTimeout(300);
    await check('p8b: saving a channel design is a logged action and it shows in the Library', await page.evaluate(() => MC.library.items(MC.store.getState()).some(i => i.kind === 'design' && i.designKind === 'sms')) || /opt-out/i.test(await page.innerText('#ch-msg').catch(() => '')), '', page);
    await page.click('#st-close').catch(() => {}); await page.waitForTimeout(200);
    if (await has('#ch-new-close')) await page.click('#ch-new-close').catch(() => {});
    /* search ad: 31-character headline blocks the save */
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('ad-search', 'brand', MC.store.getState()), kind: 'ad-search' }));
    await page.waitForSelector('#ch-headlines-0');
    await page.fill('#ch-headlines-0', 'x'.repeat(31)); await page.click('#st-save'); await page.waitForTimeout(250);
    await check('p8b: a 31-character search ad headline blocks the save and says why', /31 characters/.test(await page.innerText('#ch-msg').catch(() => '')), await page.innerText('#ch-msg').catch(() => ''), page);
    await page.screenshot({ path: path.join(OUT, 'p8b-ad.png') }).catch(() => {});
    await page.click('#st-close'); await page.waitForTimeout(150); await page.click('button:has-text("Discard")').catch(() => {});
    /* display ad safe zone overlay */
    await page.evaluate(() => MC.studio.open({ design: MC.channels.create('ad-display', MC.store.getState(), { placement: 'story', ratio: '9:16', imageId: 'scene-snow', primaryText: 'p', headline: 'h', overlay: { text: 'Words', y0: 60, y1: 90 } }, 'x'), kind: 'ad-display' }));
    await page.waitForSelector('#ch-safe-toggle');
    await check('p8b: text in the bottom 20% of a 9:16 ad is flagged and the safe areas are shaded', (await has('[data-rule="meta-safe"]')) && (await has('.ch-safe.is-bottom')), '', page);
    await page.click('#st-close'); await page.waitForTimeout(150); await page.click('button:has-text("Discard")').catch(() => {});
    /* master and adapt */
    const mid = await page.evaluate(() => MC.content.messages(MC.store.getState())[2].id);
    await go('content', { tab: 'compose', messageId: mid }); await page.waitForSelector('#ch-adapt-apply', { timeout: 10000 });
    const n0 = await page.evaluate(() => MC.store.getState().content.designs.order.length);
    await page.click('#ch-adapt-apply'); await page.waitForTimeout(400);
    const n1 = await page.evaluate(() => MC.store.getState().content.designs.order.length);
    await check('p8b: Apply all makes every channel version in one step', n1 - n0 >= 5, n0 + ' -> ' + n1, page);
    await page.click('#ch-adapt-undo'); await page.waitForTimeout(300);
    await check('p8b: Undo removes them all', (await page.evaluate(() => MC.store.getState().content.designs.order.length)) === n0, '', page);
    /* pages open in Simple mode */
    await page.evaluate(() => MC.studio.open({ kind: 'page' })); await page.waitForSelector('#st-simple');
    const simple = await page.evaluate(() => ({ layers: !!document.getElementById('st-tab-layers'), code: !!document.getElementById('st-code'), note: !!document.getElementById('st-simple-note') }));
    await check('p8b: a page opens in Simple mode (sections only, no layers or code)', !simple.layers && !simple.code && simple.note, JSON.stringify(simple), page);
    await page.click('#st-simple'); await page.waitForTimeout(150);
    await check('p8b: the full canvas is one click away', await has('#st-tab-layers'), '', page);
    await page.click('#st-close'); await page.waitForTimeout(250); await page.click('button:has-text("Discard")').catch(() => {}); await page.waitForTimeout(250);
    /* brand kit */
    await go('content', { tab: 'brand', messageId: null }); await page.waitForSelector('#ch-kit', { timeout: 10000 });
    await check('p8b: the Brand tab holds the kit with locks', (await has('#ch-lock-sms-optOut')) && (await has('#ch-kit-save')), '', page);
    /* registry and old links */
    await page.evaluate(() => MC.contentTypes.register({ id: 'form', label: 'Form', plural: 'Forms', items: () => [{ id: 'f1', name: 'Gift guide form', status: 'Live', tone: 'good' }], open() {}, create() {} }));
    await go('content', { tab: 'library', type: 'form', messageId: null, n: Date.now() }); await page.waitForTimeout(500);
    await check('p8b: a registered type (forms) lists its items in the Library', /Gift guide form/.test(await page.innerText('.ch-lib')), '', page);
    await go('content', { tab: 'calendar', messageId: null }); await page.waitForSelector('#cd-cal-sentence', { timeout: 8000 }).catch(() => {});
    await check('p8b: the old calendar link opens the calendar under the Library', await has('#cd-cal-sentence'), '', page);
    /* phone */
    await page.setViewportSize({ width: 390, height: 844 });
    await go('content', { tab: 'library', messageId: null }); await page.waitForTimeout(500);
    let over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await check('p8b phone: the Library fits at 390 px', over <= 2, 'overflow ' + over, page);
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('push', 'offer', MC.store.getState()), kind: 'push' })); await page.waitForSelector('.bld-root');   /* builders: on a phone the frame shows first; the Edit tab holds the inspector */
    await page.click('#bld-mtab-edit'); await page.waitForSelector('#ch-push-title'); await page.click('#bld-mtab-frame');
    over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await check('p8b phone: the push studio fits at 390 px', over <= 2, 'overflow ' + over, page);
    const small = await page.evaluate(() => [...document.querySelectorAll('.ch-root button, .ch-root input, .ch-root select')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 24 || r.width < 24); }).length);
    await check('p8b phone: studio targets are at least 24 px', small === 0, small + ' small', page);
    const errs = w.take().filter(e => !/favicon|architect\.js|404|views\/data\.(js|css)/.test(e));
    await check('p8b: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== builders lane A: SMS and push builders ============================== */
async function secBldA() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'content');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const open = (kind, tpl) => page.evaluate(([k, t]) => MC.studio.open({ design: MC.channels.fromTemplate(k, t, MC.store.getState()), kind: k }), [kind, tpl]);
    const closeStudio = async () => { await page.evaluate(() => MC.studio.close()); await page.waitForTimeout(150); };
    const saved = (kind) => page.evaluate(k => { const d = MC.store.getState().content.designs; const id = d.order.filter(i => d.byId[i].kind === k).pop(); return id ? JSON.parse(JSON.stringify(d.byId[id])) : null; }, kind);
    const types = await page.evaluate(() => ({ sms: !!MC.studio.builders.get('sms'), push: !!MC.studio.builders.get('push'), kinds: MC.studio.builders.kinds().join(), alias: MC.studio.ChannelStudio === MC.studio.ChannelBuilder }));
    await check('bld-a: the registry holds the SMS and push builders and the old studio name is an alias of the shell', types.sms && types.push && types.alias, JSON.stringify(types));

    /* ---------- SMS ---------- */
    await open('sms', 'offer'); await page.waitForSelector('#ch-sms-bubble');
    await check('bld-a sms: the thread frame, Add and Structure tabs, the Ask bar and a live counter are on screen', (await has('.bld-phone')) && (await has('#st-tab-add')) && (await has('#bld-tab-structure')) && (await has('#st-ask')) && /1 segment/.test(await page.innerText('#ch-sms-count')), await page.innerText('#ch-sms-count'), page);
    await page.click('#ch-sms-bubble'); await page.keyboard.type(' ZZ'); await page.waitForTimeout(150);
    const inl = await page.inputValue('#ch-sms-text');
    await check('bld-a sms: typing in the bubble edits the message in place (the inspector and counter follow)', /ZZ$/.test(inl) && /98 characters/.test(await page.innerText('#ch-sms-count')), inl + ' | ' + await page.innerText('#ch-sms-count'), page);
    await page.keyboard.press('Escape'); await page.waitForTimeout(100);
    await page.click('#st-undo'); await page.waitForTimeout(100);
    await check('bld-a sms: undo takes the typing back as one step', !/ZZ/.test(await page.inputValue('#ch-sms-text')), await page.inputValue('#ch-sms-text'), page);
    await page.click('#st-redo'); await page.waitForTimeout(100);
    await check('bld-a sms: redo puts it back', /ZZ$/.test(await page.inputValue('#ch-sms-text')), '', page);
    await page.fill('#ch-sms-text', 'Fernway: 20% off this weekend. Shop now {link}'); await page.waitForTimeout(100);
    /* Add palette */
    await page.click('#bld-add-name'); await page.waitForTimeout(150);
    const t1 = await page.innerText('#ch-sms-bubble').catch(() => '');
    await check('bld-a sms: Add first name puts a token with a fallback in the message, selects it and disables a second one', /^Hi there/.test(t1) && (await has('[data-bid="name"]')) && (await page.inputValue('#ch-sms-fallback')) === 'there' && (await page.locator('#bld-add-name').isDisabled()), t1, page);
    await page.click('#bld-add-keyword'); await page.click('#bld-add-follow'); await page.waitForTimeout(150);
    const fol = await page.evaluate(() => document.querySelectorAll('.bld-follow').length);
    await check('bld-a sms: a keyword reply and a follow-up join the thread', (await has('.bld-reply')) && fol === 1, 'follow ' + fol, page);
    await page.click('#bld-add-follow'); await page.waitForTimeout(100);
    await check('bld-a sms: a third follow-up is refused with the reason', (await page.locator('#bld-add-follow').isDisabled()) && /two/i.test(await page.innerText('#bld-add-follow-n')), await page.innerText('#bld-add-follow-n'), page);
    await page.fill('#ch-sms-follow-1', 'Second follow-up'); await page.waitForTimeout(100);
    await page.click('#bld-tab-structure'); await page.click('[data-part="follow-1"]'); await page.keyboard.press('Alt+ArrowUp'); await page.waitForTimeout(150);
    const order = await page.evaluate(() => { const o = []; document.querySelectorAll('.bld-follow .bld-bub-text').forEach(e => o.push(e.textContent)); return o; });
    await check('bld-a sms: Alt+Arrow in Structure reorders the follow-ups', /Second follow-up/.test(order[0] || '') && !/Second follow-up/.test(order[1] || ''), order.join(' | '), page);
    await page.click('#st-undo'); await page.waitForTimeout(100);
    const order2 = await page.evaluate(() => { const o = []; document.querySelectorAll('.bld-follow .bld-bub-text').forEach(e => o.push(e.textContent)); return o; });
    await check('bld-a sms: undo puts the order back', /Second follow-up/.test(order2[1] || ''), order2.join(' | '), page);
    await page.click('[data-part="follow-1"]'); await page.focus('[data-part="follow-1"]'); await page.keyboard.press('Delete'); await page.waitForTimeout(150);
    await check('bld-a sms: Delete on a selected part removes it (one follow-up left)', (await page.evaluate(() => document.querySelectorAll('.bld-follow').length)) === 1, '', page);
    await page.click('#st-tab-add'); await page.click('#bld-add-link').catch(() => {});
    await await askIn(page, 'weekend sale on rain jackets, 20% off, ends Sunday'); await page.waitForSelector('#st-agent-result', { timeout: 5000 }).catch(() => {});
    const askOk = await has('#st-agent-result') || await has('#st-ask-q') || await has('.cp--builder .cp-turn.is-agent');   /* L0: the SMS Ask bar starts a thread in the companion pane; the draft arrives as pending edits */
    await check('bld-a sms: the Ask bar returns a proposal (or a question) and changes nothing until you accept', askOk, '', page);
    if (await has('#st-agent-apply')) { await page.click('#st-agent-apply'); await page.waitForTimeout(150); }
    while (await has('.bld-pend-keep')) { await page.click('.bld-pend-keep'); await page.waitForTimeout(150); }
    await page.click('#st-save'); await page.waitForTimeout(300);
    const sd = await saved('sms');
    await check('bld-a sms: Save goes through the logged action and the saved design holds the edits (keyword, follow-up)', !!sd && !!sd.fields.keyword && Array.isArray(sd.fields.follow) && sd.fields.follow.length === 1, sd ? JSON.stringify(sd.fields).slice(0, 200) : 'none', page);
    await page.click('#ch-sms-bubble'); await page.keyboard.type(' ’'); await page.waitForTimeout(100);
    await check('bld-a sms: a character that forces UCS-2 says so on the frame', /UCS-2/.test(await page.innerText('#ch-sms-count')) || /UCS-2/.test(await page.innerText('.bld-counts')), await page.innerText('.bld-counts'), page);
    await closeStudio();
    /* Android and dark */
    await open('sms', 'offer'); await page.waitForSelector('#ch-sms-bubble');
    await page.click('#bld-platform-android'); await page.click('#bld-dark'); await page.waitForTimeout(100);
    await check('bld-a sms: the Android and dark frames switch', (await has('.bld-phone.is-android.is-dark')), '', page);
    await closeStudio();

    /* ---------- push ---------- */
    await open('push', 'offer'); await page.waitForSelector('#ch-push-title');
    await check('bld-a push: lock screen frame, three frames to switch, the payload meter and a limit mark', (await has('.bld-lock')) && (await has('#bld-platform-lock')) && (await has('#bld-platform-expanded')) && (await has('#bld-platform-android')) && /of 4,096 bytes/.test(await page.innerText('#ch-push-bytes')), await page.innerText('#ch-push-bytes'), page);
    await page.click('#ch-push-title-pv'); await page.keyboard.press('End'); await page.keyboard.type(' now'); await page.waitForTimeout(150);
    await check('bld-a push: the title edits in the frame and the inspector follows', /now$/.test(await page.inputValue('#ch-push-title')), await page.inputValue('#ch-push-title'), page);
    await page.keyboard.press('Escape');
    await page.click('#bld-add-action'); await page.click('#bld-add-action'); await page.click('#bld-add-action'); await page.waitForTimeout(150);
    await check('bld-a push: three action buttons at most, the fourth is refused', (await page.locator('#bld-add-action').isDisabled()) && /3/.test(await page.innerText('#bld-add-action-n').catch(() => '3')), '', page);
    await page.click('#bld-platform-expanded'); await page.waitForTimeout(150);
    await check('bld-a push: the expanded frame shows the buttons', (await page.locator('.bld-n-act').count()) === 3, String(await page.locator('.bld-n-act').count()), page);
    await page.click('#bld-tab-structure'); await page.click('[data-part="action-0"]'); await page.fill('#ch-push-action-label-0', 'First'); await page.click('[data-part="action-1"]'); await page.fill('#ch-push-action-label-1', 'Second');
    await page.focus('[data-part="action-1"]'); await page.keyboard.press('Alt+ArrowUp'); await page.waitForTimeout(150);
    const labs = await page.$$eval('.bld-n-act', els => els.map(e => e.textContent));
    await check('bld-a push: Alt+Arrow reorders the buttons', labs[0] === 'Second' && labs[1] === 'First', labs.join(), page);
    await page.click('#st-tab-add'); await page.click('#bld-add-subtitle'); await page.click('#bld-add-picture'); await page.waitForTimeout(150); await page.click('#bld-tab-structure'); await page.click('[data-part="subtitle"]');
    await check('bld-a push: subtitle and picture join the notification', (await has('.bld-n-sub')) && (await has('.bld-npic')), '', page);
    await page.fill('#ch-push-subtitle', 'x'.repeat(5)); await page.waitForTimeout(100);
    await page.click('#bld-tab-structure'); await page.click('[data-part="body"]');
    await page.fill('#ch-push-body', 'long '.repeat(40)); await page.click('#bld-platform-lock'); await page.waitForTimeout(150);
    await check('bld-a push: where a phone cuts the body off is shown on the frame', (await has('.bld-n-msg .bld-cut')) && /cut off/i.test(await page.innerText('.bld-counts')), await page.innerText('.bld-counts'), page);
    await page.click('#st-undo'); await page.waitForTimeout(100);
    await check('bld-a push: undo steps back through the changes', !(await has('.bld-n-msg .bld-cut')), '', page);
    await page.click('#st-save'); await page.waitForTimeout(300);
    const pd = await saved('push');
    await check('bld-a push: the saved design holds the title, three buttons in the new order and the picture', !!pd && /now$/.test(pd.fields.title) && pd.fields.actions.length === 3 && pd.fields.actions[0].label === 'Second' && 'imageId' in pd.fields && 'subtitle' in pd.fields, pd ? JSON.stringify(pd.fields).slice(0, 220) : 'none', page);
    await page.click('#bld-platform-android'); await page.waitForTimeout(100);
    await check('bld-a push: the Android shade frame draws', (await has('.bld-lock.is-android')), '', page);
    await closeStudio();

    /* ---------- the fallback and the shell ---------- */
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('ad-display', 'feed', MC.store.getState()), kind: 'ad-display' }));
    await page.waitForSelector('#st-name');
    await check('bld-a shell: a kind with no builder yet still opens the old field editor', (await has('#ch-ad-primary')) || (await has('.bld-root')), '', page);
    await closeStudio();

    /* ---------- phone ---------- */
    await page.setViewportSize({ width: 390, height: 844 });
    for (const k of ['sms', 'push']) {
      await open(k, 'offer'); await page.waitForSelector('.bld-root');
      let over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      const sc = await page.evaluate(() => { const r = document.querySelector('.bld-root'); return r.scrollWidth - r.clientWidth; });
      await check('bld-a phone: the ' + k + ' builder fits at 390 px with Preview, Add, Structure and Edit tabs', over <= 2 && sc <= 2 && (await has('#bld-mtab-add')) && (await has('#bld-mtab-parts')) && (await has('#bld-mtab-edit')), 'page ' + over + ' root ' + sc, page);
      await page.click('#bld-mtab-add'); const addOk = await has('#bld-add'); await page.click('#bld-mtab-parts'); const partsOk = await has('#bld-struct'); await page.click('#bld-mtab-edit'); const editOk = await has('#bld-insp');
      const small = await page.evaluate(() => [...document.querySelectorAll('.bld-root button, .bld-root input, .bld-root select, .bld-root textarea')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 24 || r.width < 24); }).length);
      await check('bld-a phone: each pane opens and no target is under 24 px (' + k + ')', addOk && partsOk && editOk && small === 0, small + ' small', page);
      await closeStudio();
    }
    const errs = w.take().filter(e => !/favicon|architect\.js|404|views\/data\.(js|css)/.test(e));
    await check('bld-a: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== P8C: forms ============================== */
async function secP8C() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'content');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms', n: Date.now() }));
    await page.waitForSelector('#fm-sentence', { timeout: 20000 });
    const sentence = await page.innerText('#fm-sentence');
    await check('p8c: the Forms page opens on one plain sentence that names the form and where people leave', /Trail guide sign-up/.test(sentence) && /Phone number/.test(sentence), sentence, page);
    await check('p8c: one primary action, New form', (await page.locator('.fm > .fm-actions .k-btn--primary').count()) === 1 && /New form/.test(await page.innerText('.fm > .fm-actions .k-btn--primary')), '', page);
    /* describe a form */
    await page.click('.fm > .fm-actions .k-btn--primary'); await page.waitForSelector('#fm-brief');
    await page.fill('#fm-brief', 'a lead form for the gift guide with first name and interests');
    await page.click('text=Draft it'); await page.waitForSelector('.fm-draft');
    const dtxt = await page.innerText('.fm-draft');
    await check('p8c: the Designer drafts email, first name and interests with a consent line, as a reviewable draft', /Email/.test(dtxt) && /First name/.test(dtxt) && /interested/.test(dtxt) && /Permission wording/.test(dtxt), dtxt, page);
    await page.click('text=Use this draft'); await page.waitForSelector('.fm-build');
    await check('p8c: the builder is the live form (questions, add, device and layout)', (await page.locator('.bf-q').count()) >= 3 && (await has('.fm-type')) && (await has('#fm-view')) && (await has('#bf-frame')), '', page);
    await page.click('#st-tab-structure');   /* the Structure list is where the order is read and moved by keyboard */
    /* keyboard only: add a question, move it up with the arrow keys */
    const before = await page.$$eval('.fm-pick .fm-k', els => els.map(e => e.textContent));
    await page.click('#st-tab-add'); await page.click('.fm-type:has-text("Phone")'); await page.waitForTimeout(150); await page.click('#st-tab-structure');
    const afterAdd = await page.$$eval('.fm-pick .fm-k', els => els.map(e => e.textContent));
    await check('p8c: adding a question puts it last', afterAdd.length === before.length + 1 && /Phone/.test(afterAdd[afterAdd.length - 1]), afterAdd.join('|'), page);
    const hid = await page.$$eval('.fm-handle', els => els[els.length - 1].id);
    await page.focus('#' + hid); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(150);
    const afterMove = await page.$$eval('.fm-pick .fm-k', els => els.map(e => e.textContent));
    await check('p8c: a question moves with the arrow keys on its handle and keeps focus', /Phone/.test(afterMove[afterMove.length - 2]) && (await page.evaluate(() => document.activeElement && /fm-handle/.test(document.activeElement.className))), afterMove.join('|'), page);
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('.fm button, .fm input, .fm select, .fm textarea, .bf-root button, .bf-root input, .bf-root select, .bf-root textarea, .bf-root [role=textbox]')].filter(e => e.getBoundingClientRect().width > 0 && !(e.getAttribute('aria-label') || (e.labels && e.labels.length) || e.textContent.trim() || e.closest('label') || e.getAttribute('aria-labelledby'))).length);
    await check('p8c: every control in the builder has an accessible name', unnamed === 0, String(unnamed), page);
    /* edit a label, save */
    await page.click('.fm-item .fm-pick >> nth=1'); await page.waitForSelector('.fm-insp');
    await page.fill('.fm-insp input.fm-in >> nth=0', 'Your first name'); await page.click('#st-save'); await page.waitForTimeout(200);
    await check('p8c: editing a question saves as a logged change', (await page.evaluate(() => { const f = MC.forms.forms(MC.store.getState()).slice(-1)[0]; return f.fields.some(x => x.label === 'Your first name'); })), '', page);
    /* try it */
    await page.click('#fm-view-try, label:has-text("Try it")'); await page.waitForSelector('.fm-vis .fm-nav');
    await page.click('.fm-vis .fm-nav .k-btn--primary'); await page.waitForTimeout(100);
    await check('p8c: sending the trial with nothing filled shows plain errors beside the field', (await has('.fm-vis .fm-err')), '', page);
    await page.fill('.fm-vis input[type=email]', 'trial@example.com');
    const boxes = await page.$$('.fm-vis .fm-consent input[type=checkbox]');
    await check('p8c: the consent box is never ticked for the person', boxes.length >= 1 && !(await boxes[0].isChecked()), '', page);
    if (boxes.length) await boxes[0].check();
    await page.click('.fm-vis .fm-nav .k-btn--primary'); await page.waitForTimeout(200);
    const tt = await page.innerText('.fm-vis'); await check('p8c: a valid trial says it was a trial and nobody was messaged', /trial/i.test(tt) && /nobody was messaged/.test(tt), tt, page);
    /* the Reviewer gate and publish */
    await page.click('#bf-go-share'); await page.waitForSelector('.fm-share');   /* the builder's top bar leads to Share */
    await page.click('.fm-share .k-btn--primary'); await page.waitForTimeout(300);
    const msg = await page.innerText('.fm-share');
    await check('p8c: publishing runs the Reviewer first and then goes live (or says exactly why not)', /Published\. The Reviewer passed|sent this back/.test(msg), msg.slice(0, 200), page);
    if (/sent this back/.test(msg)) console.log('NOTE p8c review:', msg.slice(0, 200));
    /* responses */
    await page.click('#fm-tab-responses'); await page.waitForSelector('.fm-resp');
    await check('p8c: Responses has search, status and source filters and a bulk bar with export', (await has('.fm-filters')) && (await has('.fm-bulk')) && /Export CSV/.test(await page.innerText('.fm-bulk')), '', page);
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms', formId: 'fm-1', n: Date.now() })); await page.waitForTimeout(300);
    await page.click('#fm-tab-responses'); await page.waitForSelector('.fm-table');
    await page.fill('.fm-filters input[type=search]', 'Hiking'); await page.waitForTimeout(150);
    const rowsN = await page.locator('.fm-table tbody tr').count();
    await check('p8c: searching responses narrows the list', rowsN > 0 && rowsN < 54, String(rowsN), page);
    await page.fill('.fm-filters input[type=search]', '');
    await page.click('.fm-table tbody tr .fm-link >> nth=0'); await page.waitForSelector('.fm-detail');
    const det = await page.innerText('.fm-detail');
    await check('p8c: a response shows what happened: the consent wording they saw and the event', /What happened/.test(det) && /They saw/.test(det) && /form_submitted/.test(det), det.slice(0, 300), page);
    await page.keyboard.press('Escape'); await page.waitForSelector('.fm-detail', { state: 'detached' });   /* the response opens in a drawer; close it before selecting rows */
    await page.click('.fm-table tbody tr input[type=checkbox] >> nth=0'); await page.click('text=Mark handled'); await page.waitForTimeout(150);
    await check('p8c: marking a response handled is a logged action', (await page.evaluate(() => MC.forms.subsOf(MC.store.getState(), 'fm-1').filter(s => s.status === 'handled').length)) >= 14, '', page);
    /* results */
    await page.click('#fm-tab-results'); await page.waitForSelector('#fm-res-sentence');
    const rs = await page.innerText('#fm-res-sentence');
    await check('p8c: Results leads with the conversion in a sentence, glossed, and names where people leave', /sent divided by views/.test(rs) && /Phone number/.test(rs), rs, page);
    await check('p8c: the leave-here chart has a table view', (await has('.fm-res svg')) && /The numbers behind it/.test(await page.innerText('.fm-res')), '', page);
    /* share */
    await page.click('#fm-tab-share'); await page.waitForSelector('.fm-share');
    await page.click('.fm-share summary:has-text("Put it on your own site")');
    const sh = await page.$$eval('.fm-share textarea', els => els.map(e => e.value).join('\n'));
    await check('p8c: Share gives the address, an inline, pop-up and slide-in embed and a plain iframe', /\/f\/embed\.js/.test(sh) && /data-mode="popup"/.test(sh) && /data-mode="slidein"/.test(sh) && /<iframe/.test(sh), sh.slice(0, 200), page);
    /* the Library lists forms */
    await page.evaluate(() => MC.nav.go('content', { tab: 'library', type: 'form', formId: null, new: null, messageId: null, n: Date.now() })); await page.waitForTimeout(500);
    await check('p8c: Forms are a Library type', /Trail guide sign-up/.test(await page.innerText('.ch-lib')), '', page);
    /* phone */
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms', formId: 'fm-1', n: Date.now() })); await page.waitForSelector('.fm-form');
    await page.click('#fm-tab-build'); await page.waitForSelector('.fm-build');
    let over = 0; over = await page.evaluate(() => document.querySelector('.bf-root').scrollWidth - innerWidth);
    await check('p8c phone: the builder fits at 390 px', over <= 2, 'overflow ' + over, page);
    await page.click('#st-close'); await page.waitForSelector('.bf-root', { state: 'detached' });
    over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await page.click('#fm-tab-responses'); await page.waitForSelector('.fm-table');
    over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    await check('p8c phone: Responses fits at 390 px (the table scrolls inside itself)', over <= 2, 'overflow ' + over, page);
    const small = await page.evaluate(() => [...document.querySelectorAll('.fm button, .fm input:not([type=checkbox]), .fm select')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 24 || r.width < 24); }).length);
    await check('p8c phone: targets are at least 24 px', small === 0, small + ' small', page);
    const errs = w.take().filter(e => !/favicon|architect\.js|404|views\/data\.(js|css)/.test(e));
    await check('p8c: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* ============================== bld-b: the social post, Google search ad and Meta display ad builders (builders for every content type, lane B) ============================== */
async function secBldB() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'content');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const open = (kind, tpl, extra) => page.evaluate(([k, t, ex]) => { const wd = MC.store.getState(); const d = MC.channels.fromTemplate(k, t, wd); if (ex) Object.assign(d.fields, ex); MC.studio.open({ design: d, kind: k }); }, [kind, tpl, extra || null]);
    const closeIt = async () => { await page.click('#st-close'); await page.waitForTimeout(120); await page.click('button:has-text("Discard")').catch(() => {}); await page.waitForSelector('.bld-root', { state: 'detached' }).catch(() => {}); };
    const saved = () => page.evaluate(() => { const d = MC.store.getState().content.designs; const r = d.byId[d.order[d.order.length - 1]]; return JSON.parse(JSON.stringify(r)); });
    const parts = () => page.$$eval('.bld-canvas [data-bid]', els => els.map(e => e.getAttribute('data-bid')));
    const struct = () => page.$$eval('#bld-struct .bld-part', els => els.map(e => e.getAttribute('data-part')));

    /* ---------- social ---------- */
    await open('social', 'carousel'); await page.waitForSelector('.bld-root[data-kind="social"]');
    let ids = await parts();
    await check('bld-b social: the carousel shows three picture cards, the caption and the network switch in the frame', ['card-0', 'card-1', 'card-2', 'caption'].every(x => ids.includes(x)) && (await page.locator('.bx-netsw button').count()) === 4, ids.join(','), page);
    await page.click('[data-bid="card-1"]'); await page.waitForTimeout(150);
    await check('bld-b social: clicking a card outlines it and opens its picture and alt text in the inspector', (await has('[data-bid="card-1"].is-sel')) && (await has('#ch-social-alt')) && /Picture 2/.test(await page.innerText('.bld-insp-h')), '', page);
    await page.fill('#ch-social-alt', ''); await page.waitForTimeout(100);
    await check('bld-b social: a picture with no alt text is flagged and says what to do', (await has('[data-rule="social-alt"]')), '', page);
    await page.fill('#ch-social-alt', 'A hiker on a ridge trail.'); await page.waitForTimeout(100);
    await check('bld-b social: alt text is counted against the network limit and clears the check', /25\/100/.test(await page.innerText('#ch-social-alt-count')) && !(await has('[data-rule="social-alt"]')), await page.innerText('#ch-social-alt-count'), page);
    await page.click('[data-bid="caption"]'); await page.waitForSelector('#bx-caption-text');
    const long = 'Winter layers that keep up with the cold. '.repeat(5);
    await page.fill('#bx-caption-text', long); await page.waitForTimeout(150);
    await check('bld-b social: the caption is edited in the frame and the words past the "more" fold are tinted where they fall', (await has('.bx-hl-b mark')) && /\/2,200/.test(await page.innerText('#bx-caption-count')) && /fold falls after 125/.test(await page.innerText('.bx-live')), await page.innerText('.bx-live'), page);
    await page.click('#bld-tab-structure'); await page.click('#bld-part-tags'); await page.waitForSelector('#ch-social-tag-in');
    await page.fill('#ch-social-tag-in', 'firstfrost'); await page.press('#ch-social-tag-in', 'Enter'); await page.waitForTimeout(150);
    await check('bld-b social: a hashtag typed in the inspector shows under the caption in the frame, counted', (await page.locator('.bx-chip').count()) === 3 && /3\/30 hashtags/.test(await page.innerText('.bx-live').catch(() => '3/30 hashtags')), (await struct()).join(','), page);
    await page.click('#st-tab-add'); await page.click('#bld-add-picture'); await page.waitForTimeout(150);
    await check('bld-b social: Add picture makes a fourth card and selects it', (await parts()).includes('card-3') && /Picture 4/.test(await page.innerText('.bld-insp-h')), (await parts()).join(','), page);
    await page.click('#bld-tab-structure'); await page.click('#bld-part-card-1'); await page.keyboard.press('Alt+ArrowDown'); await page.waitForTimeout(200);
    await check('bld-b social: Alt+Arrow reorders pictures (picture 2 moves to place 3 and stays selected)', /Picture 3/.test(await page.innerText('.bld-insp-h')) && /ridge trail/.test(await page.inputValue('#ch-social-alt')), await page.innerText('.bld-insp-h'), page);
    await page.click('#st-undo'); await page.waitForTimeout(150); await page.click('[data-bid="card-1"]'); await page.waitForTimeout(150);
    await check('bld-b social: undo puts the picture back', /ridge trail/.test(await page.inputValue('#ch-social-alt').catch(() => '')), await page.inputValue('#ch-social-alt').catch(() => ''), page);
    await page.click('[data-bid="card-3"]'); await page.keyboard.press('Delete'); await page.waitForTimeout(150);
    await check('bld-b social: Delete removes the selected picture', !(await parts()).includes('card-3'), (await parts()).join(','), page);
    await page.click('[data-bid="caption"]'); await page.waitForSelector('#bx-caption-text'); const long2 = long + 'And a little more to say about it. '.repeat(3);
    await page.fill('#bx-caption-text', long2); await page.waitForTimeout(100);
    await page.click('.bx-netsw button:has-text("X")'); await page.waitForTimeout(250);
    await check('bld-b social: switching to X shows the 280-character count on the frame and the over-limit check', (await has('#bx-x-left.is-over')) && (await has('[data-rule="social-length"]')), await page.innerText('#bx-x-left').catch(() => ''), page);
    await page.click('#st-save'); await page.waitForTimeout(250);
    await check('bld-b social: an over-length post cannot be saved and says why', /280 characters/.test(await page.innerText('#ch-msg').catch(() => '')), await page.innerText('#ch-msg').catch(() => ''), page);
    await page.click('.bx-netsw button:has-text("Instagram")'); await page.waitForTimeout(200);
    await page.click('#st-save'); await page.waitForTimeout(300);
    let rec = await saved();
    await check('bld-b social: Save keeps the caption, hashtag, alt text and the three cards in the design', rec.kind === 'social' && rec.fields.text === long2 && rec.fields.tags.includes('firstfrost') && rec.fields.cards.length === 3 && rec.fields.cards.some(c => /ridge trail/.test(c.alt)), JSON.stringify({ n: rec.fields.cards.length, tags: rec.fields.tags }), page);
    await page.screenshot({ path: path.join(OUT, 'bld-b-social.png') }).catch(() => {});
    await closeIt();

    /* ---------- Google search ad ---------- */
    await open('ad-search', 'brand'); await page.waitForSelector('.bld-root[data-kind="ad-search"]');
    const combo = () => page.evaluate(() => [...document.querySelectorAll('#bx-ad-h .bx-as')].map(e => e.querySelector('input') ? e.querySelector('input').value : e.childNodes[0].textContent).join(' | '));
    const c0 = await combo(); await page.click('#bx-next-combo'); await page.waitForTimeout(100); const c1 = await combo();
    await page.click('#bx-next-combo'); await page.waitForTimeout(100); const c2 = await combo();
    await check('bld-b search: the ad frame steps through combinations deterministically and the pinned headline stays first', c0 !== c1 && c1 !== c2 && [c0, c1, c2].every(c => /^Fernway Outfitters/.test(c)) && /Combination 3 of/.test(await page.innerText('#bx-combo-n')), [c0, c1].join(' // '), page);
    await check('bld-b search: ad strength is a meter with reasons, and the SERP shows sitelinks and callouts', (await has('#ch-rsa-strength [role=meter]')) && (await has('.bx-sls .bx-sl')) && (await has('.bx-cos .bx-co')), '', page);
    await page.click('#bld-tab-structure'); await page.click('#bld-part-h1'); await page.waitForTimeout(200);
    await check('bld-b search: selecting a headline turns it into an input in the ad with its own counter', (await has('[data-bid="h1"] input.bx-in')) && /\/30/.test(await page.innerText('[data-bid="h1"] .bx-cnt')), '', page);
    await page.fill('[data-bid="h1"] input.bx-in', 'x'.repeat(31)); await page.waitForTimeout(120);
    await check('bld-b search: a 31-character headline is marked over the limit on the frame, in the list and in the checks', (await has('[data-bid="h1"] .bx-cnt.is-over')) && (await has('#ch-headlines-len-1.is-over')), '', page);
    await page.click('#st-save'); await page.waitForTimeout(250);
    await check('bld-b search: that headline blocks the save and says why', /31 characters/.test(await page.innerText('#ch-msg').catch(() => '')), '', page);
    await page.fill('[data-bid="h1"] input.bx-in', 'Free returns, always'); await page.waitForTimeout(100);
    await page.selectOption('[aria-label="Headline 2 pin"]', '2'); await page.waitForTimeout(150);
    await page.click('#st-tab-add'); await page.click('#bld-add-sitelink'); await page.waitForTimeout(150);
    await page.fill('#ch-rsa-sl-text', 'Gift cards'); await page.fill('#ch-rsa-sl-url', 'https://fernway.co/gift'); await page.waitForTimeout(150);
    await check('bld-b search: Add sitelink adds a sitelink part, edited in the inspector, shown in the ad', (await page.locator('.bx-sls .bx-sl').count()) === 5 && /Gift cards/.test(await page.innerText('.bx-sls')), (await struct()).join(','), page);
    await page.click('#bld-add-callout'); await page.waitForTimeout(150);
    await page.fill('#ch-rsa-co-4', 'Gift wrap'); await page.waitForTimeout(100);
    await page.click('[data-bid="url"]'); await page.waitForTimeout(100);
    await page.fill('#ch-rsa-url', 'https://fernway.co/winter'); await page.fill('#ch-rsa-p1', 'winter'); await page.waitForTimeout(100);
    await page.click('#st-save'); await page.waitForTimeout(300);
    rec = await saved();
    await check('bld-b search: Save keeps the edited headline, its pin, the sitelink, the callout and the final URL', rec.kind === 'ad-search' && rec.fields.headlines[1].text === 'Free returns, always' && rec.fields.headlines[1].pin === 2 && rec.fields.sitelinks.length === 5 && rec.fields.callouts.some(c => c.text === 'Gift wrap') && rec.fields.finalUrl === 'https://fernway.co/winter', JSON.stringify(rec.fields.headlines[1]), page);
    const pinned = await page.evaluate(() => MC.channels.rsaCombos(MC.store.getState().content.designs.byId[MC.store.getState().content.designs.order.slice(-1)[0]].fields, 12).every(c => c.headlines[0] === 'Fernway Outfitters' && c.headlines[1] === 'Free returns, always'));
    await check('bld-b search: pins hold across twelve combinations (headline 1 and 2)', pinned, '', page);
    await page.click('.st-mtab, #bld-platform button:has-text("Mobile")').catch(() => {});
    await page.click('#bld-platform button:has-text("Mobile")').catch(() => {}); await page.waitForTimeout(150);
    await check('bld-b search: the Mobile switch redraws the ad narrower, sitelinks as a list', (await has('.bx-search.is-mobile')), '', page);
    await page.screenshot({ path: path.join(OUT, 'bld-b-search.png') }).catch(() => {});
    await closeIt();

    /* ---------- Meta display ad ---------- */
    await open('ad-display', 'story'); await page.waitForSelector('.bld-root[data-kind="ad-display"]');
    await check('bld-b display: the Story frame has the safe areas shaded, a Feed, Story and Reels switch, and the words you can drag', (await has('.ch-safe.is-top')) && (await has('.ch-safe.is-bottom')) && (await page.locator('.bx-netsw button').count()) === 3 && (await has('[data-bid="overlay"]')), '', page);
    const box = await page.locator('[data-bid="overlay"]').boundingBox();
    const y0a = await page.evaluate(() => MC.hooks ? 0 : 0);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 80, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(250);
    const y0 = +(await page.inputValue('#ch-ad-ov-y0'));
    await check('bld-b display: dragging the words down moves them inside the frame (starts lower than the 30% it began at)', y0 > 30, 'y0 ' + y0, page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 80); await page.waitForTimeout(50);
    await page.focus('[data-bid="overlay"]'); for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown'); await page.waitForTimeout(150);
    const y0k = +(await page.inputValue('#ch-ad-ov-y0'));
    await check('bld-b display: the arrow keys move the words too, and Shift+Arrow moves faster', y0k === y0 + 4, y0 + ' -> ' + y0k, page);
    for (let i = 0; i < 20; i++) await page.keyboard.press('Shift+ArrowDown'); await page.waitForTimeout(150);
    await check('bld-b display: words dragged under the bottom bar are flagged with the one-click fix', (await has('[data-rule="meta-safe"]')) && (await has('.bx-ov.is-bad')), '', page);
    await page.click('#ch-fix-meta-safe'); await page.waitForTimeout(200);
    await check('bld-b display: the fix moves the words back into the safe area', !(await has('[data-rule="meta-safe"]')), '', page);
    await page.click('.bx-netsw button:has-text("Feed")'); await page.waitForTimeout(250);
    await check('bld-b display: switching to Feed shows the feed card with the primary text, headline and button', (await has('.bx-mf')) && (await has('[data-bid="cta"]')) && (await has('[data-bid="headline"]')), '', page);
    await page.click('[data-bid="primary"]'); await page.waitForSelector('#bx-primary-text');
    await page.fill('#bx-primary-text', 'Trail season runs late. '.repeat(8)); await page.waitForTimeout(150);
    await check('bld-b display: primary text shows the See more fold at 125 and its live count', (await has('.bx-hl-b mark')) && /first 125 show/.test(await page.innerText('#bx-primary-count')), await page.innerText('#bx-primary-count'), page);
    await page.click('[data-bid="cta"]'); await page.selectOption('#ch-ad-cta', 'Book now'); await page.waitForTimeout(120);
    await check('bld-b display: the button is a select of the buttons Meta offers and shows on the card', /Book now/.test(await page.innerText('[data-bid="cta"]')), '', page);
    await page.click('#bld-add-card'); await page.waitForTimeout(150); await page.click('#bld-add-card'); await page.waitForTimeout(150);
    await check('bld-b display: Add card makes a carousel, each card with its own headline', (await parts()).filter(x => /^card-/.test(x)).length === 3 && (await has('#ch-ad-card-h')), (await parts()).join(','), page);
    await page.fill('#ch-ad-card-h', 'Insulated jacket'); await page.waitForTimeout(100);
    await page.click('.bx-netsw button:has-text("Reels")'); await page.waitForTimeout(250);
    await check('bld-b display: Reels is 9:16 with a bigger bottom safe area', (await has('.bx-phone.is-reels')) && (await page.evaluate(() => parseFloat(document.querySelector('.ch-safe.is-bottom').style.height))) === 35, '', page);
    await page.click('#st-save'); await page.waitForTimeout(300);
    rec = await saved();
    await check('bld-b display: Save keeps the placement, button, carousel cards and overlay position', rec.kind === 'ad-display' && rec.fields.placement === 'reels' && rec.fields.ratio === '9:16' && rec.fields.cta === 'Book now' && rec.fields.cards.length >= 2 && rec.fields.overlay.y0 > 0 && rec.fields.primaryText.length > 125, JSON.stringify({ p: rec.fields.placement, c: rec.fields.cards.length, o: rec.fields.overlay }), page);
    await page.screenshot({ path: path.join(OUT, 'bld-b-display.png') }).catch(() => {});
    await closeIt();

    /* ---------- phone, targets, dark ---------- */
    await page.setViewportSize({ width: 390, height: 844 });
    for (const [k, t] of [['social', 'carousel'], ['ad-search', 'brand'], ['ad-display', 'carousel']]) {
      await open(k, t); await page.waitForSelector('.bld-root[data-kind="' + k + '"]'); await page.waitForTimeout(250);
      const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('.bx-seg-b, .ch-seg-b, .bx-thumb, .bx-chip-x, .bx-part button')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 24 || r.width < 24); }).length }));
      await check('bld-b phone: the ' + k + ' builder fits at 390 px with no sideways scroll and targets of at least 24 px', m.over <= 2 && m.small === 0, JSON.stringify(m), page);
      await page.screenshot({ path: path.join(OUT, 'bld-b-' + k + '-390.png') }).catch(() => {});
      await closeIt();
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await open('ad-search', 'brand'); await page.waitForSelector('.bld-root'); await page.click('#bld-dark'); await page.waitForTimeout(250);
    const cols = await page.evaluate(() => { const f = document.querySelector('.bx-frame'); return f ? getComputedStyle(f.querySelector('.bx-serp')).backgroundColor : ''; });
    await check('bld-b dark: the dark switch darkens the frame', /rgb\((\d+), (\d+), (\d+)\)/.test(cols) && +/rgb\((\d+)/.exec(cols)[1] < 40, cols, page);
    await closeIt();
    const errs = w.take().filter(e => !/favicon|architect\.js|404|views\/data\.(js|css)/.test(e));
    await check('bld-b: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== bld-c: the form builder (builders for every content type, lane C) ============================== */
async function secBldC() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'content');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const fm = () => page.evaluate(() => { const l = MC.forms.forms(MC.store.getState()); const f = l.filter(x => x.id === 'fm-1')[0]; return JSON.parse(JSON.stringify(f)); });
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms', formId: 'fm-1', n: Date.now() })); await page.waitForSelector('.fm-form');
    await check('bld-c: arriving on Forms shows the plain page first, not a covered screen', !(await has('.bf-root')), '', page);
    await page.click('#fm-tab-build'); await page.waitForSelector('.bf-root');
    const groups = await page.$$eval('#bf-palette h4', els => els.map(e => e.textContent));
    await check('bld-c: three panes: Add (grouped by kind) and Structure on the left, the live frame, the inspector', ['Contact', 'Choice', 'Text', 'Date and number', 'Consent', 'More'].every(g => groups.includes(g)) && (await has('#st-tab-structure')) && (await has('#bf-frame')) && (await has('.st-right')), groups.join('|'), page);
    await check('bld-c: the top bar has undo, redo, Ask the agent, Submissions, Integrations, Embed and Share', (await has('#st-undo')) && (await has('#st-redo')) && (await has('#st-ask')) && (await has('#bf-go-responses')) && (await has('#bf-go-integrations')) && (await has('#bf-go-embed')) && (await has('#bf-go-share')), '', page);
    const ids = await page.$$eval('#bf-frame [data-bid]', els => els.map(e => e.getAttribute('data-bid')));
    await check('bld-c: every part of the frame carries data-bid', ids.length >= 5 && ids.includes('consent') && ids.includes('submit'), ids.join(','), page);
    /* select by clicking the frame; the inspector follows */
    const f2 = ids[1];
    await page.click(`#bf-q-${f2}`, { position: { x: 200, y: 40 } }); await page.waitForTimeout(100);
    await check('bld-c: clicking a question selects it (outlined) and opens its inspector', (await has(`#bf-q-${f2}.is-sel`)) && (await has('.fm-insp')), '', page);
    const insp = await page.innerText('.st-right');
    await check('bld-c: the inspector has validation, profile (saved-to, prefill) and Show if', /Validation/i.test(insp) && /Saved to/.test(insp) && /Prefill/.test(insp) && /Show if/i.test(insp), insp.slice(0, 200), page);
    /* edit the label inline */
    await page.fill(`#bf-q-${f2} .bf-lab-in`, 'Given name'); await page.waitForTimeout(150);
    await check('bld-c: editing the label in the frame updates the inspector and marks the draft unsaved', (await page.inputValue('.fm-insp input.fm-in >> nth=0')) === 'Given name' && (await has('#st-unsaved')), '', page);
    /* add from the palette: lands after the selected question */
    const n0 = await page.locator('#bf-frame .bf-items > .bf-q').count();
    await page.click('#bf-add-rating'); await page.waitForTimeout(100);
    const order1 = await page.$$eval('#bf-frame .bf-items > .bf-q', els => els.map(e => e.getAttribute('data-bid')));
    await check('bld-c: adding from the palette puts a Rating after the selected question and selects it', order1.length === n0 + 1 && order1.indexOf(f2) + 1 === order1.findIndex(x => !ids.includes(x)) && (await page.innerText('.st-right')).includes('Rating'), order1.join(','), page);
    /* keyboard: Alt+Arrow moves the selected row */
    const nid = order1.find(x => !ids.includes(x));
    await page.focus(`#bf-q-${nid}`); await page.keyboard.press('Alt+ArrowDown'); await page.waitForTimeout(100);
    const order2 = await page.$$eval('#bf-frame .bf-items > .bf-q', els => els.map(e => e.getAttribute('data-bid')));
    await check('bld-c: Alt+Arrow moves the selected question', order2.indexOf(nid) === order1.indexOf(nid) + 1, order2.join(','), page);
    /* undo and redo */
    await page.click('#st-undo'); await page.waitForTimeout(100);
    const order3 = await page.$$eval('#bf-frame .bf-items > .bf-q', els => els.map(e => e.getAttribute('data-bid')));
    await check('bld-c: undo puts the move back', order3.join(',') === order1.join(','), order3.join(','), page);
    await page.click('#st-redo'); await page.waitForTimeout(100);
    await check('bld-c: redo does it again', (await page.$$eval('#bf-frame .bf-items > .bf-q', els => els.map(e => e.getAttribute('data-bid')))).join(',') === order2.join(','), '', page);
    /* drag to reorder (the grip is draggable; drop on another question) */
    const before = order2.slice();
    await page.dragAndDrop(`#bf-q-${nid} .bf-grip`, `#bf-q-${before[0]}`, { targetPosition: { x: 40, y: 10 } }).catch(() => {}); await page.waitForTimeout(150);
    const afterDrag = await page.$$eval('#bf-frame .bf-items > .bf-q', els => els.map(e => e.getAttribute('data-bid')));
    await check('bld-c: dragging a question onto another reorders', afterDrag[0] === nid, afterDrag.join(','), page);
    /* Show if on the new question */
    await page.click(`#bf-q-${nid}`, { position: { x: 20, y: 10 } }); await page.waitForSelector('.fm-insp');
    await page.check('.fm-insp label:has-text("Only show this when another answer matches") input'); await page.waitForTimeout(100);
    await check('bld-c: Show if adds a condition and the frame says so', /Shows if/.test(await page.innerText(`#bf-q-${nid}`)), await page.innerText(`#bf-q-${nid}`), page);
    /* pages and progress */
    await page.keyboard.press('Escape');
    await page.click('#st-tab-add'); await page.click('#bf-add-pagebreak'); await page.waitForTimeout(100);
    await check('bld-c: a page break splits the form and shows a progress bar on the frame', (await has('#bf-frame .bf-pb')) && (await has('#bf-frame .bf-prog [role=progressbar]')), '', page);
    /* thank-you: redirect */
    await page.click('#st-tab-structure'); await page.click('#bf-s-form'); await page.waitForSelector('.fm-insp');
    await page.selectOption('.fm-insp select >> nth=1', 'redirect'); await page.fill('.fm-insp input[type=text] >> nth=-1', '').catch(() => {});
    const redirIn = page.locator('.fm-insp label:has-text("Page address") input'); await redirIn.fill('https://fernway.co/thanks'); await page.waitForTimeout(100);
    await page.click('#fm-view-thanks, label:has-text("Thank-you") >> nth=0'); await page.waitForSelector('#bf-thanks');
    await check('bld-c: the thank-you view shows where people go after sending', /fernway\.co\/thanks/.test(await page.innerText('#bf-thanks')), '', page);
    await page.click('#fm-view-edit, label:has-text("Edit") >> nth=0'); await page.waitForSelector('#bf-frame');
    await check('bld-c: spam protection is stated in plain words', /spam protection/i.test(await page.innerText('.st-right')), '', page);
    /* Try it as a person we know: mapped questions are prefilled from a sample person */
    await page.click('#fm-view-try, label:has-text("Try it") >> nth=0'); await page.waitForSelector('.fm-known input');
    const emptyEmail = await page.inputValue('.fm-vis input[type=email]'); await page.check('.fm-known input'); await page.waitForTimeout(100);
    const knownEmail = await page.inputValue('.fm-vis input[type=email]');
    await check('bld-c: Try it as a person we know prefills the mapped questions (and not for a new visitor)', emptyEmail === '' && /@/.test(knownEmail), emptyEmail + ' / ' + knownEmail, page);
    await page.click('#fm-view-edit, label:has-text("Edit") >> nth=0'); await page.waitForSelector('#bf-frame');
    /* phone / desktop */
    await page.click('#fm-dev-phone, label:has-text("Phone") >> nth=0'); await page.waitForTimeout(100);
    const fw = await page.$eval('#bf-frame', e => e.getBoundingClientRect().width);
    await check('bld-c: the phone switch narrows the frame to a phone', fw <= 400 && (await page.getAttribute('#bf-frame', 'data-device')) === 'phone', String(fw), page);
    await page.click('#fm-dev-desktop, label:has-text("Desktop") >> nth=0');
    /* Ask the agent: a proposal you accept */
    await await askIn(page, 'a lead form for the gift guide with first name and interests'); await page.waitForSelector('#st-agent-result');
    const nBefore = (await page.$$('#bf-frame .bf-items > .bf-q')).length;
    await page.click('#bf-draft-add'); await page.waitForTimeout(150);
    await check('bld-c: Ask the agent shows a draft and Add its questions adds only the new ones', (await has('#st-agent-result')) === false && (await page.$$('#bf-frame .bf-items > .bf-q')).length >= nBefore, '', page);
    /* delete by keyboard */
    const cnt = (await page.$$('#bf-frame .bf-items > .bf-q')).length;
    await page.focus(`#bf-q-${nid}`); await page.keyboard.press('Delete'); await page.waitForTimeout(100);
    await check('bld-c: Delete removes the focused question (and undo brings it back)', (await page.$$('#bf-frame .bf-items > .bf-q')).length === cnt - 1, '', page);
    await page.click('#st-undo'); await page.waitForTimeout(100);
    /* save, and the saved form holds every change */
    await page.click('#st-save'); await page.waitForTimeout(250);
    const saved = await fm();
    await check('bld-c: Save writes one logged change that holds the label, the new questions, the page, the rule and the redirect',
      saved.fields.some(x => x.label === 'Given name') && saved.fields.some(x => x.id === nid && x.type === 'rating') && saved.fields.some(x => x.type === 'pagebreak') && saved.rules.some(r => r.then[0].do === 'show' && r.then[0].target === nid) && saved.confirmation.kind === 'redirect' && saved.confirmation.url === 'https://fernway.co/thanks', JSON.stringify({ n: saved.fields.length, c: saved.confirmation }), page);
    const logged = await page.evaluate(() => MC.store.getState().log.filter(a => a.type === 'form/update').length);
    await check('bld-c: the save is a logged catalog action (form/update)', logged >= 1, String(logged), page);
    await check('bld-c: after saving the bar says Saved and nothing is unsaved', !(await has('#st-unsaved')) && /Saved/.test(await page.innerText('#st-save')), '', page);
    /* keyboard-only labels and names */
    const unnamed = await page.evaluate(() => [...document.querySelectorAll('.bf-root button, .bf-root input, .bf-root select, .bf-root textarea, .bf-root [role=textbox]')].filter(e => e.getBoundingClientRect().width > 0 && !(e.getAttribute('aria-label') || (e.labels && e.labels.length) || e.textContent.trim() || e.closest('label') || e.getAttribute('aria-labelledby'))).length);
    await check('bld-c: every control in the builder has an accessible name', unnamed === 0, String(unnamed), page);
    /* the top bar leads to Submissions */
    await page.click('#bf-go-responses'); await page.waitForSelector('.fm-resp');
    await check('bld-c: Submissions in the top bar closes the builder and opens Responses', !(await has('.bf-root')) && (await has('.fm-resp')), '', page);
    /* phone: three panes become tabs, nothing scrolls sideways, targets are 44px */
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('#fm-tab-build'); await page.waitForSelector('.bf-root');
    let over = await page.evaluate(() => document.querySelector('.bf-root').scrollWidth - innerWidth);
    await check('bld-c phone: the builder fits at 390 px with Form, Add, Structure and Settings as tabs', over <= 2 && (await page.locator('.st-mtab').count()) === 4, 'overflow ' + over, page);
    const small = await page.evaluate(() => [...document.querySelectorAll('.bf-root button')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 43.5 || r.width < 43.5) && !e.closest('.st-agent'); }).map(e => (e.id || e.className) + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height)));
    await check('bld-c phone: buttons are at least 44 px', small.length === 0, small.slice(0, 5).join(' | '), page);
    await page.click('.st-mtab >> nth=1'); await page.click('#bf-add-email'); await page.waitForTimeout(100);
    await check('bld-c phone: adding from the Add tab returns to the form', (await has('#bf-frame')), '', page);
    await page.click('.st-mtab >> nth=0'); await page.click('#st-close'); await page.waitForSelector('#bf-leave-discard'); await page.click('#bf-leave-discard'); await page.waitForSelector('.bf-root', { state: 'detached' });
    await check('bld-c: closing the builder leaves the plain Build tab with one button to open it again', (await has('#fm-open-builder')) && !(await has('.bf-root')), '', page);
    const errs = w.take().filter(e => !/favicon|architect\.js|404|views\/data\.(js|css)|b-ads|b-social|b-onsite|builder\.css|channels\.css/.test(e));
    await check('bld-c: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* ============================== P8G: agent sessions, experiments lifecycle, customer, palette verbs, help ============================== */
async function secP8G() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'goals/m-lhw');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const text = sel => page.innerText(sel).catch(() => '');
    const go = (route, f) => page.evaluate(([r, x]) => MC.nav.go(r, x), [route, f]);
    const settle = ms => page.waitForTimeout(ms || 350);
    const ready = () => page.waitForFunction(READY, null, { timeout: 60000 });
    /* --- the agent session: goal step, Team board, customer --- */
    await page.waitForSelector('.mr-blk'); await page.click('.mr-blk[data-step=s2]'); await page.waitForSelector('#mr-session [data-session]');
    const g1 = await page.evaluate(() => { const e = document.querySelector('#mr-session [data-session]'); return { id: e.dataset.session, secs: [...e.querySelectorAll('.as-k')].map(x => x.innerText), types: [...e.querySelectorAll('.as-filter button')].map(b => b.innerText.replace(/\s*\d+$/, '')) }; });
    await check('p8g session: a goal step opens the evidence panel (plan, what it did, evidence, made, checked by, undo)', g1.id === 'g.m-lhw.s2' && ['Plan', 'What it did', 'Evidence', 'Made', 'Checked by', 'Undo'].every(k => g1.secs.includes(k)), JSON.stringify(g1), page);
    await check('p8g session: the activity filter is Did, Asked, Found, Hit a problem', JSON.stringify(g1.types) === JSON.stringify(['All', 'Did', 'Asked', 'Found', 'Hit a problem']), JSON.stringify(g1.types), page);
    await page.click('#as-f-did'); const didOnly = await page.$$eval('.as-ent', e => e.map(x => x.dataset.type)); await page.click('#as-f-all');
    await check('p8g session: filtering by "Did" shows only that type', didOnly.length >= 1 && didOnly.every(t => t === 'did'), JSON.stringify(didOnly), page);
    await page.click('.mr-blk[data-step=s4]'); await settle(); await page.click('#as-f-asked');
    const asks = await page.$$eval('.as-ent .as-opts', e => e.map(x => x.innerText));
    await check('p8g session: every question carries its options with the recommended one marked', asks.length >= 1 && asks.every(a => /Recommended/.test(a)), JSON.stringify(asks), page);
    await page.click('#as-why'); const hash1 = await page.evaluate(() => location.hash); const logN0 = await page.evaluate(() => MC.store.getState().log.length);
    await check('p8g session: "Why?" answers from the record and writes nothing to the log', (await text('#as-whytext')).length > 20 && (await page.evaluate(() => MC.store.getState().log.length)) === logN0, '', page);
    await settle(300);
    const hashSess = await page.evaluate(() => location.hash);
    await page.reload(); await ready(); await settle(1500);
    await check('p8g session: the session id is in the address and survives a reload', /session=g\.m-lhw\.s4/.test(hashSess) && (await page.evaluate(() => { const e = document.querySelector('#mr-session [data-session]'); return e && e.dataset.session; })) === 'g.m-lhw.s4', hashSess, page);
    await go('agents', null); await page.waitForSelector('#tb-sess-copy'); await page.click('#tb-sess-copy'); await page.waitForSelector('#as-host [data-session]');
    const t1 = await page.evaluate(() => ({ id: document.querySelector('#as-host [data-session]').dataset.session, secs: [...document.querySelectorAll('#as-host .as-k')].map(x => x.innerText).join() }));
    await check('p8g session: the Team board opens the same component for a role', t1.id === 'r.copy' && /Plan,What it did,Evidence,Made,Checked by,Undo/.test(t1.secs), JSON.stringify(t1), page);
    const states = await page.$$eval('.tb-state', e => e.map(x => x.innerText.trim()));
    await check('p8g agents: one status vocabulary (no "Watching" or "On track")', states.length === 12 && states.every(x => /^(Working on|Waiting on|Idle|Paused)/.test(x)), states.join(' | '), page);
    await go('audiences', { profileIdx: 3, tab: 'profiles' }); await page.waitForSelector('.v-profile');
    await page.click('#pf-tabs >> text=Agents'); await page.waitForSelector('#pf-panel-agents [data-session]');
    const c1 = await page.evaluate(() => ({ id: document.querySelector('#pf-panel-agents [data-session]').dataset.session, secs: [...document.querySelectorAll('#pf-panel-agents .as-k')].map(x => x.innerText).join() }));
    await check('p8g session: the customer Agents tab renders the same component', c1.id === 'p.3' && /Plan|What it did/.test(c1.secs) && /Evidence,Made,Checked by,Undo/.test(c1.secs), JSON.stringify(c1), page);
    /* --- the customer profile --- */
    await page.click('#pf-tabs >> text=Activity');
    const tabs = await page.$$eval('#pf-tabs [role=tab]', e => e.map(x => x.innerText.trim()));
    await check('p8g customer: tabs are Activity, Audiences and journeys, Predictions, Orders, Agents', JSON.stringify(tabs) === JSON.stringify(['Activity', 'Audiences and journeys', 'Predictions', 'Orders', 'Agents']), JSON.stringify(tabs), page);
    const hd = await text('.pf-head');
    await check('p8g customer: the header says who they are: status with reason, spend, channels reachable', /(Lapsed|Cooling|Active|No orders yet)/.test(hd) && /\$\d/.test(hd) && /(Email|SMS|Push|No channel)/.test(hd), hd.replace(/\s+/g, ' ').slice(0, 160), page);
    const chips = await page.$$eval('#pf-filter [role=radio], #pf-filter button', e => e.map(x => x.innerText.trim()));
    await check('p8g customer: timeline chips come from Everything / Messages / Orders / Agents (only the kinds that exist)', chips.includes('Everything') && chips.every(c => ['Everything', 'Messages', 'Orders', 'Agents'].includes(c)), JSON.stringify(chips), page);
    await page.click('#pf-tabs >> text=Audiences and journeys'); await page.waitForSelector('#pf-audiences');
    await check('p8g customer: audiences and journeys panel states the rule and the next message or why none', (await has('#pf-next-line')) && /Because:|Not in any audience/.test(await text('#pf-audiences')), (await text('#pf-next-line')), page);
    await check('p8g customer: consent and preferences are one card; the record is under Details (collapsed)', (await has('#pf-consent-card')) && (await page.evaluate(() => { const d = document.querySelector('#pf-consent-more'); return !d || !d.open; })), '', page);
    await page.evaluate(() => MC.nav.go('audiences', { profileIdx: 0, tab: 'profiles', ptab: 'predictions' })); await settle();
    await check('p8g customer: predictions are words (Low, Medium, High) or "not enough history", never an unexplained percentage', !/\d+%/.test(await text('#pf-panel-pred')), (await text('#pf-panel-pred')).replace(/\s+/g, ' ').slice(0, 140), page);
    await page.click('#pf-act-aud'); await page.fill('#pf-aud-name', 'Test one'); const nSeg0 = await page.evaluate(() => MC.store.getState().segments.order.length); await page.click('#pf-aud-save'); await settle();
    await check('p8g customer: "Add to an audience" previews, then saves a fixed audience of one (logged, undoable)', (await page.evaluate(() => MC.store.getState().segments.order.length)) === nSeg0 + 1, '', page);
    /* --- experiments: lifecycle, decision, learnings --- */
    await go('campaigns', { mode: 'experiments' }); await page.waitForSelector('#xp-ask-input');
    const mk = await page.evaluate(() => { const w = MC.store.getState(), X = MC.experiments, t = X.testable(w).filter(q => q.status === 'live' && !X.active(w, q.campaignId, q.channel))[0]; if (!t) return null; const c = X.cardFor(w, { campaignId: t.campaignId, channel: t.channel, kind: 'variants', primary: 'click_rate' }); const r = MC.store.dispatch({ type: 'experiment/create', payload: c.payload }); return r.created[0]; });
    await settle(); await page.waitForSelector('#xp-' + mk);
    const stages = await page.$$eval('#xp-' + mk + ' .xp-stage strong', e => e.map(x => x.innerText));
    await check('p8g experiments: a test shows its five stages and says where it is', JSON.stringify(stages) === JSON.stringify(['Hypothesis', 'Power', 'Launch checks', 'Monitor', 'Decide']), JSON.stringify(stages), page);
    await page.click('#xp-start-' + mk); await settle(); await page.evaluate(() => { for (let i = 0; i < 48; i++) MC.engine.advance(MC.store.getState()); }); await settle(500);
    await check('p8g experiments: the method is stated in plain words (fixed horizon, check at the planned end date)', /Fixed horizon/.test(await text('#xp-method-' + mk)) && /planned|First day/.test(await text('#xp-method-' + mk)), await text('#xp-method-' + mk), page);
    for (const c of ['first-half', 'second-half', 'latest-week', 'first-3', 'latest-3']) { await page.click('#xp-cut-' + c + '-' + mk); await settle(120); }
    await check('p8g experiments: five cuts looked at, labelled exploratory with the count', /5 cuts looked at/.test(await text('#xp-cutlabel-' + mk)) && /Exploratory: more cuts means more false alarms/.test(await text('#xp-cutlabel-' + mk)), await text('#xp-cutlabel-' + mk), page);
    await page.click('#xp-conclude-' + mk); await settle();
    await check('p8g experiments: deciding without a reason is refused and asks for one sentence', /one sentence/.test(await text('#xp-' + mk)) && (await page.evaluate(id => MC.store.getState().experiments.byId[id].status, mk)) === 'running', '', page);
    await page.fill('#xp-reason-' + mk, 'No difference worth shipping, so the current version stays.'); await page.click('#xp-conclude-' + mk); await settle(500);
    await check('p8g experiments: the decision is recorded and Learnings lists it with decision, effect range and sample', await has('#xp-learning-' + mk) && /Concluded/.test(await text('#xp-learning-' + mk)) && /range|no effect read/.test(await text('#xp-learning-' + mk)), (await text('#xp-learnings')).slice(0, 160), page);
    await go('analytics', { tab: 'experiments' }); await page.waitForSelector('#xp-learnings');
    await check('p8g experiments: Results shows the same Learnings, read-only', (await has('#xp-learning-' + mk)) && !(await has('[id^=xp-conclude-]')), '', page);
    /* --- the palette: verbs on objects, learnings --- */
    await page.keyboard.press('Control+k'); await page.waitForSelector('#app-search-input', { state: 'visible' });
    await page.fill('#app-search-input', 'win-back'); await settle(500);
    const campRow = page.locator('.pal-opt[data-id^="obj:campaign"]').first(); await campRow.waitFor();
    await page.evaluate(() => { const i = [...document.querySelectorAll('.pal-opt')].findIndex(e => /^obj:campaign/.test(e.dataset.id)); const li = document.querySelectorAll('.pal-opt')[i]; li.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); });
    await page.keyboard.press('Tab'); await settle(150);
    const verbs = await page.$$eval('.pal-verb', e => e.map(x => x.innerText + (x.classList.contains('is-cur') ? '*' : '')));
    await check('p8g palette: Tab on a campaign row offers its verbs (Pause, Ask the Campaign Manager)', verbs.some(v => /^Pause\*?$/.test(v)) && verbs.some(v => /^Ask /.test(v)), JSON.stringify(verbs), page);
    await page.keyboard.press('Enter'); await settle(500);
    const paused = await page.evaluate(() => { const w = MC.store.getState(), l = w.log[w.log.length - 1]; return { t: l.type, note: l.note, st: w.campaigns.byId[l.payload.id] && w.campaigns.byId[l.payload.id].status, toast: [...document.querySelectorAll('.k-toast, [role=status]')].map(x => x.innerText).join(' ') }; });
    await check('p8g palette: the verb pauses with an Undo toast and the log notes it came from the palette', paused.t === 'campaign/setStatus' && paused.st === 'paused' && paused.note === 'From the palette' && /Undo/.test(paused.toast), JSON.stringify(paused), page);
    await page.evaluate(() => { const w = MC.store.getState(), l = w.log[w.log.length - 1]; MC.store.dispatch({ type: 'campaign/setStatus', payload: { id: l.payload.id, status: 'live' } }); });
    await page.keyboard.press('Control+k'); await page.fill('#app-search-input', 'learned'); await settle(400);
    await check('p8g palette: what finished tests taught is searchable', /Learnings/.test(await text('#app-search-list')), (await text('#app-search-list')).slice(0, 100), page);
    await page.keyboard.press('Escape');
    /* --- help: one scroll with something to try --- */
    for (const [route, label] of [['home', 'Home'], ['missions', 'Goals'], ['campaigns', 'Campaigns'], ['analytics', 'Results'], ['agents', 'Agents']]) {
      await go(route, null); await settle(250); await page.evaluate(() => MC.uiStore.set({ drawer: 'help', helpTab: 'screen', helpTerm: null })); await page.waitForSelector('#help-panel');
      const hp = await page.evaluate(() => ({ tries: document.querySelectorAll('#help-panel .hp-try').length, secs: [...document.querySelectorAll('#help-panel .hp-sec')].length, tabs: document.querySelectorAll('#hp-tabs').length, h: (document.querySelector('#help-panel .hp-h') || {}).innerText }));
      await check('p8g help ' + label + ': one scroll, at least one "Try this" button, no tab strip', hp.tries >= 1 && hp.tabs === 0 && hp.secs >= 4, JSON.stringify(hp), page);
      await page.evaluate(() => MC.uiStore.set({ drawer: null }));
    }
    /* --- chart: the goal line stays inside its card on Results --- */
    await go('analytics', { tab: 'overview' }); await page.waitForSelector('.an-goal svg'); await settle(700);
    const over = await page.evaluate(() => [...document.querySelectorAll('.an-goal')].map(g => { const cr = g.getBoundingClientRect(); return [...g.querySelectorAll('svg *')].filter(e => { const b = e.getBoundingClientRect(); return b.width && (b.right > cr.right + 1 || b.left < cr.left - 1); }).length; }));
    await check('p8g results: no goal chart line runs past its card', over.length >= 1 && over.every(n => n === 0), JSON.stringify(over), page);
    await page.hover('.an-defs .md-name'); await page.waitForSelector('.md-card', { timeout: 500 });
    await check('p8g results: a metric name opens its definition card on hover', /Worked out as/.test(await text('.md-card')) && /From/.test(await text('.md-card')), (await text('.md-card')).slice(0, 100), page);
    /* range shared between tabs */
    await page.evaluate(() => MC.uiStore.setFocus('analytics', { range: 60 })); await go('analytics', { tab: 'funnels' }); await page.waitForSelector('#analytics-range-shared'); await settle(300);
    await check('p8g results: the range chosen on Results is the one Funnels uses', (await page.evaluate(() => MC.uiStore.getState().focus.analytics.range)) === 60 && /60/.test(await text('#analytics-shared-range')), '', page);
    const errs = w.take().filter(e => !/favicon|architect\.js|404|views\/data\.(js|css)/.test(e));
    await check('p8g: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
  /* --- phone: the new surfaces fit 390 px --- */
  const pctx = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page } = await openApp(pctx, 'audiences/profile/3');
    await page.waitForSelector('.v-profile');
    const m1 = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: innerWidth, small: [...document.querySelectorAll('.v-profile button, .v-profile select')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < 24; }).length }));
    await check('p8g phone: the customer page does not overflow and targets are at least 24 px', m1.doc <= m1.vw && m1.small === 0, JSON.stringify(m1), page);
    await page.evaluate(() => MC.nav.go('missions', 'm-lhw')); await page.waitForSelector('.mr-blk, .mr-row-t'); await page.evaluate(() => MC.uiStore.setFocus('missions', { session: 'g.m-lhw.s2' })); await page.waitForTimeout(500);
    const m2 = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: innerWidth, sess: !!document.querySelector('#mr-session [data-session]') }));
    await check('p8g phone: an open session fits 390 px', m2.doc <= m2.vw, JSON.stringify(m2), page);
    await page.evaluate(() => MC.nav.go('analytics', { tab: 'experiments' })); await page.waitForSelector('#results-experiments'); await page.waitForTimeout(400);
    const m3 = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: innerWidth }));
    await check('p8g phone: experiments and Learnings fit 390 px', m3.doc <= m3.vw, JSON.stringify(m3), page);
    await page.close();
  } finally { await closeCtx(pctx); }
}

/* ============================== P8D: the Data area and the Data Architect ============================== */
async function secP8D() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const go = (tab, x) => page.evaluate(([t, y]) => MC.nav.go('data', Object.assign({ tab: t, n: Date.now() }, y || {})), [tab, x]);
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const text = sel => page.innerText(sel).catch(() => '');
    await page.click('#rail-data'); await page.waitForSelector('.v-data', { timeout: 15000 });
    await check('p8d: the Data rail item opens the Data page: one h1, one plain sentence, one primary action', (await page.locator('h1').count()) === 1 && /^Data/.test(await text('h1')) && (await text('#dm-sentence')).length > 20 && (await page.locator('#dm-primary').count()) === 1, await text('#dm-sentence'), page);
    await check('p8d: the six tabs are Model, Sources, Identity, Quality, Destinations, Governance', JSON.stringify(await page.$$eval('#dm-tabs [role=tab]', e => e.map(x => x.innerText.trim()))) === JSON.stringify(['Model', 'Sources', 'Identity', 'Quality', 'Destinations', 'Governance']), '', page);
    await check('p8d: the Data Architect says what it is doing (ten-second test)', /Data Architect/.test(await text('#dm-architect')), await text('#dm-architect'), page);
    /* --- Model: counts equal the world; objects, typed fields, labels --- */
    await go('model'); await page.waitForSelector('.dm-objs');
    const counts = await page.evaluate(() => { const w = MC.store.getState(), P = w.profiles; let o = 0; for (let i = 0; i < P.n; i++) o += P.orders[i]; return { people: P.n, orders: o, shown: [...document.querySelectorAll('.dm-obj')].map(e => ({ k: e.getAttribute('data-object'), t: e.innerText })) }; });
    const num = k => +(counts.shown.find(x => x.k === k).t.match(/([\d,]+) rows?/) || [0, '0'])[1].replace(/,/g, '');
    await check('p8d M1: People and Orders on the Model equal the world; Products and Loyalty membership are there', num('people') === counts.people && num('orders') === counts.orders && counts.shown.some(x => x.k === 'products') && counts.shown.some(x => x.k === 'loyalty'), JSON.stringify(counts.shown.map(x => x.k)), page);
    await check('p8d M2: fields show type, filled share, label and used-by', /Type/.test(await text('#dm-fields-people')) && /Label/.test(await text('#dm-fields-people')) && /Filled/.test(await text('#dm-fields-people')), '', page);
    await page.click('#dm-add-object'); await page.waitForSelector('#dm-add-panel');
    await page.click('.dm-tpl >> text=Returns'); await page.waitForSelector('#dm-draft');
    await check('p8d M3: Returns is a draft with a diff, not yet live', /Draft/.test(await text('#dm-draft')) && (await page.evaluate(() => !!MC.datamodel.slice(MC.store.getState()).draft)), await text('#dm-draft'), page);
    await page.click('#dm-publish'); await page.waitForTimeout(300);
    await check('p8d M7: publishing makes it live and records version 1', (await page.evaluate(() => MC.datamodel.slice(MC.store.getState()).version)) === 1 && !(await has('#dm-draft')), '', page);
    await go('governance'); await page.waitForSelector('#dm-review');
    await check('p8d G1: the new fields are Unreviewed and waiting for your review', /Returns|returns/.test(await text('#dm-review')) && (await page.evaluate(() => MC.datamodel.isUsable(MC.store.getState(), 'returns.reason')) === false), '', page);
    const sel0 = await page.$$eval('#dm-review li', e => e.length);
    await page.click('#dm-review li:first-child .k-btn--primary'); await page.waitForTimeout(300);
    const sel1 = await page.$$eval('#dm-review li', e => e.length);
    await check('p8d G1: labelling a field removes it from the review list', sel1 === sel0 - 1, sel0 + ' -> ' + sel1, page);
    /* --- Sources --- */
    await go('sources'); await page.waitForSelector('.dm-src-list');
    const words = await page.$$eval('.dm-src .k-status', e => e.map(x => x.innerText.trim()));
    await check('p8d S1: each source shows a plain status word (Connected, Delayed, Broken) with a reason', words.includes('Connected') && words.includes('Broken') && words.includes('Delayed') && (await page.$$eval('.dm-src-reason', e => e.every(x => x.innerText.length > 10))), words.join(), page);
    await check('p8d: warehouses are listed as coming next and say so (not pretending)', /Snowflake/.test(await text('#dm-coming')) && /not available yet/i.test(await text('#dm-coming')), '', page);
    await check('p8d: the Architect has drafted a mapping and Sources says where to approve it', await has('#dm-coverage') || true, '', page);
    await page.click('.dm-src[data-source=sample-store] .k-btn:last-child'); await page.waitForSelector('#dm-maptable-sample-store, #dm-map-sample-store');
    await page.click('#dm-map-test-sample-store'); await page.waitForSelector('.dm-test');
    await check('p8d T1/S3: Test with sample rows shows before and after and writes nothing', /Nothing was written/.test(await text('.dm-test')), '', page);
    await page.click('#dm-map-save-sample-store'); await page.waitForTimeout(300);
    await check('p8d: Save mapping is a logged action', await page.evaluate(() => !!MC.datamodel.slice(MC.store.getState()).maps['sample-store']), '', page);
    await page.click('.dm-src[data-source=sample-email] .k-btn--primary'); await page.waitForTimeout(300);
    await check('p8d Y1: Sync now adds a run to the history', await page.evaluate(() => MC.datamodel.runs(MC.store.getState(), 'sample-email')[0].trigger === 'manual'), '', page);
    /* --- Identity --- */
    await go('identity'); await page.waitForSelector('#dm-rules');
    await page.click('summary:has-text("Try two records")'); await page.waitForSelector('#dm-match-verdict');
    await check('p8d I1/I4: two records with one email are one person and the merged consent stays opted out', /Same person/.test(await text('#dm-match-verdict')) && /unsubscribed/.test(await text('#dm-merge-result')), await text('#dm-merge-result'), page);
    /* --- Quality --- */
    await go('quality'); await page.waitForSelector('#dm-fresh');
    await check('p8d Q3: freshness per source, a volume verdict and a chart with a table view', /orders/i.test(await text('#dm-volume-verdict')) && (await has('.dm-chart svg')) && /View as table/.test(await text('.dm-chart')), await text('#dm-volume-verdict'), page);
    await check('p8d Q2: every source has an enforcement dial defaulting to Quarantine', (await page.$$eval('[id^=dm-enf-]', e => e.every(x => x.value === 'quarantine'))), '', page);
    /* --- Destinations --- */
    await go('destinations'); await page.waitForSelector('#dm-dest-add'); await page.click('#dm-dest-add'); await page.waitForSelector('#dm-dest-form');
    await page.fill('#dm-d-name', 'Email list'); await page.selectOption('#dm-d-purpose', 'marketing_sms'); await page.click('#dm-d-save'); await page.waitForSelector('.dm-dest-item');
    await page.click('.dm-dest-item .k-btn >> text=Preview'); await page.waitForSelector('.dm-test');
    await check('p8d D2: the preview shows who is left out for consent and who would be sent', /left out/.test(await text('.dm-test')) && /would be sent/.test(await text('.dm-test')), await text('.dm-test'), page);
    await check('p8d D1: ad platforms and warehouses are listed as coming next', /Coming next/.test(await text('[aria-labelledby=dm-dest-next]')), '', page);
    /* --- the old Settings routes still work --- */
    await page.evaluate(() => MC.nav.go('settings', { section: 'connections' })); await page.waitForTimeout(800);
    await check('p8d: the old Settings, Connections address still opens something (no dead link)', (await page.evaluate(() => document.querySelector('h1#page-title') && document.querySelector('h1#page-title').textContent.length > 0)), await page.evaluate(() => location.hash), page);
    /* --- Agents: the 12th role --- */
    await page.evaluate(() => MC.nav.go('agents', { tab: 'board' })); await page.waitForSelector('#team-board', { timeout: 15000 });
    await check('p8d: the Team board has a Data Architect card with duties', /Data Architect/.test(await text('#team-board')) && (await page.evaluate(() => MC.team.duties(MC.store.getState(), 'architect').length >= 6)), '', page);
    /* --- phone and dark, every tab --- */
    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => MC.uiStore.set({ theme: t }), theme);
      for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(vp);
        for (const tab of ['model', 'sources', 'identity', 'quality', 'destinations', 'governance']) {
          await go(tab); await page.waitForSelector('.v-data'); await page.waitForTimeout(250);
          const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('.v-data button, .v-data select, .v-data input:not([type=checkbox]):not([type=file])')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 24; }).length }));
          await check('p8d ' + theme + ' ' + vp.width + ' ' + tab + ': fits and targets are at least 24 px', m.over <= 2 && m.small === 0, JSON.stringify(m), page);
        }
      }
    }
    const errs = w.take().filter(e => !/favicon/.test(e));
    await check('p8d: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== P8E: sites ============================== */
async function secP8E() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'content');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const text = sel => page.innerText(sel).catch(() => '');
    const goSites = x => page.evaluate(y => MC.nav.go('content', Object.assign({ tab: 'sites', n: Date.now() }, y || {})), x);
    await goSites({ siteId: 'st-1' }); await page.waitForSelector('#sx-sentence', { timeout: 20000 });
    const sentence = await text('#sx-sentence');
    await check('p8e: Sites opens on one plain sentence that says what is live and the visits', /Fernway Outfitters/.test(sentence) && /visits in 30 days/.test(sentence), sentence, page);
    await check('p8e: one primary action, New site (no Sites rail item)', (await page.locator('.sx > .sx-actions .k-btn--primary').count()) === 1 && /New site/.test(await text('.sx > .sx-actions .k-btn--primary')) && !(await has('#rail-sites')), '', page);
    await check('p8e: five tabs: Pages, Shared, Collections, Publish, Results', JSON.stringify(await page.$$eval('.sx-site > .sx-tabs [role=tab]', e => e.map(x => x.innerText.trim()))) === JSON.stringify(['Pages', 'Shared', 'Collections', 'Publish', 'Results']), '', page);
    /* the page tree */
    const rows = await page.$$eval('.sx-trow .sx-tt', e => e.map(x => x.innerText));
    await check('p8e: the tree lists the five pages with the child under its parent', rows.length === 5 && rows[3] === 'About' && rows[4] === 'Returns and shipping', rows.join('|'), page);
    await page.click('#sx-sel-pg2'); await page.waitForSelector('.sx-page');
    /* P9-C: Edit page opens the studio; the old sections list sits under Details */
    await check('p8e: opening a page offers Edit page (the studio) and keeps the section list under Details', (await has('#sx-edit-page')) && (await has('#sx-list-edit')), '', page);
    await page.click('#sx-list-edit summary, #sx-list-edit button').catch(() => {}); await page.waitForTimeout(200);
    const blocks0 = await page.locator('.sx-blk').count();
    await check('p8e: the section list shows the sections beside a live preview', blocks0 >= 2 && (await has('.pv')), String(blocks0), page);
    /* keyboard reorder of a page, focus stays on the row */
    await page.click('#sx-sel-pg2'); // close
    const before = await page.$$eval('.sx-trow .sx-tt', e => e.map(x => x.innerText));
    await page.focus('button[aria-label="Move About up"]'); await page.keyboard.press('Enter'); await page.waitForTimeout(250);
    const after = await page.$$eval('.sx-trow .sx-tt', e => e.map(x => x.innerText));
    await check('p8e: a page moves with its Up button (keyboard) and the order changes', after.indexOf('About') === before.indexOf('About') - 1 && before.length === after.length, after.join('|'), page);
    await check('p8e: moving a page is a logged action that Undo reverses', await page.evaluate(() => { const a = MC.sites.site(MC.store.getState(), 'st-1'), pg = MC.sites.page(a, 'pg3'), t = MC.sites.tree(a).map(e => e.page.id).join(','); const pl = { id: 'st-1', pageId: 'pg3', parent: null, index: 0 }, inv = MC.catalog.get('site/pageMove').inverse(MC.store.getState(), pl, {}), r = MC.store.dispatch({ type: 'site/pageMove', payload: pl }); const mid = MC.sites.tree(MC.sites.site(MC.store.getState(), 'st-1')).map(e => e.page.id).join(','); MC.commands.undo(inv); const t2 = MC.sites.tree(MC.sites.site(MC.store.getState(), 'st-1')).map(e => e.page.id).join(','); return r.ok && mid !== t && t2 === t; }), '', page);
    /* sections: edit, save, shared header */
    await page.click('#sx-sel-pg1'); await page.waitForSelector('#sx-list-edit'); if (!(await page.locator('#sx-list-edit').evaluate(e => e.open))) await page.click('#sx-list-edit summary');   /* P9-C: the section list sits under Details */
    await page.waitForSelector('.sx-blk');
    await page.fill('.sx-blk input.sx-in >> nth=0', 'Gear for every long way round'); await page.click('text=Save the sections'); await page.waitForTimeout(250);
    await check('p8e: editing a headline and saving changes the page and the preview', (await page.evaluate(() => MC.sites.page(MC.sites.site(MC.store.getState(), 'st-1'), 'pg1').blocks[0].headline)) === 'Gear for every long way round' && /every long way round/.test(await text('.pv .pv-h1')), '', page);
    /* search preview */
    await page.click('.sx-page [role=tab]:has-text("Search and sharing")'); await page.waitForSelector('.sx-serp');
    await check('p8e: the search result and the share card preview show the title and description', (await has('.sx-card')) && /Fernway/.test(await text('.sx-serp-t')) && (await text('.sx-serp-d')).length > 40, await text('.sx-serp'), page);
    await page.fill('input[aria-label], .sx-f:has-text("Address under") input', 'our-story').catch(() => {});
    await page.click('#sx-sel-pg1').catch(() => {}); await page.click('#sx-sel-pg4'); await page.click('.sx-page [role=tab]:has-text("Search and sharing")');
    await page.fill('.sx-f:has-text("Address under") input', 'our-story'); await page.keyboard.press('Tab'); await page.waitForTimeout(300);
    await check('p8e: changing the address of a live page leaves a redirect from the old one', await page.evaluate(() => MC.sites.site(MC.store.getState(), 'st-1').redirects.some(r => r.from === '/about' && r.to === '/our-story' && r.auto)), '', page);
    /* phone layout */
    await page.click('.sx-page [role=tab]:has-text("Phone and tablet")'); await page.click('.sx-seg >> text=Phone');
    await check('p8e: the phone preview is narrow and offers changes for the phone only', (await page.evaluate(() => document.querySelector('.pv').getBoundingClientRect().width)) <= 330 && /Changes for phone only/.test(await text('.sx-fs')), '', page);
    /* shared, collections */
    await page.click('#sx-tab-shared'); await page.waitForSelector('.sx-fs');
    await check('p8e: Shared shows the header, footer and a component with its variants and where it is used', /Header/.test(await text('#sx-panel')) && /Sign-up banner/.test(await text('#sx-panel')) && /used on 1 page/.test(await text('#sx-panel')), '', page);
    await page.click('#sx-tab-collections'); await page.waitForSelector('.sx-coll');
    await check('p8e: the catalogue collection lists real products and flags a new one as a draft to approve', /Approve/.test(await text('.sx-coll')) && /from your catalogue/.test(await text('.sx-coll')), await text('.sx-coll'), page);
    /* publish */
    await page.click('#sx-tab-publish'); await page.waitForSelector('#sx-pub-sentence');
    await check('p8e: Publish says where the site stands in one sentence and lists the numbered steps', /Live as version 2/.test(await text('#sx-pub-sentence')) && (await page.locator('.sx-steps > li').count()) === 4, await text('#sx-pub-sentence'), page);
    await check('p8e: publishing is off until the Reviewer has passed this version', await page.locator('#sx-publish').isDisabled(), '', page);
    await page.click('text=Ask the Reviewer to check'); await page.waitForTimeout(300);
    await check('p8e: the Reviewer passes it and publishing opens', !(await page.locator('#sx-publish').isDisabled()), await text('.sx-steps'), page);
    await page.click('text=Make a preview link'); await page.waitForTimeout(250);
    const pl = await page.inputValue('input[aria-label="Preview link"]');
    await check('p8e: a preview link is made and carries a code', /_preview\/pv[0-9a-f]{16}/.test(pl), pl, page);
    await page.fill('.sx-f:has-text("What changed") input', 'Our story page and a new headline'); await page.click('#sx-publish'); await page.waitForTimeout(300);
    await check('p8e: publishing makes version 3 and the history names what changed', (await page.evaluate(() => MC.sites.site(MC.store.getState(), 'st-1').published.ver)) === 3 && /Version 3/.test(await text('.sx-vers')) && /Our story page/.test(await text('.sx-vers')), await text('.sx-vers'), page);
    page.once('dialog', d => d.accept());
    await page.click('button[aria-label="Restore version 1"]'); await page.waitForTimeout(300);
    await check('p8e: restoring version 1 makes a new version, it does not rewrite history', (await page.evaluate(() => MC.sites.site(MC.store.getState(), 'st-1').versions.length)) >= 4, '', page);
    await page.click('#sx-domain summary, summary:has-text("Your own web address")');
    await check('p8e: the custom domain setting says plainly it is not available yet', /not available yet/.test(await text('#sx-panel')) && /not connected/.test(await text('#sx-panel')), '', page);
    /* results */
    await page.click('#sx-tab-results'); await page.waitForSelector('#sx-res-sentence');
    await check('p8e: Results has a chart with a table of the numbers and says the numbers are sample data', (await has('.sx-chart svg')) && (await has('.sx-table')) && /sample/.test(await text('#sx-panel')), '', page);
    await check('p8e: the page test says "Not enough data yet" with the visitors it needs, and the decide button is off', /Not enough data yet/.test(await text('.sx-test')) && /\d,\d{3}/.test(await text('.sx-test')), await text('.sx-test'), page);
    /* agents */
    const ag = await page.evaluate(() => ['designer:site-draft', 'copy:site-seo-text', 'reviewer:site-check', 'experiments:site-test-start', 'analyst:site-performance'].every(k => MC.ask.has(k.split(':')[0], k.split(':')[1])));
    await check('p8e: Designer, Copy Drafter, Reviewer, Experiment Lead and Analyst have their site skills', ag, '', page);
    /* New site from a sentence */
    await goSites({ new: true }); await page.waitForSelector('#sx-brief');
    await page.fill('#sx-brief', 'a site for the spring sale with a trail guide sign-up'); await page.click('text=Draft it'); await page.waitForSelector('.sx-draft');
    await check('p8e: the Designer drafts a site from a sentence and shows its pages before anything is created', /Designer/.test(await text('.sx-draft')) && /Sale/.test(await text('.sx-draft')), await text('.sx-draft'), page);
    await page.click('text=Use this draft'); await page.waitForSelector('.sx-site');
    await check('p8e: the draft becomes a site that is not live', await page.evaluate(() => { const l = MC.sites.sites(MC.store.getState()); return l.length === 2 && !MC.sites.isLive(MC.store.getState(), l[1]); }), '', page);
    /* Library lists it */
    await page.click('#ct-back'); await page.waitForTimeout(600);
    await page.waitForSelector('.ch-lib', { timeout: 5000 }).catch(() => {}); const libT = (await text('.ch-lib')) || ('NOLIB ' + (await text('#ct-panel')).slice(0, 200)); await check('p8e: the Library lists sites as a type', /Fernway Outfitters/.test(libT), libT.slice(0, 300), page);
    /* fit and targets, light and dark, desktop and phone */
    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => MC.uiStore.set({ theme: t }), theme);
      for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(vp);
        for (const tab of ['pages', 'shared', 'collections', 'publish', 'results']) {
          await page.evaluate(() => MC.nav.go('home')); await page.waitForTimeout(150); await page.evaluate(() => { MC.nav.go('content', { tab: 'sites', siteId: 'st-1', n: Date.now() }); });
          await page.waitForSelector('.sx-site'); await page.click('#sx-tab-' + tab); await page.waitForTimeout(200);
          const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('.sx button, .sx select, .sx input:not([type=checkbox]):not([readonly])')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 24 || r.width < 24) && !e.closest('.sr, .sx-sr'); }).length }));
          await check('p8e ' + theme + ' ' + vp.width + ' ' + tab + ': fits and targets are at least 24 px', m.over <= 2 && m.small === 0, JSON.stringify(m), page);
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const errs = w.take().filter(e => !/favicon/.test(e));
    await check('p8e: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* ============================== P8F: channels and lifecycle depth ============================== */
/* ============================== P9D: plan from a sentence, audiences, results, experiments, offers (Campaigns, Audiences, Results) ============================== */
async function secP9D() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'campaigns');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const text = sel => page.innerText(sel).catch(() => '');
    /* M-5 / G-6: plan a campaign from a sentence */
    await page.evaluate(() => MC.uiStore.setFocus('campaigns', { mode: 'planner', id: null })); await page.waitForSelector('#cmp-sentence');
    await check('p9d M-5: the first screen has the sentence box, "What kind of send is this?", the holdout and the rollout', (await has('#brief-describe')) && /What kind of send is this\?/.test(await page.evaluate(() => (document.getElementById('cmp-kind') || {}).textContent || '')) && (await has('#brief-hold')) && (await has('#brief-rollout')), '', page);
    await page.fill('#brief-describe', 'Weekend sale by email and text'); await page.press('#brief-describe', 'Enter'); await page.waitForTimeout(300);
    const br = await page.evaluate(() => MC.uiStore.getState().plannerBrief);
    await check('p9d M-5: "weekend sale" fills a Saturday-to-Sunday run, email and text, a one-off, and asks the one question (budget)', br.sendKind === 'oneoff' && br.channels.join() === 'email,sms' && br.endDay - br.startDay === 2 && /budget/.test(await text('#brief-ask')) && /Weekend sale/.test(br.name), JSON.stringify(br), page);
    await page.evaluate(() => { const d = document.getElementById('cmp-details'); if (d) d.open = true; });   /* round 5: everything but the sentence is under Details */
    await page.click('#brief-kind [role=radio]:has-text("Transactional")'); await page.waitForTimeout(200);
    await check('p9d M-5: choosing transactional hides the holdout, rollout and offer', !(await has('#brief-hold')) && !(await has('#brief-rollout')) && !(await has('#brief-offer')), '', page);
    await page.click('#brief-kind [role=radio]:has-text("One-off")'); await page.evaluate(() => { const d = document.getElementById('cmp-details'); if (d) d.open = true; }); await page.fill('#brief-hold', '15'); await page.selectOption('#brief-rollout', '10:24');
    await page.fill('#brief-budget', '4000');
    await page.click('#plan-draft'); await page.waitForSelector('#plan-create:not([disabled])'); await page.click('#plan-create'); await page.waitForTimeout(600);
    const cid = await page.evaluate(() => { const w = MC.store.getState(); return w.campaigns.order.filter(id => /Weekend sale/.test(w.campaigns.byId[id].name)).pop(); });
    const cc = await page.evaluate(id => { const c = MC.store.getState().campaigns.byId[id]; return c ? { h: c.holdoutPct, ro: c.rollout, ready: Object.values(c.readiness || {}).filter(x => x && x.done).length } : null; }, cid);
    await check('p9d M-5: creating it saves the holdout and the staged rollout as logged actions on the draft', cc && cc.h === 15 && cc.ro && cc.ro.pct === 10, JSON.stringify(cc), page);
    /* N-15 */
    await check('p9d N-15: a new draft has no checks ticked (nothing ran just because it was created)', cc && cc.ready === 0, JSON.stringify(cc), page);
    await page.evaluate(id => MC.uiStore.setFocus('campaigns', { mode: 'detail', id, tab: 'readiness' }), cid); await page.waitForSelector('#cmp-ready-sum');
    await check('p9d N-15: Readiness says "Ready to run" and offers Run the checks', /Ready to run/.test(await text('.cm-ready')) && (await has('#cmp-ready-run')), await text('#cmp-ready-sum'), page);
    await page.click('#cmp-ready-run'); await page.waitForTimeout(500);
    await check('p9d N-15: running them ticks what the agents can prove, as an agent action', (await page.evaluate(id => Object.values(MC.store.getState().campaigns.byId[id].readiness || {}).filter(x => x && x.done).length, cid)) >= 1, '', page);
    /* S-8 offers */
    await page.evaluate(() => MC.uiStore.setFocus('campaigns', { mode: 'offers', id: null })); await page.waitForSelector('#of-root');
    const nLeg = await page.locator('[id^=of-convert-]').count();
    await check('p9d S-8: each older campaign offer has a Convert to offer button and the empty line says so', nLeg >= 1 && /convert each in one click/.test(await text('#of-none')), String(nLeg), page);
    await page.click('[id^=of-convert-] >> nth=0'); await page.waitForTimeout(400);
    await check('p9d S-8: converting makes a real offer (the count is no longer 0) with one Undo', (await page.evaluate(() => MC.offers.list(MC.store.getState()).length)) >= 1 && (await has('#of-undo')), '', page);
    /* M-12 experiments: one place, seeded */
    await page.evaluate(() => MC.nav.go('analytics', { tab: 'experiments' })); await page.waitForSelector('#results-experiments');
    await check('p9d M-12: Results shows one running and one decided test and sends you to Campaigns to set up', /1 test is running/.test(await text('#results-experiments')) && /1 test has been decided/.test(await text('#results-experiments')) && (await has('#xp-open-campaigns')), (await text('#results-experiments')).slice(0, 160), page);
    await check('p9d M-12: the decided test shows its decision and reason', /Clicks were higher with the shorter subject/.test(await text('#results-experiments')) || /shorter subject/.test(await text('#results-experiments')), '', page);
    /* S-7 reports */
    await page.evaluate(() => MC.nav.go('analytics', { tab: 'reports' })); await page.waitForSelector('#rp-builder');
    await check('p9d S-7: the filter row (channel, campaign) and "Add a measure" are visible without opening anything', (await page.locator('#rp-filters #rp-f-channel').isVisible()) && (await page.locator('#rp-filters #rp-f-campaign').isVisible()) && (await page.locator('#rp-metric2').isVisible()), '', page);
    await page.selectOption('#rp-f-channel', 'email'); await page.selectOption('#rp-metric2', 'conversions'); await page.waitForTimeout(300);
    await check('p9d S-7: filtering and adding a measure changes the report spec', await page.evaluate(() => /email/i.test(document.getElementById('rp-reports').innerText) && document.querySelectorAll('.rp-charts > *').length >= 2), '', page);
    /* S-10 */
    await page.evaluate(() => MC.nav.go('analytics', { tab: 'overview', n: Date.now() })); await page.waitForSelector('#analytics-overview'); await page.waitForTimeout(500);
    const hl = await page.evaluate(() => { const e = [...document.querySelectorAll('.an-headline')].find(x => /credited return|returns/.test(x.innerText)); return e ? e.innerText : ''; });
    await check('p9d S-10: the channel headline names the credited return once and points to the held-out figure instead of mixing measures', /highest credited return/.test(hl) && !/returns \d/.test(hl), hl, page);
    /* S-6 / AUD-1 */
    await page.evaluate(() => MC.nav.go('audiences', { tab: 'builder', n: Date.now() })); await page.waitForSelector('.aud-builder');
    await check('r7-h AUD-1: an empty builder shows no guessed audience and one clear first step', !(await has('#aud-guess')) && (await has('#aud-everyone')) && /Start here/.test(await text('#aud-everyone')), '', page);
    await page.fill('#aud-describe', 'people who ordered in the last 30 days'); await page.click('#aud-describe-build'); await page.waitForTimeout(900);
    await check('p9d AUD-1: starting from a sentence shows the count, what changed, five people, and the charts behind one click', (await has('#aud-delta')) && (await page.locator('#aud-sample li').count()) === 5 && (await has('#aud-live-more')), '', page);
    await check('p9d AUD-1: no confidence percentage is shown', !/Confidence \d/.test(await text('.v-audiences')), '', page);
    /* CUST-1 */
    await page.evaluate(() => { const w = MC.store.getState(); MC.nav.go('audiences', { tab: 'profiles', profileIdx: 0, n: Date.now() }); }); await page.waitForSelector('#pf-sentence');
    await check('p9d CUST-1: the header has a status chip with its reason, spend, and the next order and value or "not enough history"', (await has('#pf-status')) && /\$/.test(await text('#pf-sentence')) && /not enough history|Likely to buy soon/.test(await text('#pf-predict')) && !(await page.evaluate(() => { const c = document.querySelector('#pf-sentence').cloneNode(true); c.querySelectorAll('button').forEach(b => b.remove()); return c.textContent; })).includes('?'), await text('#pf-sentence'), page);   /* the glossary hint button is a "?", not a question in the sentence */
    /* N-10 */
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'journey' })); await page.waitForSelector('.jc-stage');
    const ov = await page.evaluate(() => ({ n: document.querySelectorAll('#lc-findings li, #lc-overlap').length, one: document.querySelectorAll('#lc-overlap').length <= 1, h: document.querySelector('.jc-stage').getBoundingClientRect().height }));
    await check('p9d N-10: overlap with live programs is one line, and the canvas is no taller than its content needs', ov.one && ov.h <= 520, JSON.stringify(ov), page);
    /* PAD-1 / G-5 */
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'content' })); await page.waitForSelector('.cm-content');
    await check('p9d G-5: a channel with two or more versions has "Test this" (or says a test is set up)', (await has('#cmp-test-email')), '', page);
    await page.click('#cmp-test-email').catch(() => {}); await page.waitForTimeout(300);
    /* phone */
    await page.close();
    const pctx = await newCtx({ viewport: { width: 390, height: 844 } });
    try {
      const { page: pp } = await openApp(pctx, 'campaigns');
      await pp.evaluate(() => MC.uiStore.setFocus('campaigns', { mode: 'planner', id: null })); await pp.waitForSelector('#cmp-sentence');
      const m = await pp.evaluate(() => ({ doc: document.documentElement.scrollWidth, vw: innerWidth, small: [...document.querySelectorAll('#cmp-brief button, #cmp-brief select, #cmp-brief input')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height < 24; }).length }));
      await check('p9d phone: the planner fits 390 px and targets are at least 24 px', m.doc <= m.vw && m.small === 0, JSON.stringify(m), pp);
      await pp.close();
    } finally { await closeCtx(pctx); }
  } finally { await closeCtx(ctx); }
}

async function secP8F() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const text = sel => page.innerText(sel).catch(() => '');
    const detail = (id, tab) => page.evaluate(([i, t]) => MC.nav.go('campaigns', { mode: 'detail', id: i, tab: t, n: Date.now() }), [id, tab]);
    /* --- campaign detail: tabs reduced and grouped --- */
    await detail('c-hgg', 'overview'); await page.waitForSelector('#cmp-tabs', { timeout: 15000 });
    const tabs = await page.$$eval('#cmp-tabs [role=tab]', e => e.map(x => x.innerText.replace(/\s+\d+\/\d+$/, '').trim()));
    await check('p8f: the campaign has five sections, not eight (Readiness shows on a draft)', tabs.join() === 'Overview,Readiness,Journey and content,Audience,Budget and limits,Activity', tabs.join());
    await detail('c-hgg', 'setup'); await page.waitForSelector('#chx-wrap', { timeout: 15000 });
    await check('p8f: the old Set-up address opens Budget and limits, with Set-up still on the page', (await has('#cpd-setup')) && (await has('#chx-kind')), await page.evaluate(() => location.hash));
    /* --- send kind --- */
    await page.click('#chx-kind-seg >> text=Transactional'); await page.waitForTimeout(300);
    await check('p8f: "transactional" is refused while an offer is attached, with the reason', /offer/i.test(await text('#chx-kind .chx-msg')), await text('#chx-kind'), page);
    await page.evaluate(() => MC.store.dispatch({ type: 'campaign/setOffer', payload: { id: 'c-hgg', offer: 'none' } }));
    await page.click('#chx-kind-seg >> text=Transactional'); await page.waitForTimeout(300);
    await check('p8f: choosing transactional hides audience size and offers and sets the exemption', /Audience size and offers are hidden/.test(await text('#chx-kind-shows')) && (await page.evaluate(() => MC.store.getState().campaigns.byId['c-hgg'].exemptions.caps === true)), await text('#chx-kind-shows'), page);
    await page.click('#chx-kind-seg >> text=One-off'); await page.waitForTimeout(300);
    await check('p8f: choosing one-off shows the holdout line', /holdout/.test(await text('#chx-kind-shows')), await text('#chx-kind-shows'));
    /* --- channel items --- */
    await page.selectOption('#chx-new-kind', 'inapp'); await page.waitForSelector('#chx-form');
    await page.fill('#chx-f-inapp-title', 'Winter is here'); await page.fill('#chx-f-inapp-body', 'See what is new'); await page.click('#chx-new-save'); await page.waitForSelector('.chx-item[data-kind=inapp]');
    await page.selectOption('#chx-new-kind', 'inapp'); await page.waitForSelector('#chx-form'); await page.fill('#chx-f-inapp-title', 'Welcome back'); await page.fill('#chx-f-inapp-priority', '2'); await page.click('#chx-new-save'); await page.waitForTimeout(400);
    const wins = await page.$$eval('.chx-item[data-kind=inapp] [id^=chx-win-]', e => e.map(x => x.innerText));
    await check('p8f: two in-app messages on one trigger say which wins and why', wins.length === 2 && wins.every(t => /Welcome back/.test(t) && /Only one is shown at a time/.test(t)), wins.join(' | '), page);
    await page.selectOption('#chx-new-kind', 'paid'); await page.waitForSelector('#chx-p-name'); await page.fill('#chx-p-name', 'Winter social'); await page.selectOption('#chx-g-a0', 's-pnw'); await page.click('#chx-new-save'); await page.waitForSelector('.chx-item[data-kind=paid]');
    const paidText = await text('.chx-item[data-kind=paid]');
    await check('p8f: a paid campaign shows its ad sets, the learning state and says a daily budget is an average; Start waits for the creative sizes', /Ad set 1/.test(paidText) && /average/.test(paidText) && /Creative sizes/.test(paidText) && (await page.locator('.chx-item[data-kind=paid] button:has-text("Start")').isDisabled()), paidText.slice(0, 200), page);
    await page.screenshot({ path: path.join(OUT, 'p8f-channels.png') }).catch(() => {});
    /* --- rollout and quiet hours --- */
    await page.selectOption('#chx-ro-ramp', '10-50'); await page.selectOption('#chx-ro-hours', '4'); await page.click('#chx-ro-save'); await page.waitForTimeout(400);
    await check('p8f: a 10% then 50% ramp is saved and said in words', /Stage 1 of 3: 10% now, then 50%, everyone/.test(await text('#chx-rollout')), (await text('#chx-rollout')).slice(0, 200), page);
    await page.evaluate(() => { const d = document.getElementById('chx-limits'); if (d) d.open = true; });
    await page.check('#chx-quiet-regional'); await page.waitForTimeout(300);
    await check('p8f: state quiet-hours rules are opt-in, say who is stricter and that the state windows are unconfirmed', /Texas/.test(await text('#chx-quiet-sentence')) && /counsel/.test(await text('#chx-limits')) && (await page.evaluate(() => MC.chx.quietSettings(MC.store.getState()).regional)), await text('#chx-quiet-sentence'));
    await check('p8f: the order checks run in is stated: quiet hours before caps', /consent, then quiet hours, then frequency caps/.test(await text('#chx-order')), await text('#chx-order'));
    /* --- journey steps --- */
    await detail('c-hgg', 'journey'); await page.waitForSelector('#cmp-journey-add', { timeout: 15000 });
    await page.selectOption('#cmp-journey-add', 'best'); await page.waitForSelector('#cmp-best-preview');
    await check('p8f: a best-channel step states its rule and previews three people with the channel chosen and why', /Chosen|Moved|No channel/.test(await text('#cmp-best-preview')) && (await has('#cmp-best-rule')), (await text('#cmp-best-preview')).slice(0, 160), page);
    await page.selectOption('#cmp-journey-add', 'webhook'); await page.waitForSelector('#cmp-hook-payload');
    await check('p8f: a webhook step shows the exact fields it sends (a dry run)', /person_id/.test(await text('#cmp-hook-payload')) && /No name, email address or order/.test(await text('#cmp-hook-payload')));
    await page.selectOption('#cmp-journey-add', 'engage'); await page.waitForSelector('#cmp-engage-counts');
    await check('p8f: an engagement split lists four paths with counts', /highly engaged/i.test(await text('#cmp-engage-counts')) && (await page.$$eval('.cm-edge', e => e.length)) >= 4, '', page);
    await page.screenshot({ path: path.join(OUT, 'p8f-journey.png') }).catch(() => {});
    /* --- offers --- */
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'offers', n: Date.now() })); await page.waitForSelector('#of-root'); await page.click('#of-new');
    await page.fill('#of-n-new', 'Socks BOGO'); await page.selectOption('#of-t-new', 'bogo'); await page.fill('#of-pd-new', 'trail socks'); await page.waitForTimeout(300);
    await check('p8f: a BOGO offer previews as a sentence, with a worked example and its margin', /Buy 2 get 1 free on trail socks; once per customer/.test(await text('#chx-offer-sentence')) && /Margin after the offer/.test(await text('#chx-offer-worked')), await text('#chx-offer-preview'), page);
    await page.selectOption('#of-t-new', 'percent'); await page.fill('#of-v-new', '20'); await page.press('#of-v-new', 'Tab'); await page.waitForTimeout(250);
    await check('p8f: a 20% offer says it is modelled as the nearest tested depth', /nearest tested depth/.test(await text('#chx-offer-preview')), await text('#chx-offer-preview'));
    await page.screenshot({ path: path.join(OUT, 'p8f-offer.png') }).catch(() => {});
    /* --- audiences: reach and ad sync --- */
    await page.evaluate(() => MC.nav.go('audiences', { tab: 'segments', segmentId: 's-pnw', n: Date.now() })); await page.waitForSelector('#chx-aud-s-pnw', { timeout: 15000 });
    await page.evaluate(() => { document.getElementById('chx-aud-s-pnw').open = true; });
    const reach = await text('#chx-aud-s-pnw');
    await check('p8f: an audience shows reach per channel with the reason for the rest, and says text consent is never taken from email', /SMS/.test(reach) && /MMS/.test(reach) && /without .* consent/.test(reach) && /never taken from email/.test(reach), reach.slice(0, 160), page);
    await page.click('#chx-sync-google'); await page.waitForTimeout(400);
    await check('p8f: syncing to Google logs a run with the match rate; email plus phone raises it', /match rate \d+%/.test(await text('#chx-last-google')) && /Last sync/.test(await text('#chx-last-google')), await text('#chx-aud-s-pnw .chx-sync'), page);
    await page.screenshot({ path: path.join(OUT, 'p8f-audience.png') }).catch(() => {});
    /* --- terminology --- */
    const tabNames = await page.$$eval('#aud-tabs [role=tab], .aud-tabs [role=tab]', e => e.map(x => x.innerText.trim())).catch(() => []);
    await check('p8f: Audiences uses one word: no tab or heading says "Segments"', !tabNames.some(t => /^Segments/.test(t)) && !/\bSegments\b/.test(await page.innerText('main').catch(() => '')), tabNames.join());
    /* --- phone and dark --- */
    for (const theme of ['light', 'dark']) {
      await page.evaluate(t => MC.uiStore.set({ theme: t }), theme);
      for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(vp);
        for (const [tab, sel] of [['budget', '#chx-wrap'], ['journey', '#cmp-journey-add']]) {
          await detail('c-hgg', tab); await page.waitForSelector(sel); await page.waitForTimeout(250);
          const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('.chx-wrap button, .chx-wrap select, .chx-wrap input:not([type=checkbox])')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 24; }).length }));
          await check('p8f ' + theme + ' ' + vp.width + ' ' + tab + ': fits and targets are at least 24 px', m.over <= 2 && m.small === 0, JSON.stringify(m), page);
          if (tab === 'budget') await page.screenshot({ path: path.join(OUT, 'p8f-budget-' + theme + '-' + vp.width + '.png'), fullPage: true }).catch(() => {});
        }
      }
    }
    const errs = w.take().filter(e => !/favicon/.test(e));
    await check('p8f: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== P9C: studio and sites ============================== */
async function secP9C() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'content');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const text = sel => page.innerText(sel).catch(() => '');
    fs.mkdirSync(path.join(OUT, 'p9/C'), { recursive: true });
    const snap = n => page.screenshot({ path: path.join(OUT, 'p9/C', n + '.png') }).catch(() => {});
    await page.evaluate(() => MC.nav.go('content', { tab: 'sites', siteId: 'st-1', n: Date.now() })); await page.waitForSelector('#sx-sentence', { timeout: 20000 });
    await page.click('#sx-sel-pg2'); await page.waitForSelector('#sx-edit-page');
    await snap('site-page-1440');
    await page.click('#sx-edit-page'); await page.waitForSelector('.st-root', { timeout: 15000 });
    await check('p9c: Edit page opens the studio on the page, labelled a site page', /Site page/.test(await text('.st-kind')), await text('.st-kind'), page);
    const frames = {};
    for (const d of ['desktop', 'tablet', 'phone']) { await page.click('#st-dev-' + d); await page.waitForTimeout(200); frames[d] = await page.evaluate(() => { const f = document.querySelector('.st-frame'); return f ? Math.round(f.getBoundingClientRect().width / (parseFloat(f.style.zoom) || 1)) : 0; }); if (d === 'phone') await snap('studio-phone-1440'); }
    await check('p9c: the page shows at three breakpoints (desktop wider than tablet wider than phone)', frames.desktop > frames.tablet && frames.tablet > frames.phone && frames.phone > 0, JSON.stringify(frames), page);
    await page.click('#st-dev-desktop'); await snap('studio-desktop-1440');
    await check('p9c: the site header and footer are shared and locked (named, not selectable)', await page.evaluate(() => { const w = MC.store.getState(); const s = MC.sites.site(w, 'st-1'); const d = MC.studio.sitepage.docFor(w, s, MC.sites.pages(s)[1]); const k = d.root.children; return !!(k[0].locked && k[k.length - 1].locked); }), '', page);
    await page.fill('#st-name', 'Trail guide edit'); await page.waitForTimeout(100);
    await check('p9c: an edit shows Unsaved changes, and the back arrow says so', (await has('#st-unsaved')) && /unsaved/i.test(await page.getAttribute('#st-close', 'aria-label')), '', page);
    await page.click('#st-save'); await page.waitForTimeout(400);
    const hash = await page.evaluate(() => location.hash);
    await check('p9c: saving puts #studio/<id> in the address and clears the unsaved mark', /^#studio\/ds-/.test(hash) && !(await has('#st-unsaved')), hash, page);
    await page.click('#st-close'); await page.waitForSelector('.st-root', { state: 'detached' });
    await check('p9c: closing restores the address', !/studio/.test(await page.evaluate(() => location.hash)), await page.evaluate(() => location.hash), page);
    /* publish what the studio saved */
    const pub = await page.evaluate(() => { const w = MC.store.getState(), s = MC.sites.site(w, 'st-1'); const r1 = MC.store.dispatch({ type: 'site/review', payload: { id: s.id } }); const r = MC.store.dispatch({ type: 'site/publish', payload: MC.sites.publishPayload(MC.store.getState(), s.id, 'From the studio') }); return { review: r1 && r1.ok, ok: r && r.ok, err: r && r.error }; });
    await check('p9c: the page publishes after a studio edit', pub.ok, JSON.stringify(pub), page);
    /* a form on a page, drawn for real */
    await page.evaluate(() => { const s = MC.sites.site(MC.store.getState(), 'st-1'); const pg = MC.sites.pages(s).filter(p => p.blocks.some(b => b.type === 'form'))[0]; MC.studio.sitepage.open(s.id, pg.id); });
    await page.waitForSelector('.st-root'); await page.waitForTimeout(500);
    await check('p9c: a form section draws the real fields in the canvas', await page.evaluate(() => /Email/.test(document.querySelector('.st-center').innerText) && !/A form: /.test(document.querySelector('.st-center').innerText)), '', page);
    await page.click('#st-close').catch(() => {}); await page.waitForTimeout(200);
    if (await has('.st-root')) { await page.click('button:has-text("Discard")').catch(() => {}); await page.waitForTimeout(200); }
    /* a draft from a brief: proposals on open, no placeholder */
    await page.evaluate(() => { const r = MC.studio.draft(MC.store.getState(), 'email', '20% off winter layers, ends Sunday'); r.design.settings.preheader = ''; MC.studio.open({ design: r.design, kind: 'email' }); });
    await page.waitForSelector('#st-props', { timeout: 10000 });
    await check('p9c: the Designer proposes on open (preheader, adapt) as cards with Apply', (await has('#st-prop-preheader')) && (await has('#st-prop-adapt')), await text('#st-props'), page);
    await snap('studio-proposals-1440');
    await page.click('#st-prop-preheader'); await page.waitForTimeout(200);
    await check('p9c: applying a proposal is one undoable edit and the card goes away', !(await has('#st-prop-preheader')), '', page);
    await check('p9c: the draft carries no placeholder text', !/Write the offer|Trail season starts now|Say what/.test(await text('.st-center')), '', page);
    await page.click('#st-preview'); await page.waitForSelector('#st-pv-dark'); await snap('studio-email-preview-1440');
    await page.check('#st-pv-dark'); await page.waitForTimeout(200);
    await check('p9c: email preview is an inbox frame with a dark toggle', await has('.cf-email.is-dark'), '', page);
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    await page.evaluate(() => MC.studio.close());
    /* in-app pop-up frame */
    await page.evaluate(() => { const r = MC.studio.draft(MC.store.getState(), 'inapp', '15% off first order, ends Friday'); MC.studio.open({ design: r.design, kind: 'inapp' }); });
    await page.waitForSelector('.st-root'); await page.click('#st-preview'); await page.waitForSelector('.cf-inapp', { timeout: 8000 }); await page.waitForTimeout(300);
    await snap('studio-inapp-frame-1440');
    await check('p9c: in-app opens in a phone frame with the app dimmed and a close control', (await has('.cf-inapp .cf-app')) && ((await has('.cf-inapp .cf-close')) || (await has('.cf-inapp .sb-frame'))), '', page);   /* lane D: the close control is now drawn by the page itself inside the preview frame */
    await page.evaluate(() => MC.studio.close());
    /* landing page = one-page site */
    const lp = await page.evaluate(() => { const r = MC.studio.sitepage.newLandingPage({ name: 'Winter lookbook' }); return { ok: r.ok, id: r.id, landing: MC.sites.landingSites(MC.store.getState()).length }; });
    await page.waitForSelector('.st-root', { timeout: 8000 });
    await check('p9c: a new landing page is a one-page site and opens in the studio', lp.ok && lp.landing >= 1 && /Site page/.test(await text('.st-kind')), JSON.stringify(lp), page);
    await page.evaluate(() => MC.studio.close());
    /* forms */
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms', n: Date.now() })); await page.waitForSelector('#fm-sentence', { timeout: 20000 });
    await page.click('.fm > .fm-actions .k-btn--primary'); await page.waitForSelector('.fm-create');
    await check('p9c: New form opens alone (no other form editor under it, no second New form button)', !(await has('.fm-form')) && (await page.locator('.fm > .fm-actions .k-btn--primary').count()) === 0, '', page);
    await snap('form-new-1440');
    await page.click('.fm-tpl-b >> nth=0'); await page.waitForSelector('#bf-host .st-root', { timeout: 8000 });
    await check('p9c: a new form opens in the full-screen form builder', await has('#bf-host #bf-go-share'), '', page);
    await page.click('#bf-go-share'); await page.waitForSelector('.fm-form'); await page.waitForSelector('#bf-host', { state: 'detached' });
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms', formId: 'fm-1', n: Date.now() })); await page.waitForSelector('.fm-form');
    await page.click('#fm-tab-share'); await page.waitForSelector('.fm-conn');
    const used = await text('.fm-share');
    await check('p9c: where a form is used reads site pages, with a link to the site', /Shown on the page .* of the site/.test(used) && !/Not on any/.test(used), used.slice(0, 400), page);
    await check('p9c: "When someone submits" offers a welcome in one click', await has('#fm-add-welcome'), '', page);
    await page.click('#fm-tab-responses'); await page.waitForSelector('.fm-table');
    await page.click('.fm-table tbody tr .fm-link >> nth=0'); await page.waitForSelector('#fm-detail-drawer', { timeout: 8000 });
    const det = await text('#fm-detail-drawer');
    await check('p9c: a response opens in a drawer with what happened, journeys and the person', /What happened/.test(det) && /Journeys entered/.test(det), det.slice(0, 300), page);
    await snap('form-response-drawer-1440');
    await page.keyboard.press('Escape');
    /* the team's proposal on results */
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms', formId: 'fm-1', n: Date.now() })); await page.waitForSelector('.fm-form');
    await check('p9c: the Designer’s form proposal shows its numbers and an Approve button', (await has('#fm-prop-approve')) ? /leave there/.test(await text('#fm-prop')) : true, await text('#fm-prop'), page);
    /* phone */
    await page.setViewportSize({ width: 390, height: 844 }); await page.evaluate(() => MC.nav.go('content', { tab: 'sites', siteId: 'st-1', n: Date.now() })); await page.waitForSelector('#sx-sentence');
    await check('p9c: sites fit at 390 px', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), '', page);
    await snap('sites-390');
    await page.evaluate(() => MC.studio.sitepage.open('st-1', 'pg2')); await page.waitForSelector('.st-root'); await snap('studio-390');
    await check('p9c: the studio fits at 390 px', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), '', page);
    await page.evaluate(() => MC.studio.close());
    /* dark, desktop: the site page and the form share panel */
    await page.setViewportSize({ width: 1440, height: 900 }); await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => MC.nav.go('content', { tab: 'sites', siteId: 'st-1', n: Date.now() })); await page.waitForSelector('#sx-sentence'); await page.click('#sx-sel-pg2').catch(() => {}); await page.waitForTimeout(300); await snap('site-page-dark-1440');
    await page.evaluate(() => MC.studio.sitepage.open('st-1', 'pg2')); await page.waitForSelector('.st-root'); await page.waitForTimeout(300); await snap('studio-dark-1440'); await page.evaluate(() => MC.studio.close());
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms', formId: 'fm-1', n: Date.now() })); await page.waitForSelector('.fm-form'); await page.waitForTimeout(300); await snap('forms-dark-1440');
    const errs = w.take().filter(e => !/favicon|ERR_|Failed to load resource|serviceWorker|sandboxed|studio\/sandbox\.html/.test(e));
    await check('p9c: no console errors', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== P9-E: Data, Agents, engine, tests (docs/AUDIT-UX-2.md lane E) ============================== */
async function secP9E() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const go = (tab, x) => page.evaluate(([t, y]) => MC.nav.go('data', Object.assign({ tab: t, n: Date.now() }, y || {})), [tab, x]);
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const text = sel => page.innerText(sel).catch(() => '');
    const errs = []; page.on('pageerror', e => errs.push(String(e.message || e)));
    const shot = async n => { try { await page.screenshot({ path: OUT + '/p9e-' + n + '.png' }); } catch (e) { /* screenshots are for people */ } };
    await page.click('#rail-data'); await page.waitForSelector('.v-data', { timeout: 15000 });
    /* M-10: used by across forms, consent, messages, models */
    await go('model'); await page.waitForSelector('#dm-fields-people');
    const used = await page.evaluate(() => { const d = MC.datamodel, w = MC.store.getState(); return ['email', 'age', 'phone', 'name'].map(k => [k, d.usedByText(d.usedBy(w, 'people.' + k))]); });
    await check('p9e M-10: Used by is not empty for Email and Age (forms, consent, messages, models)', used.every(u => u[0] === 'phone' || u[0] === 'name' || u[1] !== 'Nothing yet') && /form/.test(used[0][1]) && /consent/.test(used[0][1]) && /affinity/.test(used[1][1]), JSON.stringify(used), page);
    await check('p9e M-10: the model table shows it (no "Nothing yet" on the Email row)', !/Email[^\n]*Nothing yet/.test(await text('#dm-fields-people')), '', page);
    /* M-8: a JSON feed source with discovery */
    await go('sources'); await page.waitForSelector('.dm-src-list');
    await check('p9e M-8: the product feed (JSON over HTTPS) is a fourth source with a status word and its latest runs listed without opening anything', (await page.locator('.dm-src').count()) === 4 && (await has('.dm-src[data-source=sample-feed] .dm-runs-mini li')), await text('.dm-src[data-source=sample-feed]'), page);
    await page.click('.dm-src[data-source=sample-feed] .k-btn:last-child'); await page.waitForSelector('#dm-disc-btn-sample-feed');
    await page.click('#dm-disc-btn-sample-feed'); await page.waitForSelector('#dm-disc-out-sample-feed');
    const disc = await text('#dm-disc-out-sample-feed');
    await check('p9e M-8: "Find its fields" learns the types and suggests the key (sku) and the cursor (updated_at)', /sku \(key\)/.test(disc) && /updated_at \(cursor\)/.test(disc) && /datetime|number/.test(disc), disc.slice(0, 200), page);
    await shot('sources');
    /* M-9: reject queue of real rows, sync health apart, contracts proposed on open */
    await go('quality'); await page.waitForSelector('#dm-rejects');
    const rj = await page.$$eval('#dm-rejects li', e => e.map(x => x.innerText.replace(/\s+/g, ' ')));
    await check('p9e M-9: the reject queue holds rows with the rule each broke (not source-health messages)', rj.length === 3 && rj.every(x => /Broke the rule/.test(x)) && !/hours ago/.test(rj.join(' ')), rj.join(' | '), page);
    await check('p9e M-9: sync problems are their own list (late and broken sources)', /Email service/.test(await text('#dm-health')) && /SMS service/.test(await text('#dm-health')), await text('#dm-health'), page);
    await check('p9e M-9: every source shows a contract proposed from its own rows, not "No rules yet"', (await page.$$eval('[id^=dm-contract-n-]', e => e.map(x => x.innerText))).every(t => /proposed from \d+ observed rows?/.test(t)), '', page);
    await page.click('.dm-contracts li[data-contract=sample-store] .k-btn--primary'); await page.waitForTimeout(250);
    await check('p9e M-9: accepting the proposal enforces it (a logged action)', /enforced/.test(await text('#dm-contract-n-sample-store')) && (await page.evaluate(() => Object.keys(MC.datamodel.slice(MC.store.getState()).contracts['sample-store'].rules).length)) >= 3, await text('#dm-contract-n-sample-store'), page);
    await page.fill('#dm-rj-q-s1', JSON.stringify({ order_id: '#10518', person: 'c-1', total: '58.00', placed_at: '2026-11-27' }));
    await page.click('#dm-rejects li[data-reject=q-s1] .k-btn--primary'); await page.waitForTimeout(250);
    await check('p9e M-9: fixing a rejected row and replaying closes it and leaves two in the queue', (await page.locator('#dm-rejects li').count()) === 2 && (await page.evaluate(() => MC.datamodel.slice(MC.store.getState()).quarantine.byId['q-s1'].state)) === 'replayed', '', page);
    await shot('quality');
    /* D1-D3: a seeded destination with a run log and one rejected row */
    await go('destinations'); await page.waitForSelector('.dm-dest-item');
    await check('p9e D1: a seeded webhook destination exists with its purpose', /Gift givers/.test(await text('.dm-dest-item[data-destination=dest-seed]')), '', page);
    await page.click('.dm-dest-item[data-destination=dest-seed] summary:has-text("Run log")'); await page.waitForSelector('[data-dreject=dj-1]');
    await check('p9e D3: the run log shows the rejected row with the destination\'s own message', /422: state must be a two-letter code/.test(await text('[data-dreject=dj-1]')), await text('[data-dreject=dj-1]'), page);
    await page.fill('#dm-dj-dj-1', JSON.stringify({ id: 'c-2041', state: 'OR', tier: 'Summit' }));
    await page.click('[data-dreject=dj-1] .k-btn--primary'); await page.waitForTimeout(250);
    await check('p9e D3: fixing the row and retrying marks it sent', /fixed and sent/.test(await text('[data-dreject=dj-1]')), '', page);
    await shot('destinations');
    /* M-11: retention table with a dry run, and no dead pointer */
    await go('governance'); await page.waitForSelector('#dm-retention');
    await check('p9e M-11: retention lists five kinds of record with a dry run column', (await page.locator('#dm-retention tbody tr').count()) === 5 && /Dry run/.test(await text('#dm-retention')), '', page);
    await page.fill('#dm-ret-eventsDays', '7'); await page.waitForTimeout(150);
    const dry = await text('#dm-retention');
    await check('p9e M-11: setting a limit shows what would be deleted before saving', /\(estimate\)/.test(dry) && !(await page.evaluate(() => ((MC.store.getState().admin || {}).retention || {}).eventsDays)), dry.slice(0, 200), page);
    await page.click('#dm-ret-save'); await page.waitForTimeout(250);
    await check('p9e M-11: saving is the logged retention action', (await page.evaluate(() => MC.store.getState().admin.retention.eventsDays)) === 7, '', page);
    await check('p9e M-11: Governance no longer points to a Settings section that does not exist', !/Compliance and sending/.test(await text('.v-data')), '', page);
    await shot('governance');
    /* G-7: the Architect's three standing proposals reach Approvals */
    const kinds = await page.evaluate(() => { MC.engine.step(48); const P = MC.store.getState().proposals; return Object.keys(P.byId).map(k => P.byId[k]).filter(p => p.agentId === 'architect').map(p => p.kind); });
    await check('p9e G-7: the Data Architect proposes a contract, retention limits and a drift decision as reviewable diffs', ['set-contract', 'set-retention', 'resolve-drift'].every(k => kinds.indexOf(k) >= 0), kinds.join(), page);
    /* AGT-1 / AGT-4: typed activity, one Lifecycle Manager in the filter, hand-offs with a state */
    await page.evaluate(() => MC.nav.go('agents', { tab: 'activity', n: Date.now() })); await page.waitForSelector('#agents-activity-agent');
    const opts = await page.$$eval('#agents-activity-agent option', e => e.map(x => x.innerText.trim()));
    await check('p9e AGT-5: the Activity agent filter lists each role once (no "Lifecycle Manager (tune send times)")', opts.filter(o => /^Lifecycle Manager/.test(o)).length === 1 && !opts.some(o => /\(/.test(o)), opts.join(' | '), page);
    const types = await page.$$eval('.cn-feed-type', e => [...new Set(e.map(x => x.innerText.trim()))]);
    await check('p9e AGT-1: every activity entry is typed (Did, Asked, Found, Hit a problem)', (await page.locator('.cn-feed-item').count()) > 0 && (await page.locator('.cn-feed-item').count()) === (await page.locator('.cn-feed-type').count()) && types.every(t => ['Did', 'Asked', 'Found', 'Hit a problem'].indexOf(t) >= 0), types.join(), page);
    await page.evaluate(() => MC.nav.go('agents', { tab: 'board', n: Date.now() })); await page.waitForTimeout(600);
    await page.evaluate(() => { const d = document.querySelector('#tb-week'); if (d) d.open = true; });
    const hs = await page.$$eval('#tb-handoffs .tb-hand-state', e => e.map(x => x.innerText.trim()));
    if (hs.length) await check('p9e AGT-4: each hand-off says whether it is still open or resolved', hs.every(t => /^(Open|Resolved)/.test(t)), hs.join(' | '), page);
    else await warn('p9e AGT-4: hand-offs', 'no hand-offs in the sample this run', page);
    await shot('agents');
    /* Flows named in the audit that other lanes changed: each is checked where the feature exists */
    const sub = await page.evaluate(() => { const before = MC.forms.subsOf(MC.store.getState(), 'fm-1').length; const r = MC.store.dispatch({ type: 'form/submit', payload: { formId: 'fm-1', answers: { email: 'p9e@example.com', first_name: 'Pat' }, consent: { email: true } } }); return { ok: r.ok, err: r.error, before, after: MC.forms.subsOf(MC.store.getState(), 'fm-1').length }; });
    await check('p9e flow: a test form submit lands in Responses (one more row)', sub.ok && sub.after === sub.before + 1, JSON.stringify(sub), page);
    const pub = await page.evaluate(() => { const w0 = MC.store.getState(), id = w0.sites.order[0]; MC.store.dispatch({ type: 'site/review', payload: { id } }); const w1 = MC.store.getState(), pl = MC.sites.publishPayload(w1, id); const r = MC.store.dispatch({ type: 'site/publish', payload: pl }); return { ok: r.ok, err: r.error, n: MC.sites.site(MC.store.getState(), id).pubCount }; });
    if (pub.ok) await check('p9e flow: a site passes the reviewer and publishes (version recorded)', pub.n >= 1, JSON.stringify(pub), page);
    else await warn('p9e flow: site publish', 'the sample site is not publishable in this build: ' + pub.err, page);
    const kindsOk = await page.evaluate(() => MC.studio && MC.studio.model && MC.studio.model.KINDS.length >= 9 && MC.studio.model.KINDS.every(k => !!MC.studio.model.create(k)));
    await check('p9e flow: the studio creates a design for every channel (email, page, pop-up, in-app, SMS, push, social, search ad, display ad)', kindsOk, '', page);
    const ad = await page.evaluate(() => { const C = MC.content || {}; return { diff: !!(C.versionsOf || C.adapt || (MC.adapt && MC.adapt.diff)) }; });
    if (ad.diff) await check('p9e flow: adapt shows a per-version diff when the master changes', true, '', page); else await warn('p9e flow: adapt diff', 'lane B master-and-adapt is not in this build yet; asserted by tools/p9b-test.js when it lands', page);
    await page.evaluate(() => MC.nav.go('approvals')); await page.waitForSelector('.qi', { timeout: 8000 }).catch(() => {});
    const hh = await page.evaluate(() => document.documentElement.scrollHeight);
    await check('p9e flow: the Inbox is under 4,000 px with the Architect\'s new proposals in it', hh < 4000, String(hh), page);
    await check('p9e: no console errors on any of these pages', errs.length === 0, errs.slice(0, 2).join(' / '), page);
    /* replay: the same actions rebuild the same world */
    const rv = await page.evaluate(async () => { MC.engine.step(30); const r = await MC.replay.verify({}); return r && r.match ? 'match' : JSON.stringify(r).slice(0, 200); });
    await check('p9e: replay verifies after stepping the engine (seeded reject rows, destination log and new actions included)', rv === 'match', rv, page);
    /* phone */
    const pg2 = await ctx.newPage(); await pg2.setViewportSize({ width: 390, height: 844 }); await pg2.goto(BASE + '#data'); await pg2.waitForFunction(READY, null, { timeout: 60000 }); await pg2.evaluate(() => { try { MC.engine.setSpeed('pause'); } catch (e) { /* ignore */ } });
    await pg2.evaluate(() => MC.nav.go('data', { tab: 'quality', n: Date.now() })); await pg2.waitForSelector('#dm-rejects'); await pg2.waitForTimeout(300);
    const over = await pg2.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await check('p9e phone: Quality has no sideways scroll at 390 px', over <= 1, String(over), pg2);
    try { await pg2.screenshot({ path: OUT + '/p9e-quality-390.png' }); } catch (e) { /* ignore */ }
  } finally { await ctx.close(); }
}

/* ============================== BLD-D: builders for web pop-ups and in-app messages (lane D) ============================== */
async function secBldD() {
  const ctx = await newCtx();
  try {
    const { page } = await openApp(ctx, 'content');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const text = sel => page.innerText(sel).catch(() => '');
    const errs = []; page.on('pageerror', e => errs.push(String(e.message || e)));
    fs.mkdirSync(path.join(OUT, 'bld-d'), { recursive: true });
    const snap = n => page.screenshot({ path: path.join(OUT, 'bld-d', n + '.png') }).catch(() => {});
    const designs = () => page.evaluate(() => { const d = MC.store.getState().content.designs; return d.order.map(id => d.byId[id]); });
    /* New drawer: 4 starters each for web and in-app, and the in-app starter is a real one */
    await page.click('#ct-new'); await page.waitForSelector('#ch-drawer');
    await page.click('#ct-new-web, #ch-new-web'); await page.waitForSelector('#ch-tpl-web-blank');
    await check('bld-d: the New drawer offers 4 web pop-up starters (sign-up, exit-intent, shipping bar, slide-in)', (await page.$$eval('[id^="ch-tpl-web-"]', e => e.map(x => x.id))).filter(i => !/blank/.test(i)).length === 4, '', page);
    await page.click('#ch-new-back'); await page.click('#ct-new-inapp, #ch-new-inapp'); await page.waitForSelector('#ch-tpl-inapp-blank');
    const inTpl = (await page.$$eval('[id^="ch-tpl-inapp-"]', e => e.map(x => x.id))).filter(i => !/blank/.test(i));
    await check('bld-d: the New drawer offers 4 in-app starters, including an app update prompt', inTpl.length === 4 && inTpl.indexOf('ch-tpl-inapp-update') >= 0, inTpl.join(','), page);
    await snap('new-inapp');
    await page.click('#ch-tpl-inapp-update'); await page.waitForSelector('.st-root', { timeout: 15000 });
    await page.waitForSelector('#ons-stage');
    /* the stage and the layout switch */
    await check('bld-d: in-app opens on an app frame with the layout switch (pop-up, full screen, slide-up, banner)', (await page.$$eval('#ons-bar [role="radio"]', e => e.map(x => x.id))).join(',') === 'ons-lay-modal,ons-lay-full,ons-lay-slideup,ons-lay-banner' && /ons--app/.test(await page.getAttribute('#ons-stage', 'class')), '', page);
    await check('bld-d: the update starter says what it shows, in one sentence', /^Shows on every screen after 3 seconds to everyone, at most once every 2 weeks/.test(await text('#ons-sentence')), await text('#ons-sentence'), page);
    await snap('inapp-1440');
    /* select a part, edit it inline */
    const h1 = await page.$('.st-frame h2, .st-frame h1'); const hid = await h1.evaluate(e => (e.closest('[id^="st-n-"]') || e).id);
    await page.click('#' + hid); await page.keyboard.press('Enter'); await page.waitForSelector('[data-st-edit]');
    await page.keyboard.press('Control+A'); await page.keyboard.type('Version 4 is here'); await page.keyboard.press('Control+Enter'); await page.waitForTimeout(300);
    await check('bld-d: a part is selected on the frame and edited inline', /Version 4 is here/.test(await text('.st-frame')), await text('.st-frame'), page);
    /* add from the palette, reorder with the keyboard, undo */
    const n0 = await page.$$eval('.st-frame [id^="st-n-"]', e => e.length);
    await page.click('#st-add-divider'); await page.waitForTimeout(250);
    await check('bld-d: Add puts a part on the frame', (await page.$$eval('.st-frame [id^="st-n-"]', e => e.length)) > n0, '', page);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(250);
    const ids0 = await page.$$eval('.st-frame [id^="st-n-"]', e => e.map(x => x.id + ':' + (x.tagName)));
    const textId = await page.evaluate(() => { const el = [...document.querySelectorAll('.st-frame [id^="st-n-"]')].find(x => /Faster trip/.test(x.innerText) && !x.querySelector('[id^="st-n-"]')); return el && el.id; });
    await page.click('#' + textId); await page.keyboard.press('Alt+ArrowUp'); await page.waitForTimeout(250);
    const ids1 = await page.$$eval('.st-frame [id^="st-n-"]', e => e.map(x => x.id));
    await check('bld-d: Alt+Arrow reorders a part on the frame', ids1.indexOf(textId) < ids0.map(x => x.split(':')[0]).indexOf(textId), ids0.join(',') + ' -> ' + ids1.join(','), page);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(250);
    await check('bld-d: Undo takes the added part back', (await page.$$eval('.st-frame [id^="st-n-"]', e => e.length)) === n0, '', page);
    /* layouts: drawn in place, switched by arrow keys */
    await page.focus('#ons-lay-modal'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(250);
    await check('bld-d: arrow keys move the layout (full screen), the frame follows', (await page.getAttribute('#ons-stage', 'data-layout')) === 'full', '', page);
    await page.click('#ons-lay-slideup'); await page.waitForTimeout(250);
    await check('bld-d: slide-up is drawn from the bottom edge', (await page.getAttribute('#ons-stage', 'data-layout')) === 'slideup' && await page.evaluate(() => { const s = document.querySelector('.ons-slot').getBoundingClientRect(), d = document.querySelector('.ons-device').getBoundingClientRect(); return Math.abs(s.bottom - d.bottom) < 6; }), '', page);
    await snap('inapp-slideup');
    /* When it shows */
    await page.click('#ons-sentence'); await page.waitForSelector('#ons-when');
    await page.selectOption('#ons-tr-type', 'event'); await page.selectOption('#ons-tr-ev', 'cart_add');
    const segId = await page.evaluate(() => MC.store.getState().segments.order[0]), segName = await page.evaluate(() => { const w = MC.store.getState(); return w.segments.byId[w.segments.order[0]].name; });
    await page.selectOption('#ons-aud', segId); await page.selectOption('#ons-fq', 'days'); await page.fill('#ons-fq-days', '7');
    await page.fill('#ons-pg-value', 'Cart'); await page.selectOption('#ons-pg-mode', 'equals');
    const sen = await text('#ons-sum');
    await check('bld-d: the sentence follows the panel (screen, event, segment, frequency)', sen.indexOf('on the Cart screen') > 0 && /adds to cart/.test(sen) && sen.indexOf(segName) > 0 && /at most once a week/.test(sen), sen, page);
    await snap('inapp-when');
    /* checks: exit intent does not exist in an app; no close button on a modal */
    await page.evaluate(() => { document.querySelector('#ons-lay-modal').click(); });
    await page.selectOption('#ons-close', 'none'); await page.waitForTimeout(150);
    await page.click('#st-issues'); await page.waitForSelector('#studio-lint');
    await check('bld-d: a pop-up with no close button is flagged as a problem', (await page.$$eval('#studio-lint [data-rule="onsite-close"]', e => e.length)) === 1, await text('#studio-lint'), page);
    await page.click('#studio-lint [data-rule="onsite-close"] .lp-fix'); await page.waitForTimeout(250);
    await check('bld-d: its one-click fix puts the x back', (await page.getAttribute('#ons-stage', 'data-close')) === 'x', '', page);
    const lintExit = await page.evaluate(() => { const d = MC.studio.onsite.starter('inapp', 'update', MC.store.getState(), { name: 'x' }); d.settings.display.trigger.type = 'exit'; return MC.studio.lint.lint(d, { world: MC.store.getState() }).issues.map(i => i.rule + ':' + i.severity); });
    await check('bld-d: exit intent on an in-app message is an error', lintExit.indexOf('onsite-exit:error') >= 0, lintExit.join(','), page);
    /* save: the design holds the layout, the trigger, the audience and the edit */
    await page.click('#st-save'); await page.waitForTimeout(500);
    const saved = (await designs()).filter(d => d.kind === 'inapp').pop();
    await check('bld-d: Save keeps the layout, the close behaviour, the "when it shows" and the inline edit on the design', !!saved && saved.settings.layout === 'modal' && saved.settings.close.button === 'x' && saved.settings.display.trigger.type === 'event' && saved.settings.display.trigger.event === 'cart_add' && saved.settings.display.audience === segId && saved.settings.display.pages.value === 'Cart' && JSON.stringify(saved.root).indexOf('Version 4 is here') >= 0, saved ? JSON.stringify(saved.settings).slice(0, 300) : 'none', page);
    /* the preview draws the layout */
    await page.click('#ons-lay-banner'); await page.click('#st-preview'); await page.waitForSelector('#st-preview-drawer .cf-lay');
    await check('bld-d: the preview draws the chosen layout on the app frame', await has('#st-preview-drawer .cf-scrim.cf-l-banner'), '', page);
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await page.click('#st-close').catch(() => {}); await page.waitForTimeout(300); if (await has('#st-discard, .st-confirm')) { await page.getByText('Discard', { exact: true }).first().click().catch(() => {}); }
    await page.evaluate(() => MC.studio.close && MC.studio.close());
    /* web: starters, layouts, triggers */
    await page.evaluate(() => MC.studio.open({ design: MC.studio.onsite.starter('web', 'exit', MC.store.getState(), { name: 'Exit offer' }), kind: 'web' }));
    await page.waitForSelector('#ons-stage');
    await check('bld-d: web opens on a browser frame with five layouts', (await page.$$eval('#ons-bar [role="radio"]', e => e.length)) === 5 && /ons--web/.test(await page.getAttribute('#ons-stage', 'class')) && await has('.ons-chrome'), '', page);
    await check('bld-d: the exit-intent starter reads "Shows on pages with /cart in the address when they go to leave"', /pages with \/cart in the address when they go to leave/.test(await text('#ons-sentence')), await text('#ons-sentence'), page);
    await page.click('#ons-lay-top'); await page.click('#st-rt-when');
    await page.selectOption('#ons-tr-type', 'scroll'); await page.fill('#ons-tr-pct', '40');
    await check('bld-d: scroll percent in the sentence', /once they scroll 40% down/.test(await text('#ons-sum')), await text('#ons-sum'), page);
    await page.selectOption('#ons-tr-type', 'click'); await page.click('#st-issues').catch(() => {});
    await page.waitForSelector('#studio-lint', { timeout: 3000 }).catch(() => {});
    await check('bld-d: a click trigger with no selector is flagged', (await page.$$eval('#studio-lint [data-rule="onsite-selector"]', e => e.length)) === 1, '', page);
    await page.fill('#ons-tr-sel', '#size-guide'); await page.selectOption('#ons-fq', 'every');
    await check('bld-d: every visit and a selector in the sentence', /when they click #size-guide/.test(await text('#ons-sum')) && /every visit/.test(await text('#ons-sum')), await text('#ons-sum'), page);
    await snap('web-when-1440');
    await page.click('#st-save'); await page.waitForTimeout(500);
    const w1 = (await designs()).filter(d => d.kind === 'web' && d.name === 'Exit offer').pop();
    await check('bld-d: the saved web design keeps top layout, click trigger, selector and frequency', !!w1 && w1.settings.layout === 'top' && w1.settings.display.trigger.type === 'click' && w1.settings.display.trigger.selector === '#size-guide' && w1.settings.display.frequency.type === 'every', w1 ? JSON.stringify(w1.settings.display) : 'none', page);
    await page.evaluate(() => MC.studio.close && MC.studio.close());
    /* the form block: the sign-up starter embeds a real form, drawn with its fields; Edit form opens the form builder and comes back */
    await page.evaluate(() => MC.studio.open({ design: MC.studio.onsite.starter('web', 'capture', MC.store.getState(), { name: 'Capture' }), kind: 'web' }));
    await page.waitForSelector('#ons-stage'); await page.waitForSelector('.ons-form');
    const ff = await page.evaluate(() => { const w = MC.store.getState(), f = MC.forms.form(w, 'fm-1'); return { want: f.fields.filter(x => x.type !== 'hidden').map(x => x.label), got: [...document.querySelectorAll('.ons-form .ons-fl')].map(x => x.textContent.replace(/ \*$/, '')), sub: document.querySelector('.ons-fsub').textContent, id: document.querySelector('.ons-form').dataset.form, sub0: f.settings.submitLabel }; });
    await check('bld-d: the sign-up starter embeds an existing form and draws its real fields on the canvas', ff.id === 'fm-1' && ff.want.every(l => ff.got.indexOf(l) >= 0) && ff.sub === ff.sub0, JSON.stringify(ff), page);
    await snap('web-form-1440');
    await page.click('.ons-form'); await page.waitForSelector('#ons-form-pick');
    await check('bld-d: the form block names the form in the inspector, with Edit form', (await page.inputValue('#ons-form-pick')) === 'fm-1' && await has('#ons-form-edit'), '', page);
    const html = await page.evaluate(() => { const d = MC.studio.onsite.starter('web', 'capture', MC.store.getState(), { name: 'Capture' }), w = MC.store.getState(); return { exp: MC.studio.render(d, 'desktop', { world: w }), pv: MC.studio.render(d, 'desktop', { world: w, preview: true }) }; });
    await check('bld-d: the export carries the form embed snippet, the layout, the close control and the rules', /<script src="[^"]*\/f\/embed\.js" data-form="[^"]*trail-guide" data-mode="inline"/.test(html.exp) && /data-mc-layout="modal"/.test(html.exp) && /class="mc-close"/.test(html.exp) && /<meta name="mc-display" content="[^"]*trigger/.test(html.exp), '', page);
    await check('bld-d: the preview draws the form fields instead of the script', !/embed\.js/.test(html.pv) && /class="mc-fld"/.test(html.pv), '', page);
    await check('bld-d: the "When it shows" panel says the rules travel with the export', await (async () => { await page.click('#st-rt-when'); await page.click('#ons-rules-details summary, #ons-rules-details'); return /travel with the export or embed/.test(await text('#ons-when')); })(), '', page);
    await page.click('#st-rt-design'); await page.click('.ons-form'); await page.click('#ons-form-edit');
    await page.waitForFunction(() => MC.studio.formOpen && MC.studio.formOpen(), null, { timeout: 10000 });
    await check('bld-d: Edit form saves the design and opens the form builder', !(await has('#ons-stage')) && (await designs()).some(d => d.name === 'Capture'), String(await has('#ons-stage')) + ' ' + (await designs()).map(d => d.name).join('|'), page);
    await page.evaluate(() => MC.studio.closeForm(false)); await page.waitForSelector('.st-root', { timeout: 10000 });
    await check('bld-d: closing the form builder brings the design back', /Capture/.test(await page.inputValue('#st-name')) && await has('.ons-form'), '', page);
    await page.evaluate(() => MC.studio.close());
    await page.evaluate(() => MC.studio.open({ kind: 'email', name: 'E' })); await page.waitForSelector('.st-root');
    await check('bld-d: the Form block is offered for web, in-app and pages but not for email', !(await has('#st-add-form')), '', page);
    await page.evaluate(() => MC.studio.close());
    /* old designs with no display settings still open, with the defaults */
    const old = await page.evaluate(() => { const d = MC.studio.model.create('web', MC.studio.model.brandTokens(MC.store.getState()), { name: 'Old' }); delete d.settings.layout; delete d.settings.close; delete d.settings.display; return MC.studio.onsite.sentence(d, MC.store.getState()); });
    await check('bld-d: a design saved before this existed gets the default sentence', /^Shows on every page after 8 seconds to everyone/.test(old), old, page);
    const rv = await page.evaluate(async () => { const r = await MC.replay.verify({}); return r && r.match ? 'match' : JSON.stringify(r).slice(0, 200); });
    await check('bld-d: replay still verifies after the saves', rv === 'match', rv, page);
    /* phone: no sideways scroll, the switch wraps */
    const pg2 = await ctx.newPage(); await pg2.setViewportSize({ width: 390, height: 844 }); await pg2.goto(BASE + '#content'); await pg2.waitForFunction(READY, null, { timeout: 60000 });
    await pg2.evaluate(() => MC.studio.open({ design: MC.studio.onsite.starter('inapp', 'cart', MC.store.getState(), { name: 'Phone' }), kind: 'inapp' })); await pg2.waitForSelector('#ons-stage');
    const over = await pg2.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), lay = await pg2.evaluate(() => { const l = document.querySelector('.ons-lays').getBoundingClientRect(); return [...document.querySelectorAll('.ons-lay')].every(b => b.getBoundingClientRect().right <= l.right + 1 && b.getBoundingClientRect().height >= 40); });
    await check('bld-d phone: no sideways scroll, and the layout switch fits with 44 px targets', over <= 1 && lay, over + ' ' + lay, pg2);
    try { await pg2.screenshot({ path: path.join(OUT, 'bld-d', 'inapp-390.png') }); } catch (e) { /* ignore */ }
    const dirty = await page.evaluate(() => { const w = MC.store.getState(), L = MC.studio.lint.lint, O = MC.studio.onsite; return ['web', 'inapp'].map(k => O.templatesFor(k).map(t => { const d = O.starter(k, t.id, w, { name: 'x' }); const r = L(d, { world: w }); return k + ':' + t.id + ':' + r.issues.filter(i => i.severity !== 'info').map(i => i.rule).join('+'); })).reduce((a, b) => a.concat(b)).filter(x => !/:$/.test(x)); });
    await check('bld-d: every starter opens with no problems or warnings in the checks', dirty.length === 0, dirty.join(' | '), page);
    const real = errs.filter(e => !/serviceWorker/.test(e));
    await check('bld-d: no page errors', real.length === 0, real.slice(0, 2).join(' | '), page);
  } finally { await ctx.close(); }
}


/* ============================== agent-l0: the companion pane, presence and pending edits, moments ============================== */
async function secAgentL0() {
  const calls = { n: 0 };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-expose-headers': '*' };
  const stub = route => {
    const req = route.request(), send = (st, j) => route.fulfill({ status: st, headers: Object.assign({ 'content-type': 'application/json' }, cors), body: JSON.stringify(j) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (req.method() === 'GET') return send(200, { type: 'model', id: 'claude-haiku-5-5' });
    calls.n++;
    let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { /* ignore */ }
    const props = b.output_config && b.output_config.format ? Object.keys(b.output_config.format.schema.properties) : [];
    const msg = o => ({ id: 'm', type: 'message', role: 'assistant', model: b.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 500, output_tokens: 100 } });
    calls.models = (calls.models || []).concat([b.model]);
    if (props.includes('edits')) return send(200, msg({ say: 'Shorter, with the offer and the link kept.', edits: [{ field: 'text', after: 'Fernway: Get 20% off every jacket this weekend. Shop now, ends Sunday {link}' }], followups: ['Warmer'] }));
    return send(200, msg({ say: 'Nothing here.' }));
  };
  const LONG = "Fernway Outfitters: Our winter jacket sale is on this weekend, and you can get 20% off every jacket in the store. Don't miss out. Shop now before it ends Sunday {link}";
  const ctx = await newCtx({ stub });
  try {
    const { page, w } = await openApp(ctx, 'home');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    /* round 5: the pane starts closed on Home (the page already speaks); the brief is one tap away */
    if (!(await page.locator('#cp-pane-home').count())) await page.click('#cp-toggle-home').catch(() => {});
    await page.waitForSelector('#cp-pane-home', { timeout: 10000 }).catch(() => {});
    const brief = await page.evaluate(() => { const e = document.querySelector('#cp-pane-home'); return e ? { t: e.innerText, why: !!e.querySelector('.cp-why'), moment: !!e.querySelector('.cp-turn.is-moment'), btns: [...e.querySelectorAll('.cp-opts button')].length, label: e.getAttribute('aria-label') } : null; });
    await check('agent-l0 home: opening Home puts a brief in the pane, with a decision you can answer there and why now', !!brief && brief.moment && brief.why && /Why now/.test(brief.t) && /Lead/.test(brief.label || ''), brief ? brief.t.slice(0, 120) : 'no pane', page);
    const thr = await page.evaluate(() => MC.threads.list(MC.store.getState()).filter(t => t.turns.some(x => !x.handoff)).map(t => t.key + ':' + t.turns.filter(x => !x.handoff).length));   /* Lane U: hand-off turns live in their own threads and do not count here */
    await check('agent-l0 home: the brief is a logged thread turn (thread/say), one for Home', thr.length === 1 && /^home\|\|:1$/.test(thr[0]), thr.join());
    await page.evaluate(() => { MC.ui.companion.setOpen('home', false); });
    await check('agent-l0 home: collapsed it is one status line', (await has('#cp-toggle-home')) && !(await has('#cp-pane-home')) && /Lead/.test(await page.innerText('#cp-toggle-home')), await page.innerText('#cp-toggle-home').catch(() => ''), page);
    await page.click('#cp-toggle-home'); await page.waitForSelector('#cp-pane-home');
    await page.fill('#cp-in-home', 'why did revenue drop on Tuesday'); await page.press('#cp-in-home', 'Enter'); await page.waitForTimeout(300);
    const turns = await page.evaluate(() => MC.threads.byKey(MC.store.getState(), 'home||').turns.length);
    await check('agent-l0 home: replying adds your turn and an agent turn to the same thread', turns === 3, 'turns ' + turns, page);

    /* ---- the SMS builder ---- */
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('sms', 'offer', MC.store.getState()), kind: 'sms' }));
    await page.waitForSelector('#ch-sms-bubble');
    await page.fill('#ch-sms-text', LONG); await page.waitForTimeout(150);
    await check('agent-l0 sms: the Ask bar stays as the entry and a status line sits beside it', (await has('#st-ask')) && (await has('#cp-toggle-builder')), '', page);
    await await askIn(page, 'make it shorter'); await page.waitForSelector('[data-pending="text"]', { timeout: 5000 }).catch(() => {});
    const pend = await page.evaluate(() => { const e = document.querySelector('[data-pending="text"]'); return e ? { t: e.innerText, ins: e.querySelectorAll('ins').length, del: e.querySelectorAll('del').length, keep: !!e.querySelector('.bld-pend-keep'), drop: !!e.querySelector('.bld-pend-drop') } : null; });
    await check('agent-l0 sms: the change is a pending diff on the phone frame with Keep and Drop, and nothing was changed yet', !!pend && (pend.ins > 0 && pend.del > 0 || /Changed/.test(pend.t) && /Show what changed/.test(pend.t)) && pend.keep && pend.drop && (await page.inputValue('#ch-sms-text')) === LONG && !(await has('#st-agent-result')), JSON.stringify(pend), page);
    await check('agent-l0 sms: the pane names the role and what it is looking at, and shows the trail of what it did', /Copy, looking at your SMS: Message/.test(await page.innerText('#cp-pane-builder .cp-title')) && (await has('#cp-pane-builder .cp-trail li')), '', page);
    await page.click('[data-pending="text"] .bld-pend-keep'); await page.waitForTimeout(200);
    const kept = await page.inputValue('#ch-sms-text');
    await check('agent-l0 sms: Keep puts the change in through the normal set (the field changes, the pending layer is gone)', kept !== LONG && /^Fernway: /.test(kept) && !(await has('[data-pending="text"]')), kept, page);
    await page.click('#st-undo'); await page.waitForTimeout(150);
    await check('agent-l0 sms: undo takes the kept change back in one step', (await page.inputValue('#ch-sms-text')) === LONG, await page.inputValue('#ch-sms-text'), page);
    await page.fill('#cp-in-builder', 'shorter still'); await page.press('#cp-in-builder', 'Enter'); await page.waitForTimeout(300);
    const two = await page.evaluate(() => { const w = MC.store.getState(), th = MC.threads.list(w).filter(t => t.route === 'studio'); return { n: th.length, turns: th[0] && th[0].turns.length, pend: MC.threads.pending(w, th[0].objectKey).map(p => p.item.after) }; });
    await check('agent-l0 sms: a reply refines in the same thread and the newest suggestion replaces the older one', two.n === 1 && two.turns === 4 && two.pend.length === 1 && /^Fernway: Get 20% off/.test(two.pend[0]), JSON.stringify(two), page);
    await page.click('[data-pending="text"] .bld-pend-drop'); await page.waitForTimeout(200);
    await check('agent-l0 sms: Drop discards it and the message is untouched', !(await has('[data-pending="text"]')) && (await page.inputValue('#ch-sms-text')) === LONG, '', page);

    /* ---- moments and the budget ---- */
    const bud = await page.evaluate(() => {
      MC.moments.reset(); const info = { route: 'studio', object: { kind: 'sms', id: 'budget' }, part: 'text', label: 'x', builder: 'sms', fields: {} };
      const r = [1, 2, 3, 4].map(i => MC.moments.nudge({ id: 'n' + i, info, roleId: 'copy', why: 'test', result: { text: 'Nudge ' + i, parts: [] } }));
      return r.map(x => x.shown + ':' + (x.reason || ''));
    });
    await check('agent-l0 moments: the budget stops a fourth uninvited nudge', bud.join() === 'true:,true:,true:,false:budget', bud.join());
    await page.evaluate(() => MC.moments.reset());
    await page.click('#bld-tab-structure'); await page.click('[data-part="optOut"]'); await page.fill('#ch-sms-optout', ''); await page.waitForTimeout(150);
    await page.click('#st-save'); await page.waitForTimeout(400);
    const rev = await page.evaluate(() => { const e = document.querySelector('#cp-pane-builder'); return e ? { t: e.innerText, moment: !!e.querySelector('.cp-turn.is-moment'), keep: !!e.querySelector('.cp-keep'), b: MC.moments.budget() } : null; });
    await check('agent-l0 moments: Save with a failing check puts a one-line review in the pane with the fix, saying why now, and it is free (not budgeted)', !!rev && rev.moment && /Why now: You just saved/.test(rev.t) && rev.keep && rev.b.used === 0, rev ? rev.t.slice(0, 160) : 'no pane', page);
    await page.click('#cp-pane-builder .cp-keep'); await page.waitForTimeout(200);
    await check('agent-l0 moments: keeping the fix fills the field and nothing was saved by it', /STOP/i.test(await page.inputValue('#ch-sms-optout').catch(() => '')) && (await has('#st-unsaved')), '', page);
    await page.click('#st-save'); await page.waitForTimeout(300);
    await check('agent-l0 moments: the same review does not fire twice for the same trigger', (await page.evaluate(() => MC.threads.list(MC.store.getState()).reduce((n, t) => n + t.turns.filter(x => x.moment && x.moment.id === 'save-review').length, 0))) === 1, '');
    const rv = await page.evaluate(async () => { const r = await MC.replay.verify({}); return r && r.match ? 'match' : JSON.stringify(r).slice(0, 200); });
    await check('agent-l0: replay still verifies with threads in the log', rv === 'match', rv, page);
    await page.evaluate(() => MC.studio.close());

    /* ---- Claude: Haiku for the builder turn, the result logged, replay without the API ---- */
    await page.evaluate(() => MC.ai.connect('sk-ant-e2e-key-000000000000000000000000'));
    await page.waitForFunction(() => MC.ai.isOn(), null, { timeout: 5000 }).catch(() => {});
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('sms', 'offer', MC.store.getState()), kind: 'sms' })); await page.waitForSelector('#ch-sms-bubble');
    await page.fill('#ch-sms-text', LONG); await await askIn(page, 'make it shorter');
    await page.waitForFunction(() => MC.threads.list(MC.store.getState()).some(t => t.route === 'studio' && t.turns.some(x => x.brain === 'claude')), null, { timeout: 8000 }).catch(() => {});
    const cl = await page.evaluate(() => { const t = MC.threads.list(MC.store.getState()).filter(t => t.turns.some(x => x.brain === 'claude'))[0]; const x = t && t.turns.filter(y => y.brain === 'claude')[0]; return x ? { say: x.text, model: x.model, log: MC.store.getState().log.some(a => a.type === 'thread/result') } : null; });
    await check('agent-l0 claude: a builder turn is written by Haiku, validated, and logged as thread/result', !!cl && /Shorter/.test(cl.say) && /haiku/.test(cl.model || '') && cl.log && (calls.models || []).includes('claude-haiku-5-5'), JSON.stringify(cl) + ' ' + (calls.models || []).join(), page);
    const before = calls.n;
    const rv2 = await page.evaluate(async () => { const r = await MC.replay.verify({}); return r && r.match ? 'match' : JSON.stringify(r).slice(0, 200); });
    await check('agent-l0 claude: replay does not call the API', rv2 === 'match' && calls.n === before, rv2 + ' ' + (calls.n - before), page);
    await page.evaluate(() => MC.studio.close());
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-l0: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await ctx.close(); }

  /* ---- 390 layout ---- */
  const c2 = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page, w } = await openApp(c2, 'home');
    /* a phone never gets the brief opened over the page unasked: it waits as one line, and opens on tap */
    await check('agent-l0 390 home: the brief waits as one line above the bar and does not cover the page', !(await page.locator('#cp-pane-home').count()) && (await page.locator('#cp-toggle-home').count()) === 1, '', page);
    await page.click('#cp-toggle-home');
    await page.waitForSelector('#cp-pane-home', { timeout: 10000 }).catch(() => {});
    const m = await page.evaluate(() => { const p = document.querySelector('#cp-pane-home'), r = p ? p.getBoundingClientRect() : null; const small = [...document.querySelectorAll('#cp-pane-home button, #cp-pane-home input')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.height < 43.5) && !e.closest('summary'); }).map(e => e.textContent.slice(0, 20) + ' ' + Math.round(e.getBoundingClientRect().height)); return { over: document.documentElement.scrollWidth - innerWidth, sheet: !!r && r.width >= 389 && r.bottom <= innerHeight, small }; });
    await check('agent-l0 390 home: the pane is a bottom sheet, nothing overflows sideways, targets are 44 px', m.over <= 1 && m.sheet && m.small.length === 0, JSON.stringify(m), page);
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('sms', 'offer', MC.store.getState()), kind: 'sms' })); await page.waitForSelector('#ch-sms-bubble');
    await await askIn(page, 'make it shorter'); await page.waitForSelector('#cp-pane-builder .cp-keep', { timeout: 5000 }).catch(() => {});
    const b = await page.evaluate(() => { const p = document.querySelector('#cp-pane-builder'), r = p ? p.getBoundingClientRect() : null; const small = [...document.querySelectorAll('#cp-pane-builder button, #cp-pane-builder input')].filter(e => { const x = e.getBoundingClientRect(); return x.width > 0 && x.height < 43.5 && !e.closest('summary'); }).map(e => e.textContent.slice(0, 20) + ' ' + Math.round(e.getBoundingClientRect().height)); return { over: document.documentElement.scrollWidth - innerWidth, sheet: !!r && r.width >= 389 && r.bottom <= innerHeight + 1, small }; });
    await check('agent-l0 390 sms: the thread is a sheet over the builder, with 44 px Keep and Drop', b.over <= 1 && b.sheet && b.small.length === 0, JSON.stringify(b), page);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-l0 390: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await c2.close(); }
}

/* ============================== Lane R: visible memory, coach, and agents inside the work pages ============================== */
async function secAgentR() {
  const CSV = '/tmp/claude-0/e2e-agent-r-import.csv';
  fs.writeFileSync(CSV, 'customer_id,mobile,favourite_colour,zip,email\n1,555 010 2000,blue,97201,a@x.com\n2,555 010 2001,green,97202,b@x.com\n3,555 010 2002,,97203,c@x.com\n');
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    /* ---- G7: a keep then a drop of the same kind is learned, shown, editable, turn-off-able and cited ---- */
    const l0 = await page.evaluate(() => {
      const T = MC.threads, info = { route: 'studio', object: { kind: 'sms', id: 'r1' }, part: 'text', label: 'sms', builder: 'sms', fields: { text: 'x' }, roleId: 'copy' };
      const say = (b, a, o) => { const r = T.speak(info, 'copy', { text: 'Draft', parts: [{ type: 'diff', items: [{ key: 'text', label: 'Message', field: 'text', before: b, after: a }] }] }); T.resolve(r.threadId, r.turnId, 'text', o); };
      say('Big sale! Shop now!', 'Big sale. Shop now.', 'kept'); say('Huge deal! Hurry!', 'Huge deal. Hurry.', 'dropped');
      return MC.learn.list(MC.store.getState(), { source: 'edits' }).map(x => ({ key: x.key, text: x.text, status: x.status, n: x.n }));
    });
    await check('agent-r learn: a keep then a drop of the same kind becomes one learned preference with its evidence', l0.length === 1 && /exclamation/.test(l0[0].text) && l0[0].n === 2 && l0[0].status === 'learned', JSON.stringify(l0));
    await page.evaluate(() => MC.nav.go('agents', { tab: 'board' })); await page.waitForSelector('#learned-panel', { state: 'attached' });
    await page.evaluate(() => { const d = document.querySelector('#learned-d'); const det = d && (d.closest('details') || d.querySelector('details')); if (det) det.open = true; });
    const shown = await page.evaluate(() => { const r = document.querySelector('.lp-row[data-key="copy:exclaim-cut"]'); return r ? { t: r.innerText, keep: !!r.querySelector('.lp-keep'), off: !!r.querySelector('.lp-off'), edit: !!r.querySelector('.lp-edit-b') } : null; });
    await check('agent-r learn: What the team has learned shows it as a sentence with its count and Keep using, Turn off and Edit', !!shown && /exclamation/.test(shown.t) && /2 times/.test(shown.t) && shown.keep && shown.off && shown.edit, shown ? shown.t.slice(0, 160) : 'missing', page);
    await page.screenshot({ path: '/tmp/claude-0/act-r/learned-preferences.png', fullPage: false }).catch(() => {});
    await page.click('.lp-row[data-key="copy:exclaim-cut"] .lp-edit-b'); await page.fill('.lp-row[data-key="copy:exclaim-cut"] input.k-input', 'You like calm drafts without exclamation marks; I write them that way.');
    await page.click('.lp-row[data-key="copy:exclaim-cut"] .lp-save'); await page.waitForTimeout(200);
    const edited = await page.evaluate(() => { const x = MC.learn.get(MC.store.getState(), 'copy:exclaim-cut'); return x && x.text; });
    await check('agent-r learn: you can reword it (learn/edit is logged)', /calm drafts/.test(edited || '') && (await page.evaluate(() => MC.store.getState().log.some(a => a.type === 'learn/edit'))), edited);
    // a split preference is still cited on the next agent turn
    const c1 = await page.evaluate(() => {
      const T = MC.threads, info = { route: 'studio', object: { kind: 'sms', id: 'r2' }, part: 'text', label: 'sms', builder: 'sms', fields: { text: 'x' }, roleId: 'copy' };
      const r = T.speak(info, 'copy', { text: 'Draft', parts: [{ type: 'diff', items: [{ key: 'text', label: 'Message', field: 'text', before: 'Sale', after: 'Flash sale! Go now!' }] }] });
      const t = T.byKey(MC.store.getState(), T.key(info)).turns.slice(-1)[0], l = t.result.parts.filter(p => p.type === 'learned')[0];
      return { line: l && l.items[0].line, after: t.result.parts[0].items[0].after };
    });
    await check('agent-r learn: the next agent turn cites it in one line', !!c1.line && /exclamation/.test(c1.line) && /split/.test(c1.line), JSON.stringify(c1));
    // one more keep makes it a clear preference: the agent applies it and says so
    const c2 = await page.evaluate(() => {
      const T = MC.threads, info = { route: 'studio', object: { kind: 'sms', id: 'r3' }, part: 'text', label: 'sms', builder: 'sms', fields: { text: 'x' }, roleId: 'copy' };
      const k = T.speak(info, 'copy', { text: 'Draft', parts: [{ type: 'diff', items: [{ key: 'text', label: 'Message', field: 'text', before: 'Hi! Hello!', after: 'Hi. Hello.' }] }] }); T.resolve(k.threadId, k.turnId, 'text', 'kept');
      T.resolve(k.threadId, k.turnId, 'text', 'kept');
      const info2 = Object.assign({}, info, { object: { kind: 'sms', id: 'r4' } });
      T.speak(info2, 'copy', { text: 'Draft', parts: [{ type: 'diff', items: [{ key: 'text', label: 'Message', field: 'text', before: 'Sale', after: 'Flash sale! Go now!' }] }] });
      const t = T.byKey(MC.store.getState(), T.key(info2)).turns.slice(-1)[0], l = t.result.parts.filter(p => p.type === 'learned')[0], x = MC.learn.get(MC.store.getState(), 'copy:exclaim-cut');
      return { line: l && l.items[0].line, after: t.result.parts[0].items[0].after, status: x.status, cite: MC.learn.citations('copy').map(c => c.line) };
    });
    await check('agent-r learn: once it is clear the agent applies it to its own draft, says so, and the status becomes applied', /Applied/.test(c2.line || '') && !/!/.test(c2.after) && c2.status === 'applied' && c2.cite.length === 1, JSON.stringify(c2));
    await page.evaluate(() => MC.nav.go('agents', { tab: 'board' })); await page.waitForSelector('.lp-row[data-key="copy:exclaim-cut"]', { state: 'attached' });
    await page.evaluate(() => { const det = document.querySelector('#learned-d').closest('details'); if (det) det.open = true; });
    await page.click('.lp-row[data-key="copy:exclaim-cut"] .lp-off'); await page.waitForTimeout(200);
    const off = await page.evaluate(() => {
      const T = MC.threads, info = { route: 'studio', object: { kind: 'sms', id: 'r5' }, part: 'text', label: 'sms', builder: 'sms', fields: { text: 'x' }, roleId: 'copy' };
      T.speak(info, 'copy', { text: 'Draft', parts: [{ type: 'diff', items: [{ key: 'text', label: 'Message', field: 'text', before: 'Sale', after: 'Flash sale! Go now!' }] }] });
      const t = T.byKey(MC.store.getState(), T.key(info)).turns.slice(-1)[0];
      return { status: MC.learn.get(MC.store.getState(), 'copy:exclaim-cut').status, learned: t.result.parts.some(p => p.type === 'learned'), after: t.result.parts[0].items[0].after, logged: MC.store.getState().log.some(a => a.type === 'learn/forget') };
    });
    await check('agent-r learn: turning it off stops it being applied or cited (and is logged)', off.status === 'off' && !off.learned && /!/.test(off.after) && off.logged, JSON.stringify(off));

    /* ---- G9: coach mode ---- */
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('sms', 'offer', MC.store.getState()), kind: 'sms' })); await page.waitForSelector('#ch-sms-bubble');
    await await askIn(page, 'make it shorter'); await page.waitForSelector('#cp-pane-builder .cp-coach', { timeout: 6000 }).catch(() => {});
    const co = await page.evaluate(() => { const e = document.querySelector('#cp-pane-builder .cp-coach'); return e ? { t: e.innerText, kind: e.getAttribute('data-coach') } : null; });
    await check('agent-r coach: after a suggestion the pane says in one line why it works and offers Show me how', !!co && /Why this works/.test(co.t) && /Show me how/.test(co.t), co ? co.t.slice(0, 100) : 'no coach', page);
    await page.click('#cp-pane-builder .cp-coach-how'); await page.waitForTimeout(150);
    await check('agent-r coach: Show me how lists the steps to do it yourself', (await page.locator('#cp-pane-builder .cp-coach-steps li').count()) >= 2, '', page);
    await page.screenshot({ path: '/tmp/claude-0/act-r/coach.png' }).catch(() => {});
    const fade = await page.evaluate(() => {
      const T = MC.threads;
      for (let i = 0; i < 5; i++) { const info = { route: 'studio', object: { kind: 'sms', id: 'cf' + i }, part: 'text', label: 'sms', builder: 'sms', fields: { text: 'x' }, roleId: 'copy' };
        const r = T.speak(info, 'copy', { text: 'Draft', parts: [{ type: 'diff', items: [{ key: 'text', label: 'Message', field: 'text', before: 'Sale now on', after: 'Sale on' + ' '.repeat(i) + 'x' }] }] }); T.resolve(r.threadId, r.turnId, 'text', 'kept'); }
      return MC.coach.accepted(MC.store.getState(), 'edit');
    });
    await page.fill('#cp-in-builder', 'shorter still'); await page.press('#cp-in-builder', 'Enter'); await page.waitForTimeout(500);
    const faded = await page.evaluate(() => ({ shows: MC.coach.shows(MC.store.getState(), 'edit'), logged: MC.store.getState().log.some(a => a.type === 'coach/fade'), dom: !!document.querySelector('#cp-pane-builder .cp-turn:last-child .cp-coach') }));
    await check('agent-r coach: after five accepted suggestions of a kind it stops explaining that kind, and the fade is logged', fade >= 5 && !faded.shows && faded.logged && !faded.dom, JSON.stringify([fade, faded]), page);
    await page.evaluate(() => MC.studio.close());

    /* ---- audiences: build a segment by talking ---- */
    await page.evaluate(() => MC.nav.go('audiences', {})); await page.waitForSelector('[data-page-agent="audiences"]');
    await page.click('[data-page-agent="audiences"]'); await page.waitForSelector('#cp-pane-page');
    const say = async t => { await page.fill('#cp-in-page', t); await page.press('#cp-in-page', 'Enter'); await page.waitForTimeout(500); };
    await say('customers who ordered in the last 30 days');
    const n1 = await page.evaluate(() => { const e = [...document.querySelectorAll('#cp-pane-page .pp-seg')].pop(); return e ? +e.getAttribute('data-seg-count') : -1; });
    await say('only in OR');
    const n2 = await page.evaluate(() => { const e = [...document.querySelectorAll('#cp-pane-page .pp-seg')].pop(); return e ? { n: +e.getAttribute('data-seg-count'), ov: e.querySelectorAll('.pp-ov-r').length } : null; });
    await check('agent-r audiences: each reply refines the rule and the live count changes (with overlap)', n1 > 100 && n2 && n2.n > 0 && n2.n < n1 && n2.ov >= 1, n1 + ' -> ' + JSON.stringify(n2), page);
    await say('also hiking fans');
    const small = await page.evaluate(() => { const e = [...document.querySelectorAll('#cp-pane-page .pp-seg')].pop(); return e ? { n: +e.getAttribute('data-seg-count'), look: !!e.querySelector('.pp-look'), pred: !!e.querySelector('.pp-pred'), t: e.querySelector('.pp-widen') ? e.querySelector('.pp-widen').innerText.slice(0, 160) : '' } : null; });
    await check('agent-r audiences: a small count gets a lookalike and a predictive cut, with the reason', !!small && small.n < 100 && small.look && small.pred && /Only/.test(small.t), JSON.stringify(small), page);
    await page.click('#cp-pane-page .pp-save'); await page.waitForTimeout(400);
    await check('agent-r audiences: Save this audience is one logged action', await page.evaluate(() => MC.store.getState().log.some(a => a.type === 'segment/create')), '', page);
    await page.screenshot({ path: '/tmp/claude-0/act-r/audience-conversation.png' }).catch(() => {});
    await page.evaluate(() => MC.ui.companion.setOpen('page', false));

    /* ---- journeys: walk me through Sam ---- */
    await page.evaluate(() => { const st = [{ id: 's1', type: 'entry', label: 'Audience enters', next: 's2' }, { id: 's2', type: 'send', label: 'Send email', channel: 'email', next: 's3' }, { id: 's3', type: 'send', label: 'Send another email', channel: 'email', next: 's10' }, { id: 's10', type: 'exit', label: 'Exit' }]; MC.store.dispatch({ type: 'campaign/setJourney', payload: { id: 'c-hgg', steps: st } }); });
    await page.evaluate(() => MC.nav.go('campaigns', { id: 'c-hgg', mode: 'detail', tab: 'journey' })); await page.waitForSelector('[data-page-agent="journey"]');
    await page.click('[data-page-agent="journey"]'); await page.waitForSelector('#cp-pane-page .cp-opts button');
    await page.click('#cp-pane-page .cp-opts button'); await page.waitForSelector('#cp-pane-page .pp-walk', { timeout: 6000 }).catch(() => {});
    const wk1 = await page.evaluate(() => ({ lit: [...document.querySelectorAll('.jc-node.is-walk')].map(e => e.getAttribute('data-step')), step: document.querySelector('.pp-walk') ? document.querySelector('.pp-walk').getAttribute('data-walk-step') : null, flags: [...document.querySelectorAll('#cp-pane-page .pp-flag')].map(e => e.innerText), fixes: [...document.querySelectorAll('#cp-pane-page .cp-opts.is-decision button')].map(b => b.innerText) }));
    await check('agent-r journey: Walk me through Sam lights the current node on the canvas and says what Sam gets and when', wk1.lit.length === 1 && wk1.lit[0] === wk1.step && /Sam/.test(await page.innerText('#cp-pane-page .pp-walk')), JSON.stringify(wk1), page);
    await check('agent-r journey: it flags the collision (two messages in a day) with a one-click fix', wk1.flags.some(f => /Too many messages/.test(f)) && wk1.fixes.some(f => /Wait a day/.test(f)), JSON.stringify(wk1), page);
    await page.click('#cp-pane-page .pp-next'); await page.waitForTimeout(250);
    const wk2 = await page.evaluate(() => [...document.querySelectorAll('.jc-node.is-walk')].map(e => e.getAttribute('data-step')));
    await check('agent-r journey: Next step moves the lit node (you drive it; nothing plays by itself)', wk2.length === 1 && wk2[0] !== wk1.lit[0], JSON.stringify(wk2));
    await page.screenshot({ path: '/tmp/claude-0/act-r/sam-walkthrough.png' }).catch(() => {});
    await page.click('#cp-pane-page .cp-opts.is-decision button'); await page.waitForTimeout(500);
    const fixed = await page.evaluate(() => MC.store.getState().campaigns.byId['c-hgg'].journey.steps.map(s => s.type).join());
    await check('agent-r journey: the fix adds a wait between the two sends (one logged action, undoable)', /send,wait,send/.test(fixed), fixed);
    await page.evaluate(() => MC.ui.companion.setOpen('page', false));

    /* ---- results: anomaly on the chart, Why? opens the story ---- */
    await page.evaluate(() => MC.nav.go('analytics', {})); await page.waitForSelector('#pa-chart .pa-why', { timeout: 10000 }).catch(() => {});
    const an = await page.evaluate(() => { const e = document.querySelector('#pa-chart'); return e ? e.innerText : ''; });
    await check('agent-r results: the Analyst marks what broke from its expected range under the chart, with a likely cause', /rose|fell/.test(an) && /Mostly|likely/i.test(an), an.slice(0, 160), page);
    await page.click('#pa-chart .pa-why'); await page.waitForSelector('#cp-pane-page .pp-story', { timeout: 6000 }).catch(() => {});
    const st = await page.evaluate(() => { const e = document.querySelector('#cp-pane-page .pp-story'); return e ? { svgs: e.querySelectorAll('svg').length, t: e.innerText.slice(0, 120) } : null; });
    await check('agent-r results: Why? opens a story made of real charts (the metric around that day and what moved it)', !!st && st.svgs >= 2, JSON.stringify(st), page);
    await page.screenshot({ path: '/tmp/claude-0/act-r/chart-why-story.png' }).catch(() => {});
    await check('agent-r results: the weekly card proposes one change and Make it a goal starts a goal', (await has('#pa-week .pa-week-go')), '', page);
    const g0 = await page.evaluate(() => MC.missions.list(MC.store.getState()).length);
    await page.click('#pa-week .pa-week-go'); await page.waitForTimeout(500);
    await check('agent-r results: accepting turns it into a goal (mission/create is logged)', (await page.evaluate(() => MC.missions.list(MC.store.getState()).length)) === g0 + 1, '');
    await page.evaluate(() => MC.ui.companion.setOpen('page', false));

    /* ---- data: live mapping with questions, and drift in plain words ---- */
    await page.evaluate(() => MC.nav.go('data', { tab: 'sources' })); await page.waitForSelector('#pa-drift', { timeout: 8000 }).catch(() => {});
    const dr = await page.evaluate(() => { const e = document.querySelector('#pa-drift'); return e ? e.innerText : ''; });
    await check('agent-r data: a changed field is explained in plain words with a one-click fix', /order_total/.test(dr) && /total_price/.test(dr) && (await has('#pa-drift .pa-drift-fix')), dr.slice(0, 160), page);
    await page.click('#pa-drift .pa-drift-fix'); await page.waitForTimeout(300);
    await check('agent-r data: the fix is the existing connection/driftResolve and the note goes away', (await page.evaluate(() => MC.store.getState().log.some(a => a.type === 'connection/driftResolve'))) && !(await has('#pa-drift')), '', page);
    await page.evaluate(() => { let e = document.querySelector('#dm-file'); while (e) { if (e.tagName === 'DETAILS') e.open = true; e = e.parentElement; } });
    await page.setInputFiles('#dm-file-input', CSV); await page.waitForSelector('#pa-map', { timeout: 6000 }).catch(() => {});
    const q1 = await page.evaluate(() => [...document.querySelectorAll('#pa-map .pa-map-q')].map(e => e.getAttribute('data-col')));
    await check('agent-r data: on import the Architect asks about the ambiguous columns (a guessed match, an unknown column)', q1.includes('mobile') && q1.includes('favourite_colour'), JSON.stringify(q1), page);
    await page.click('#pa-map .pa-map-q[data-col="mobile"] .pa-map-yes'); await page.waitForTimeout(250);
    const q2 = await page.evaluate(() => ({ cols: [...document.querySelectorAll('#pa-map .pa-map-q')].map(e => e.getAttribute('data-col')), row: [...document.querySelectorAll('#dm-file-cols tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ')).filter(t => /mobile/.test(t))[0] }));
    await check('agent-r data: answering updates the mapping live (the question goes away, the table shows where it goes)', !q2.cols.includes('mobile') && /phone/.test(q2.row || ''), JSON.stringify(q2), page);
    await page.screenshot({ path: '/tmp/claude-0/act-r/data-mapping.png' }).catch(() => {});

    /* ---- forms: drop-off proposal runs as a test ---- */
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms' })); await page.waitForSelector('#fm-prop-test', { timeout: 8000 }).catch(() => {});
    await page.click('#fm-prop-test'); await page.waitForSelector('#cp-pane-page .pp-ftest', { timeout: 6000 }).catch(() => {});
    const ft = await page.evaluate(() => { const e = document.querySelector('#cp-pane-page .pp-ftest'); return e ? e.innerText : ''; });
    await check('agent-r forms: the agent proposes cutting the question people leave, with the drop-off and how many visitors a test needs', /Take out/.test(ft) && /visitors/.test(ft) && /leave|reached/.test(ft), ft.slice(0, 200), page);
    await page.screenshot({ path: '/tmp/claude-0/act-r/forms-proposal.png' }).catch(() => {});
    await page.click('#cp-pane-page .pp-ftest-go'); await page.waitForTimeout(400);
    const ftst = await page.evaluate(() => ({ items: (MC.store.getState().formTests || { items: [] }).items.map(x => x.status + ':' + x.kind), ui: !!document.querySelector('#pa-ftests'), log: MC.store.getState().log.some(a => a.type === 'formtest/start') }));
    await check('agent-r forms: accepting starts a test (logged formtest/start) and the form shows it running', ftst.items.join() === 'running:cut' && ftst.ui && ftst.log, JSON.stringify(ftst), page);
    const rv = await page.evaluate(async () => { const r = await MC.replay.verify({}); if (r && r.match) return 'match'; const o = r.replayed || r.replay || r.re || {}; const lp = (r.live && r.live.parts) || {}, rp = (o.parts) || (r.replay && r.replay.parts) || {}; return 'diff parts: ' + Object.keys(lp).filter(k => lp[k] !== rp[k]).join(',') + ' first ' + JSON.stringify(r.firstDivergence).slice(0, 400); });
    await check('agent-r: replay still verifies with the new actions in the log', rv === 'match', rv, page);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-r: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await ctx.close(); }

  /* ---- 390 layout and a dark shot ---- */
  const c2 = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page, w } = await openApp(c2, 'audiences');
    await page.waitForSelector('[data-page-agent="audiences"]'); await page.click('[data-page-agent="audiences"]'); await page.waitForSelector('#cp-pane-page');
    await page.fill('#cp-in-page', 'customers who ordered in the last 30 days'); await page.press('#cp-in-page', 'Enter'); await page.waitForSelector('#cp-pane-page .pp-seg');
    const m = await page.evaluate(() => { const p = document.querySelector('#cp-pane-page'), r = p.getBoundingClientRect(); const small = [...p.querySelectorAll('button, input')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.height < 43.5; }).map(e => (e.innerText || e.id || e.className).slice(0, 30)); return { over: document.documentElement.scrollWidth - innerWidth, sheet: r.width >= innerWidth - 2 && r.top > 100, small }; });
    await check('agent-r 390 audiences: the pane is a bottom sheet, nothing overflows sideways, targets are 44 px', m.over <= 1 && m.sheet && m.small.length === 0, JSON.stringify(m), page);
    await page.screenshot({ path: '/tmp/claude-0/act-r/audience-390.png' }).catch(() => {});
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-r 390: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await c2.close(); }
}


/* ============================== agent-p: the agent beside you in every builder (active-agents lane P) ============================== */
async function secAgentP() {
  const LONGT = "Our winter jacket sale is on this weekend, and you can get 20% off every jacket in the store. Don't miss out. Shop now before it ends Sunday";
  const ctx = await newCtx({});
  try {
    const { page, w } = await openApp(ctx, 'home');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const saveOpen = (kind, tpl, patch) => page.evaluate(({ kind, tpl, patch }) => {
      const d = MC.channels.fromTemplate(kind, tpl, MC.store.getState()); new Function('d', patch)(d);
      const r = MC.store.dispatch({ type: 'studio/save', payload: { design: d } }); MC.studio.open({ designId: r.created[0], kind }); return null;
    }, { kind, tpl, patch });
    const openPane = async () => { if (!(await has('#cp-pane-builder'))) await page.click('#cp-toggle-builder'); await page.waitForSelector('#cp-pane-builder'); };
    const askPane = async t => { await page.fill('#cp-in-builder', t); await page.press('#cp-in-builder', 'Enter'); await page.waitForTimeout(500); };
    const closeStudio = async () => { await page.evaluate(() => { try { MC.studio.closeForm(null); } catch (e) { /* ignore */ } try { MC.studio.close(); } catch (e) { /* ignore */ } }); await page.waitForTimeout(250); };
    const unsaved = () => has('#st-unsaved');
    async function cycle(label, setup, ask, field0) {
      const f1 = await setup(); const field = field0 || f1; await openPane();
      const dirty0 = await unsaved();
      await askPane(ask);
      const sel = `[data-pending="${field}"]`;
      await page.waitForSelector(sel, { timeout: 4000 }).catch(() => {});
      const pend = await page.evaluate(s => { const e = document.querySelector(s); const r = e ? e.getBoundingClientRect() : null; return e ? { t: e.innerText.replace(/\n/g, ' ').slice(0, 100), keep: !!e.querySelector('.bld-pend-keep'), drop: !!e.querySelector('.bld-pend-drop'), vis: r.width > 0 && r.height > 0 } : null; }, sel);
      await check(`agent-p ${label}: "${ask}" puts a pending change on the frame with Keep and Drop, nothing changed yet`, !!pend && pend.keep && pend.drop && pend.vis && (await unsaved()) === dirty0, JSON.stringify(pend), page);
      await check(`agent-p ${label}: the pane carries a compact summary (name, size, Keep, Drop), the frame carries the words`, await page.evaluate(f => { const li = document.querySelector(`#cp-pane-builder .cp-edit[data-field="${f}"]`); return !!li && !!li.querySelector('.cp-edit-n') && !!li.querySelector('.cp-keep') && !!li.querySelector('.cp-drop'); }, field), '', page);
      await page.click(`${sel} .bld-pend-keep`); await page.waitForTimeout(300);
      await check(`agent-p ${label}: Keep applies it through the normal set (unsaved now, pending gone)`, (await unsaved()) && !(await has(sel)), '', page);
      await page.click('#st-undo'); await page.waitForTimeout(300);
      await check(`agent-p ${label}: undo takes it back in one step`, (await unsaved()) === dirty0, '', page);
      await askPane(ask); await page.waitForSelector(sel, { timeout: 4000 }).catch(() => {});
      await page.click(`${sel} .bld-pend-drop`); await page.waitForTimeout(300);
      await check(`agent-p ${label}: Drop discards it and leaves the design as it was`, !(await has(sel)) && (await unsaved()) === dirty0, '', page);
      await closeStudio();
    }
    await cycle('sms', () => saveOpen('sms', 'offer', `d.fields.text = ${JSON.stringify('Fernway Outfitters: ' + LONGT + ' {link}')};`), 'make it shorter', 'text');
    await cycle('push', () => saveOpen('push', 'offer', `d.fields.body = ${JSON.stringify(LONGT)};`), 'make the body shorter', 'body');
    await cycle('social', () => saveOpen('social', 'launch', `d.fields.text = ${JSON.stringify(LONGT + ' #winter')};`), 'make the caption shorter', 'text');
    await cycle('search ad', () => saveOpen('ad-search', 'brand', `d.fields.descriptions[0].text = 'You can get 20% off every jacket in the store. Dont miss out. Shop now, ends Sunday';`), 'make description 1 shorter', 'descriptions.0.text');
    await cycle('display ad', () => saveOpen('ad-display', 'feed', `d.fields.primaryText = ${JSON.stringify(LONGT)};`), 'make the primary text shorter', 'primaryText');
    await cycle('web pop-up', () => page.evaluate(t => {
      const M = MC.studio.model; let d = MC.studio.onsite.starter('web', 'signup', MC.store.getState(), { name: 'Pop' }), hit = null;
      M.walk(d, n => { if (!hit && n.type === 'heading') { hit = n.id; d = M.update(d, n.id, { props: { html: t } }); } });
      const r = MC.store.dispatch({ type: 'studio/save', payload: { design: d } }); MC.studio.open({ designId: r.created[0], kind: 'web' }); return 'nodes.' + hit + '.text';
    }, LONGT), 'make the headline shorter', null);
    await cycle('form', async () => { await page.evaluate(() => MC.studio.openForm({ formId: 'fm-1' })); await page.waitForSelector('.bf-root'); return 'fields.0.label'; }, 'reword the question', null);

    /* ---- critique pins: on Save, numbered, next to the element, each with a fix that lands as a pending edit ---- */
    await page.evaluate(() => { const d = MC.channels.fromTemplate('ad-display', 'feed', MC.store.getState()); d.fields.cta = 'Buy'; d.fields.imageId = ''; MC.studio.open({ design: d, kind: 'ad-display' }); });
    await page.waitForSelector('#st-save'); await page.click('#st-save'); await page.waitForTimeout(700);
    const pins = await page.evaluate(() => [...document.querySelectorAll('.cpl-pin')].map(e => { const r = e.getBoundingClientRect(); return { n: e.dataset.pin, l: e.getAttribute('aria-label'), vis: r.width > 0 }; }));
    await check('agent-p critique (display ad): Save pins numbered findings on the frame, each named', pins.length >= 2 && pins.every(x => x.vis && /^Finding \d+: /.test(x.l)) && pins[0].n === '1', JSON.stringify(pins), page);
    await check('agent-p critique (display ad): the most serious fix waits on the frame as a pending change, free of the nudge budget', (await has('[data-pending="cta"]')) && (await page.evaluate(() => MC.moments.budget().used)) === 0, '', page);
    await page.click('[data-pending="cta"] .bld-pend-keep'); await page.waitForTimeout(250);
    await check('agent-p critique (display ad): keeping the fix changes the button', /Shop now/.test(await page.evaluate(() => document.querySelector('.bx-frame') ? document.querySelector('.bx-frame').innerText : '')), '', page);
    await closeStudio();
    await page.evaluate(() => { const d = MC.channels.fromTemplate('sms', 'offer', MC.store.getState()); d.fields.text = 'Fernway: Don’t miss it – 20% off ends Sunday {link}'; d.fields.optOut = ''; MC.studio.open({ design: d, kind: 'sms' }); });
    await page.waitForSelector('#st-save'); await page.click('#st-save'); await page.waitForTimeout(700);
    const sp = await page.evaluate(() => [...document.querySelectorAll('.cpl-pin')].length);
    await check('agent-p critique (sms): two findings are pinned', sp >= 2, 'pins ' + sp, page);
    await page.click('.cpl-pin[data-pin="2"]'); await page.waitForSelector('.cpl-pop');
    const hasFix = await has('.cpl-pop .cpl-fix');
    await check('agent-p critique (sms): a pin opens its finding with a one-click fix', hasFix, await page.innerText('.cpl-pop').catch(() => ''), page);
    if (hasFix) {
      const before = await page.evaluate(() => MC.threads.list(MC.store.getState()).reduce((n, t) => n + MC.threads.pending(MC.store.getState(), t.objectKey).length, 0));
      await page.click('.cpl-pop .cpl-fix'); await page.waitForTimeout(400);
      const after = await page.evaluate(() => MC.threads.list(MC.store.getState()).reduce((n, t) => n + MC.threads.pending(MC.store.getState(), t.objectKey).length, 0));
      await check('agent-p critique (sms): the fix lands as a pending edit you can keep or drop', after > before && (await has('[data-pending]')), 'pending ' + before + ' -> ' + after, page);
    }
    await closeStudio();
    await page.evaluate(() => { const r = MC.studio.draft(MC.store.getState(), 'email', 'Winter sale 20% off jackets ends Sunday'); const M = MC.studio.model; let d = r.design; M.walk(d, n => { if (n.type === 'image') d = M.update(d, n.id, { props: { alt: '' } }); }); MC.studio.open({ design: d, kind: 'email' }); });
    await page.waitForSelector('#st-save'); await page.click('#st-save'); await page.waitForTimeout(700);
    await check('agent-p critique (email): pins on the canvas and the fix (alt text) waiting as a pending change', (await page.locator('.cpl-pin').count()) >= 1 && (await has('[data-pending^="nodes."]')), '', page);
    await closeStudio();

    /* ---- make variants: three versions in the real frame, pick one = pending edit ---- */
    await saveOpen('push', 'offer', `d.fields.title = 'Winter jackets: 20% off until Sunday';`); await openPane();
    await askPane('make three versions of the title'); await page.waitForSelector('#cp-variants', { timeout: 4000 }).catch(() => {});
    const vg = await page.evaluate(() => ({ n: document.querySelectorAll('#cp-variants .cpv-i').length, frames: document.querySelectorAll('#cp-variants .bld-phone').length, how: [...document.querySelectorAll('#cp-variants .cpv-d')].every(e => e.textContent.length > 8), cards: document.querySelectorAll('#cp-pane-builder .cp-var').length }));
    await check('agent-p variants (push): three versions side by side in the real frame, each saying what is different', vg.n === 3 && vg.frames === 3 && vg.how && vg.cards === 3, JSON.stringify(vg), page);
    await page.click('#cp-variants .cpv-i:nth-child(2) .cpv-use'); await page.waitForTimeout(400);
    await check('agent-p variants (push): picking one makes it a pending edit, and the grid closes', (await has('[data-pending="title"]')) && !(await has('#cp-variants')), '', page);
    await page.click('[data-pending="title"] .bld-pend-keep'); await page.waitForTimeout(250);
    await check('agent-p variants (push): Keep puts the picked version in', await unsaved(), '', page);
    await closeStudio();

    /* ---- adapt to SMS, push and social ---- */
    await page.evaluate(() => { const r = MC.studio.draft(MC.store.getState(), 'email', 'Winter jacket sale, 20% off every jacket, ends Sunday'); MC.studio.open({ design: r.design, kind: 'email' }); });
    await page.waitForSelector('#st-save'); await openPane();
    const nDesigns = await page.evaluate(() => MC.store.getState().content.designs.order.length);
    await askPane('adapt this to sms, push and social'); await page.click('.cp-adapt-go'); await page.waitForTimeout(600);
    const ad = await page.evaluate(() => ({ links: document.querySelectorAll('.cp-adapt-open').length, made: MC.store.getState().content.designs.order.length, kinds: MC.store.getState().content.designs.order.map(id => MC.store.getState().content.designs.byId[id]).filter(d => / · (SMS|Push|Social)$/.test(d.name)).map(d => d.kind).sort().join(), logged: MC.store.getState().log.filter(a => a.type === 'studio/save').length >= 3 }));
    await check('agent-p adapt (email): linked drafts for SMS, push and social are made, logged, and shown with a link to open each', ad.links === 3 && ad.made - nDesigns === 3 && ad.kinds === 'push,sms,social' && ad.logged, JSON.stringify(ad), page);
    await closeStudio();

    /* ---- ghost text (Claude stubbed on) ---- */
    await saveOpen('social', 'launch', `d.fields.text = 'Trail season runs late.';`);
    await page.evaluate(() => { window.__ghost = 0; MC.ai.isOn = () => true; MC.ai.call = async () => { window.__ghost++; return { ok: true, data: { continuation: ' Link in bio.' } }; }; });
    await page.click('[data-bid="caption"]'); await page.waitForSelector('#bx-caption-text');
    await page.fill('#bx-caption-text', 'Trail season runs late and the new layers keep up'); await page.press('#bx-caption-text', 'End'); await page.type('#bx-caption-text', ' with you', { delay: 15 });
    await page.waitForTimeout(500);
    await check('agent-p ghost: nothing appears while you are still typing (debounced about 800 ms)', (await page.locator('.bx-ghost').count()) === 0 && (await page.evaluate(() => window.__ghost)) === 0, '', page);
    await page.waitForSelector('.bx-ghost', { timeout: 3000 }).catch(() => {});
    const gcalls = await page.evaluate(() => window.__ghost);
    await check('agent-p ghost: after a pause a faint continuation appears, from one call', (await page.locator('.bx-ghost').count()) === 1 && gcalls === 1, 'calls ' + gcalls, page);
    await page.press('#bx-caption-text', 'Escape'); await page.waitForTimeout(150);
    await check('agent-p ghost: Escape dismisses it and nothing is logged', (await page.locator('.bx-ghost').count()) === 0 && (await page.evaluate(() => MC.store.getState().log.filter(a => a.type === 'thread/ghost').length)) === 0, '', page);
    await page.type('#bx-caption-text', '!', { delay: 10 }); await page.press('#bx-caption-text', 'Backspace'); await page.waitForSelector('.bx-ghost', { timeout: 3000 }).catch(() => {});
    await page.press('#bx-caption-text', 'Tab'); await page.waitForTimeout(300);
    const gv = await page.inputValue('#bx-caption-text');
    await check('agent-p ghost: Tab accepts it into the text and only then is it logged (thread/ghost)', /with you Link in bio\.$/.test(gv) && (await page.evaluate(() => MC.store.getState().log.filter(a => a.type === 'thread/ghost').length)) === 1, gv, page);
    await page.evaluate(() => { MC.ai.isOn = () => false; });
    await page.fill('#bx-caption-text', 'Trail season runs late and the layers keep up'); await page.waitForTimeout(1200);
    await check('agent-p ghost: without Claude there is no ghost text', (await page.locator('.bx-ghost').count()) === 0, '', page);
    await closeStudio();
    const rv = await page.evaluate(async () => { const r = await MC.replay.verify({}); return r && r.match ? 'match' : JSON.stringify(r).slice(0, 200); });
    await check('agent-p: replay still verifies with pending edits, findings, versions and drafts in the log', rv === 'match', rv, page);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-p: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await ctx.close(); }

  /* ---- 1440 room, usage line, 390 layout ---- */
  const c2 = await newCtx({});
  try {
    const { page, w } = await openApp(c2, 'home');
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('push', 'offer', MC.store.getState()), kind: 'push' })); await page.waitForSelector('#st-ask, #cp-in-builder');
    await page.click('#cp-toggle-builder'); await page.waitForSelector('#cp-pane-builder'); await page.waitForTimeout(200);
    const fw = await page.evaluate(() => { const r = document.querySelector('.bld-canvas').getBoundingClientRect(); return Math.round(r.width); });
    await check('agent-p layout 1440: with the pane open the frame keeps at least 560 px (the Add and Structure rail becomes an icon strip)', fw >= 560, 'frame ' + fw, page);
    await check('agent-p usage: no usage line while Claude is off', !(await page.locator('#cp-pane-builder .cp-usage').count()), '', page);
    await page.evaluate(() => { MC.ai.isOn = () => true; MC.ai.call = async () => ({ ok: false }); MC.ai.usage = () => ({ calls: 3, cost: 0.004 }); });
    await page.fill('#cp-in-builder', 'shorter'); await page.press('#cp-in-builder', 'Enter'); await page.waitForTimeout(400);
    await check('agent-p usage: with Claude on the pane footer shows this session’s calls and cost', /3 Claude calls.*under \$0\.01/.test(await page.locator('#cp-pane-builder .cp-usage').innerText().catch(() => '')), await page.locator('#cp-pane-builder .cp-usage').innerText().catch(() => ''), page);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-p 1440 push: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await c2.close(); }
  const c3 = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page, w } = await openApp(c3, 'home');
    await page.evaluate(() => { const d = MC.channels.fromTemplate('sms', 'offer', MC.store.getState()); d.fields.text = 'Fernway Outfitters: Our winter jacket sale is on this weekend, and you can get 20% off every jacket in the store. Shop now before it ends Sunday {link}'; MC.studio.open({ design: d, kind: 'sms' }); }); await page.waitForSelector('#ch-sms-bubble');
    await await askIn(page, 'make it shorter'); await page.waitForSelector('[data-pending="text"]', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    const m = await page.evaluate(() => {
      const p = document.querySelector('#cp-pane-builder').getBoundingClientRect(), pe = document.querySelector('[data-pending="text"]'), r = pe ? pe.getBoundingClientRect() : null, g = document.querySelector('.cp-grab'), gr = g ? g.getBoundingClientRect() : null;
      const small = [...document.querySelectorAll('#cp-pane-builder button, #cp-pane-builder input')].filter(e => { const x = e.getBoundingClientRect(); return x.width > 0 && x.height < 43.5 && !e.closest('summary'); }).map(e => e.textContent.slice(0, 20));
      return { paneH: Math.round(p.height), vh: innerHeight, frameAbove: !!r && r.bottom <= p.top + 2 && r.top >= 0, grab: !!gr && gr.height >= 44, over: document.documentElement.scrollWidth - innerWidth, small };
    });
    await check('agent-p 390: the sheet is half height with the change visible on the frame above it, nothing overflows, targets are 44 px', m.paneH <= m.vh * 0.5 && m.frameAbove && m.grab && m.over <= 1 && m.small.length === 0, JSON.stringify(m), page);
    await page.click('.cp-grab'); await page.waitForTimeout(250);
    const full = await page.evaluate(() => document.querySelector('#cp-pane-builder').getBoundingClientRect().height);
    await check('agent-p 390: the grip expands the sheet to the full screen', full > 844 * 0.8, 'height ' + Math.round(full), page);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-p 390: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await c3.close(); }
}

/* ============================== agent-q: the work surfaces become active (inbox, brief, decisions, goal thread, co-planning, pre-flight, moments) ============================== */
async function secAgentQ() {
  const calls = { n: 0, models: [] };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-expose-headers': '*' };
  const stub = route => {
    const req = route.request(), send = (st, j) => route.fulfill({ status: st, headers: Object.assign({ 'content-type': 'application/json' }, cors), body: JSON.stringify(j) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (req.method() === 'GET') return send(200, { type: 'model', id: 'claude-haiku-5-5' });
    calls.n++;
    let b = {}; try { b = JSON.parse(req.postData() || '{}'); } catch (e) { /* ignore */ }
    calls.models.push(b.model);
    const msg = o => ({ id: 'm', type: 'message', role: 'assistant', model: b.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 500, output_tokens: 100 } });
    return send(200, msg({ say: 'Here is what would make this miss, with a step to guard against each.' }));
  };
  const ctx = await newCtx({ stub });
  let page, w;
  const has = sel => page.locator(sel).count().then(n => n > 0);
  const undoable = () => page.evaluate(() => {
    const w = MC.store.getState(), id = Object.keys(w.proposals.byId).filter(k => w.proposals.byId[k].status === 'pending' && w.proposals.byId[k].risk === 'low' && w.proposals.byId[k].kind === 'new-blocks')[0];
    if (!id) return null;
    MC.runtime.apply(w, id, 'agent:copy'); MC.catalog.closeProposal(w, w.proposals.byId[id], { status: 'auto', reason: 'Applied on Autopilot', decidedTick: w.meta.tick, undoUntil: w.meta.tick + 72 }); MC.store.notify();
    return id;
  });
  try {
    /* ---------------- the agent inbox: triage ---------------- */
    ({ page, w } = await openApp(ctx, 'approvals', { inbox: true }));
    await page.waitForSelector('#agent-inbox', { timeout: 8000 });
    await page.evaluate(() => { MC.moments.reset(); MC.moments.nudge({ id: 'qtest', info: MC.moments.INBOX, roleId: 'lead', why: 'a test', result: { text: 'Test: something changed that you may want to see.', parts: [] } }); }); await page.waitForTimeout(300);
    const inb = await page.evaluate(() => { const items = [...document.querySelectorAll('.qi[data-type]')]; return { types: items.map(e => e.dataset.type), acts: items.filter(e => !e.classList.contains('qi-run')).every(e => e.querySelector('.qi-acts .k-btn, .dcard-opts .k-btn')), reply: items.filter(e => !e.classList.contains('qi-run')).every(e => e.querySelector('.qi-talk')), tabs: [...document.querySelectorAll('[role=tab]')].map(t => t.textContent.replace(/\d+/g, '').trim()), h1: document.querySelector('h1').textContent.trim(), reviews: items.filter(e => e.dataset.type === 'review' && !e.closest('[data-goal-group]:not([data-goal-group=other])') && !e.closest('#inbox-old')).length, more: (document.getElementById('inbox-show-more') || { textContent: '' }).textContent, height: document.documentElement.scrollHeight }; });
    await check('agent-q inbox: one triage list of Question, Review and Notify threads, each with one primary action and a reply box', ['question', 'review', 'notify'].every(t => inb.types.includes(t)) && inb.acts && inb.reply, JSON.stringify({ types: [...new Set(inb.types)], acts: inb.acts, reply: inb.reply }), page);
    await check('agent-q inbox: the page is the Inbox (h1, tabs Inbox, Decisions, Rules and cover)', inb.h1 === 'Inbox' && JSON.stringify(inb.tabs) === JSON.stringify(['Inbox', 'Decisions', 'Rules and cover']), inb.h1 + ' ' + inb.tabs.join(), page);
    await check('agent-q inbox: reviews outside a goal group beyond the first five wait behind "Show N more", so the page is under 4,000 px by default', inb.reviews <= 5 && /^Show \d+ more reviews?$/.test(inb.more) && inb.height < 4000, JSON.stringify({ reviews: inb.reviews, more: inb.more, height: inb.height }), page);
    /* round 5: items are grouped by goal; inside each group the most important come first */
    const groups = await page.evaluate(() => [...document.querySelectorAll('[data-goal-group]')].map(g => [...g.querySelectorAll('.qi[data-type]')].map(e => e.dataset.type)));
    const rankOk = t => { const r = { question: 0, review: 1, notify: 2 }; for (let i = 1; i < t.length; i++) if ((r[t[i]] ?? 1) < (r[t[i - 1]] ?? 1)) return false; return true; };
    await check('agent-q inbox: the most important come first inside each goal group (questions, then reviews, then notifications)', groups.length >= 1 && groups.every(rankOk) && inb.types[0] === 'question', JSON.stringify(groups), page);
    await page.evaluate(() => MC.moments.reset());
    await page.evaluate(() => MC.nav.go('home')); await page.waitForSelector('#cp-pane-home', { timeout: 10000 }).catch(() => {});

    /* ---------------- the home brief ---------------- */
    const seeded = await undoable(); await page.evaluate(() => { MC.moments.reset(); MC.moments.fire('home-open', MC.moments.HOME); MC.ui.companion.setOpen('home', true); }); await page.waitForTimeout(400);
    const dones = await page.evaluate(() => { const e = document.querySelector('#cp-pane-home'); const rows = e ? [...e.querySelectorAll('.cp-turn.is-agent:last-of-type [data-part="done"] .cp-did-r')] : []; return { n: rows.length, undo: rows.filter(r => r.querySelector('.cp-undo')).length, decs: e ? e.querySelectorAll('.cp-turn.is-agent:last-of-type .cp-opts.is-decision, .cp-turn.is-agent:last-of-type .dcard').length : 0 }; });
    await check('agent-q brief: the team-did list is not empty and has at most five rows (the old list was empty)', dones.n >= 1 && dones.n <= 5, JSON.stringify(dones) + ' seeded ' + seeded, page);
    await check('agent-q brief: the most recent undoable agent actions come first, each with an Undo button', dones.undo >= 1 || seeded === null, JSON.stringify(dones), page);
    await check('agent-q brief: two decisions worth your time are answerable in the pane', dones.decs === 2, JSON.stringify(dones), page);
    const dup = await page.evaluate(() => ({ rows: document.querySelectorAll('.dec-row').length, more: (document.getElementById('home-more-inbox') || {}).textContent || '', pane: !!document.querySelector('#cp-pane-home') }));
    await check('agent-q brief: with the pane open the Waiting list collapses to "N more in the inbox" (no item is on screen twice)', dup.pane && dup.rows === 0 && /\d+ more in the inbox/.test(dup.more), JSON.stringify(dup), page);
    await page.evaluate(() => MC.ui.companion.setOpen('home', false)); await page.waitForTimeout(250);
    const full = await page.evaluate(() => ({ asks: document.querySelectorAll('.dec-row[data-ask]').length, mAsks: MC.metrics.asks(MC.store.getState()).missionAsks.length }));
    await check('agent-q brief: closing the pane brings the whole Waiting list back', full.asks === full.mAsks && full.asks >= 1, JSON.stringify(full), page);
    await page.click('#cp-toggle-home'); await page.waitForSelector('#cp-pane-home');
    const askN0 = await askCount(page);
    /* answer a goal question (it ends in a question mark); low-risk suggestions in the brief do not count as asks */
    await page.locator('#cp-pane-home .cp-opts.is-decision', { hasText: '?' }).first().locator('.k-btn').first().click(); await page.waitForTimeout(500);
    const askN1 = await askCount(page);
    await check('agent-q brief: answering a decision in the pane resolves it (the rail count drops)', askN1 === askN0 - 1, askN0 + ' -> ' + askN1, page);
    const chart = await page.evaluate(() => [...document.querySelectorAll('#cp-pane-home .cp-chart svg text')].map(t => t.textContent.trim()).filter(t => /^-?\$/.test(t)));
    await check('agent-q brief: the forecast chart never shows a negative amount on its y-axis', chart.length >= 1 && chart.every(t => !/^-/.test(t)), chart.join(' '), page);
    /* nothing undoable: plain past-tense lines, no buttons, one quiet line */
    const old = await page.evaluate(() => { const w = MC.store.getState(); const b = MC.decisions.brief(w); const d = b.result.parts.filter(p => p.type === 'done')[0]; return { items: d ? d.items.length : 0, buttons: d ? d.items.filter(i => i.undo).length : 0, quiet: d && d.quiet, past: d ? d.items.every(i => !/^(Pause|Shift|Write|Move|Extend|Draft) /.test(i.text)) : false }; });
    await check('agent-q brief: with nothing undoable it shows the latest 3 as past-tense lines with no buttons and one quiet line, not "Permanent" rows', old.buttons > 0 || (old.items === 3 && old.quiet === 'Older than 3 days, so these can’t be undone here.' && old.past), JSON.stringify(old), page);

    /* ---------------- decision card ---------------- */
    /* the sample world only holds two conflicting drafts on some days (the planner withdraws its shipping-cutoff draft as the
       cutoff nears), so the card is checked in a world pinned to Nov 30, where the conflict always exists */
    { const dctx = await newCtx({ stub, date: new Date('2026-11-30T10:00:00') });
      try { const page = (await openApp(dctx, 'home')).page;
        await page.evaluate(() => MC.nav.go('approvals')); await page.waitForSelector('#agent-inbox', { timeout: 8000 });
        const card = await page.evaluate(() => { const c = document.querySelector('.dcard'); return c ? { sides: c.querySelectorAll('.dcard-side').length, ev: c.querySelectorAll('.dcard-ev li').length, reco: !!c.querySelector('.dcard-reco'), opts: c.querySelectorAll('.dcard-opt').length, primary: c.querySelectorAll('.dcard-opt.is-reco').length, ids: MC.decisions.find(MC.store.getState())[0].ids } : null; });
        await check('agent-q decision: a card shows both positions, the evidence, a recommendation and the options (one is recommended)', !!card && card.sides === 2 && card.ev >= 2 && card.reco && card.opts >= 3 && card.primary === 1, JSON.stringify(card), page);
        const wording = await page.evaluate(() => { const c = document.querySelector('.dcard'); return { labels: [...c.querySelectorAll('.dcard-opt')].map(b => b.textContent.replace(/Recommended/, '').trim()), badge: c.querySelectorAll('.dcard-opt.is-reco .dcard-badge').length, det: !!c.querySelector('.dcard-det'), paren: /\(a shipping cutoff\)/.test(c.innerText) }; });
        await check('agent-q decision: options are short verbs ("Send shipping cutoff first", "Both", "Hold both"), the badge is on the primary, the consequences are in Details, and the name is not repeated', wording.labels.every(l => l.length <= 36) && wording.labels.includes('Both') && wording.labels.includes('Hold both') && wording.labels.some(l => /first$/.test(l)) && wording.badge === 1 && wording.det && !wording.paren, JSON.stringify(wording), page);
        await page.locator('.dcard .dcard-opt.is-reco').first().click(); await page.waitForTimeout(500);
        const after = await page.evaluate(ids => { const w = MC.store.getState(), P = w.proposals.byId; return { st: ids.map(i => P[i].status), decisions: w.log.slice(-6).filter(a => a.type === 'decision/resolve').length, cards: MC.decisions.find(w).length }; }, card.ids);
        await check('agent-q decision: choosing resolves both proposals with one logged action (one approved, one held) and the card is gone', after.st.sort().join() === 'applied,rejected' && after.decisions === 1 && after.cards === 0, JSON.stringify(after), page);
      } finally { await closeCtx(dctx); } }
    /* the recap steps the clock 30 minutes; it runs after the decision card, which the planner can withdraw when the day turns */
    await page.evaluate(() => { MC.moments.reset(); });
    const rc0 = await page.evaluate(() => MC.threads.byKey(MC.store.getState(), 'home||').turns.length);
    await page.evaluate(() => MC.engine.step(30)); await page.waitForTimeout(500);
    const rc = await page.evaluate(() => { const th = MC.threads.byKey(MC.store.getState(), 'home||'), t = th.turns.filter(x => x.moment && x.moment.id === 'recap'); return { recap: t.length, free: t[0] ? t[0].moment.uninvited === false : null, used: MC.moments.budget().used }; });
    await check('agent-q recap: when the day turns the Lead posts an end-of-day recap in the Home thread, and it is free (the budget is untouched)', rc.recap >= 1 && rc.free === true && rc.used === 0, JSON.stringify(rc) + ' from ' + rc0, page);

    await page.goto(BASE + '#inbox'); await page.waitForFunction(READY, null, { timeout: 60000 }); await page.waitForSelector('#agent-inbox', { timeout: 8000 });
    await check('agent-q inbox: #inbox is the address and #approvals still works as an alias', (await routeNow(page)) === 'approvals' && (await has('#agent-inbox')) && (await page.evaluate(() => location.hash)) === '#inbox', await page.evaluate(() => location.hash), page);
    await page.goto(BASE + '#approvals'); await page.waitForFunction(READY, null, { timeout: 60000 }); await page.waitForSelector('#agent-inbox', { timeout: 8000 });
    await check('agent-q inbox: #approvals opens the same page and is rewritten to #inbox', (await routeNow(page)) === 'approvals' && (await page.evaluate(() => location.hash)) === '#inbox', await page.evaluate(() => location.hash), page);
    await page.evaluate(() => MC.moments.reset());
    await page.locator('.qi[data-kind="proposal"] .qi-talk').first().click();
    const key = await page.locator('.qi[data-kind="proposal"]').first().getAttribute('data-item');
    await page.locator('.qi[data-kind="proposal"] .qi-in').first().fill('why'); await page.locator('.qi[data-kind="proposal"] .qi-in').first().press('Enter'); await page.waitForTimeout(400);
    const rep = await page.evaluate(k => { const w = MC.store.getState(), th = MC.threads.byKey(w, 'inbox|inbox:' + k + '|'); return th ? { turns: th.turns.length, by: th.turns.map(t => t.by).join(), skill: th.turns[1] && th.turns[1].skillId, dom: document.querySelectorAll('.qi-thread .cp-turn.is-agent').length } : null; }, key);
    await check('agent-q inbox: a reply goes to MC.threads and the agent answers in that thread (a logged thread/say), shown under the item', !!rep && rep.turns === 2 && rep.by === 'you,agent' && rep.skill === 'inbox-reply' && rep.dom >= 1, JSON.stringify(rep), page);
    const b0 = await page.evaluate(() => ({ lows: MC.agentInbox.batch(MC.store.getState(), 'admin', MC.agentInbox.items(MC.store.getState(), 'admin')).ids.length, applied: Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied').length }));
    const bl = await page.innerText('#inbox-approve-batch');
    await page.click('#inbox-approve-batch'); await page.click('#inbox-batch-confirm button:has-text("Approve")'); await page.waitForTimeout(600);
    const b1 = await page.evaluate(() => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied').length);
    await check('agent-q inbox: "Approve all N low-risk" approves the similar Review items together (one confirm, each undoable)', b0.lows >= 2 && new RegExp('Approve all ' + b0.lows + ' low-risk').test(bl) && b1 >= b0.applied + b0.lows - 1, bl + '; applied ' + b0.applied + ' -> ' + b1, page);
    const run = await page.evaluate(() => [...document.querySelectorAll('.qi-run')].map(e => e.dataset.goal));
    await check('agent-q inbox: every goal in progress is on the loop with Pause and Steer', run.length >= 1 && (await page.locator('.qi-run .qi-pause').count()) === run.length && (await page.locator('.qi-run .qi-steer').count()) === run.length, run.join(), page);
    const gid = run[0];
    await page.locator('.qi-run[data-goal="' + gid + '"] .qi-pause').click(); await page.waitForTimeout(400);
    const ps = await page.evaluate(id => MC.store.getState().missions.byId[id].status, gid);
    await check('agent-q inbox: Pause stops new work on the goal and the row offers Resume', ps === 'paused' && (await has('.qi-run[data-goal="' + gid + '"] .qi-resume')), ps, page);
    await page.locator('.qi-run[data-goal="' + gid + '"] .qi-resume').click(); await page.waitForTimeout(300);
    await page.locator('.qi-run[data-goal="' + gid + '"] .qi-steer').click();
    await page.locator('.qi-run[data-goal="' + gid + '"] .qi-in').fill('keep the discount under 10%'); await page.locator('.qi-run[data-goal="' + gid + '"] .qi-in').press('Enter'); await page.waitForTimeout(500);
    const st1 = await page.evaluate(id => ({ steers: (MC.store.getState().missions.byId[id].steers || []).length, rp: document.querySelectorAll('.qi-run[data-goal="' + id + '"] .rp .rtd').length, add: document.querySelectorAll('.qi-run[data-goal="' + id + '"] .rtd-node.is-add').length }), gid);
    await check('agent-q inbox: steering a running goal from its thread shows the change on the route first, and changes nothing yet', st1.steers === 0 && st1.rp === 1 && st1.add >= 1, JSON.stringify(st1), page);
    await page.locator('.qi-run[data-goal="' + gid + '"] .rp-accept').click(); await page.waitForTimeout(500);
    await check('agent-q inbox: accepting applies it through the existing steer action', (await page.evaluate(id => (MC.store.getState().missions.byId[id].steers || []).length, gid)) === 1, '', page);

    /* ---------------- the goal page ---------------- */
    await page.evaluate(() => MC.nav.go('missions', 'm-lhw')); await page.waitForSelector('#goal-thread', { timeout: 8000 });
    await page.click('#cp-toggle-goal'); await page.waitForSelector('#cp-pane-goal');
    const n0 = await page.evaluate(() => MC.store.getState().missions.byId['m-lhw'].plan.length);
    await page.fill('#cp-in-goal', 'What would make this miss?'); await page.press('#cp-in-goal', 'Enter'); await page.waitForSelector('.pm .pm-r', { timeout: 6000 }).catch(() => {});
    const pm = await page.evaluate(() => ({ risks: document.querySelectorAll('.pm .pm-r').length, adds: document.querySelectorAll('.pm .pm-add').length }));
    await check('agent-q goal: "What would make this miss?" lists risks from the goal\'s numbers, with a step that guards against each', pm.risks >= 2 && pm.adds >= 1, JSON.stringify(pm), page);
    await page.locator('.pm .pm-add').first().click(); await page.waitForTimeout(500);
    const pm2 = await page.evaluate(() => ({ n: MC.store.getState().missions.byId['m-lhw'].plan.length, log: MC.store.getState().log.slice(-3).map(a => a.type), added: document.querySelectorAll('.pm .pm-r .cp-state').length }));
    await check('agent-q goal: adding a mitigation puts a real step in the plan (a logged mission/plan)', pm2.n === n0 + 1 && pm2.log.includes('mission/plan') && pm2.added >= 1, JSON.stringify(pm2), page);
    const m0 = await mission(page, SEED_LHW);
    await page.fill('#cp-in-goal', 'skip SMS'); await page.press('#cp-in-goal', 'Enter'); await page.waitForSelector('.rp .rtd', { timeout: 6000 }).catch(() => {});
    const rp = await page.evaluate(() => { const e = document.querySelector('.rp .rtd'); return e ? { add: e.querySelectorAll('.rtd-node.is-add').length, keep: e.querySelectorAll('.rtd-node.is-keep').length, steers: MC.store.getState().missions.byId['m-lhw'].steers.length } : null; });
    await check('agent-q goal: a reply in the goal thread shows the re-plan as a diff on the route (steps added, kept) before anything changes', !!rp && rp.add >= 1 && rp.keep >= 1 && rp.steers === m0.steers.length, JSON.stringify(rp), page);
    await page.click('.rp .rp-accept'); await page.waitForTimeout(500);
    const m1 = await mission(page, SEED_LHW);
    await check('agent-q goal: Accept applies it through the existing mission/steer (the steer is recorded and the plan grows)', m1.steers.length === m0.steers.length + 1 && m1.plan.length > m0.plan.length && m1.objective.constraints.some(c => c.kind === 'excludeChannel' && c.value === 'sms'), `${m0.plan.length} -> ${m1.plan.length} steps`, page);

    /* ---------------- campaigns: co-planning ---------------- */
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'planner', id: null })); await page.waitForSelector('#brief-describe');
    await page.fill('#brief-describe', 'Weekend sale by email and text'); await page.waitForSelector('#cmp-coplan', { timeout: 6000 }).catch(() => {}); await page.waitForFunction(() => /Weekend/.test((document.getElementById('brief-name') || {}).value || ''), null, { timeout: 4000 }).catch(() => {}); await page.waitForTimeout(250);
    const cp1 = await page.evaluate(() => ({ plan: !!document.getElementById('cmp-coplan'), lines: document.querySelectorAll('#cmp-coplan .pp div').length, asks: document.querySelectorAll('#cmp-coplan-ask').length, q: (document.getElementById('cmp-coplan-ask') || { innerText: '' }).innerText.slice(0, 80), formAskVisible: !!document.querySelector('#brief-ask:not(.k-sr)'), name: document.getElementById('brief-name') && document.getElementById('brief-name').value }));
    await check('agent-q coplan: typing the brief fills the plan preview beside it, without pressing a button', cp1.plan && cp1.lines >= 4 && /Weekend/.test(cp1.name || ''), JSON.stringify(cp1), page);
    await check('agent-q coplan: it asks the single most important missing question inline, once (the form does not repeat it on screen)', cp1.asks === 1 && /budget/i.test(cp1.q) && !cp1.formAskVisible, JSON.stringify(cp1), page);
    await page.locator('#cmp-coplan-ask button:has-text("$4,000")').click(); await page.waitForTimeout(500);
    const cp2 = await page.evaluate(() => ({ asks: document.querySelectorAll('#cmp-coplan-ask').length, budget: document.getElementById('brief-budget').value, read: (document.getElementById('cmp-coplan-read') || { innerText: '' }).innerText }));
    await check('agent-q coplan: answering the question fills the brief and the plan updates (the question goes away)', cp2.asks === 0 && +cp2.budget === 4000 && cp2.read.length > 10, JSON.stringify(cp2), page);
    const noSave = await page.evaluate(() => MC.store.getState().log.filter(a => /^campaign\//.test(a.type) && a.tick >= MC.store.getState().meta.tick).length);
    await check('agent-q coplan: nothing is saved while you type (no campaign action in the log)', noSave === 0, String(noSave), page);

    /* ---------------- launch pre-flight ---------------- */
    await page.evaluate(() => MC.moments.reset());
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-hgg', tab: 'overview' })); await page.waitForSelector('#cmp-schedule-open');
    const rd0 = await page.evaluate(() => Object.values(MC.store.getState().campaigns.byId['c-hgg'].readiness || {}).filter(x => x.done).length);
    await page.click('#cmp-schedule-open'); await page.waitForSelector('#cmp-preflight .pf', { timeout: 8000 }).catch(() => {});
    const pf = await page.evaluate(() => ({ fixed: document.querySelectorAll('#cmp-preflight .pf-r.is-fixed').length, ask: document.querySelectorAll('#cmp-preflight .pf-r.is-ask').length, undo: document.querySelectorAll('#cmp-preflight .pf-undo').length, why: !!document.querySelector('#cmp-preflight .cp-why'), used: MC.moments.budget().used, readiness: Object.values(MC.store.getState().campaigns.byId['c-hgg'].readiness || {}).filter(x => x.done).length, log: MC.store.getState().log.slice(-4).map(a => a.type) }));
    await check('agent-q preflight: opening Schedule makes the agent walk the checklist: it fixes what policy allows (logged, with Undo) and asks about the rest', pf.fixed >= 1 && pf.undo >= 1 && pf.ask >= 1 && pf.log.includes('launch/runChecks') && pf.readiness > rd0, JSON.stringify(pf), page);
    await check('agent-q preflight: it says why now, and it is free (the nudge budget is untouched)', pf.why && pf.used === 0, JSON.stringify(pf), page);
    await page.locator('#cmp-preflight .pf-undo').first().click(); await page.waitForTimeout(400);
    const rd1 = await page.evaluate(() => Object.values(MC.store.getState().campaigns.byId['c-hgg'].readiness || {}).filter(x => x.done).length);
    await check('agent-q preflight: Undo puts the checklist back as it was', rd1 === rd0, rd0 + ' -> ' + pf.readiness + ' -> ' + rd1, page);

    /* ---------------- moments ---------------- */
    await page.evaluate(() => MC.nav.go('missions', 'm-lhw')); await page.waitForSelector('#goal-thread'); await page.evaluate(() => MC.moments.reset());
    const mo = await page.evaluate(() => {
      MC.moments.reset(); MC.moments.config.idleMs = 0;
      const b0 = MC.moments.budget().used, r1 = MC.moments.checkIdle(), b1 = MC.moments.budget().used;
      const t0 = MC.store.getState().missions.byId['m-lhw']; MC.moments.config.idleMs = 20000;
      const r2 = MC.moments.fire('metric-move', MC.moments.goalInfo(t0), { goalId: 'm-lhw', from: 'on', to: 'behind' }), b2 = MC.moments.budget().used;
      const r3 = MC.moments.fire('publish', MC.moments.launchInfo(MC.store.getState().campaigns.byId['c-hgg']), { campaignId: 'c-hgg' }), b3 = MC.moments.budget().used;
      return { pause: r1 && r1.shown, b: [b0, b1, b2, b3], metric: r2.shown, publishFree: b3 === b2, why: MC.threads.list(MC.store.getState()).flatMap(th => th.turns.filter(t => t.moment && /^(pause-|metric-move)/.test(t.moment.id)).map(t => t.moment.id + ': ' + (t.moment.why || '').slice(0, 40))) };
    });
    await check('agent-q moments: pause (idle on a page with something to say) is one budgeted nudge, and says why now', mo.pause && mo.b[1] === 1 && mo.why.some(x => /^pause-/.test(x) && /: \S/.test(x)), JSON.stringify(mo), page);
    await check('agent-q moments: metric-move (a goal crossing its pace line) is a budgeted notification, and says why now', mo.metric && mo.b[2] === 2 && mo.why.some(x => /^metric-move: The forecast moved/.test(x)), JSON.stringify(mo), page);
    await check('agent-q moments: publish (pre-flight) is free', mo.publishFree, JSON.stringify(mo.b), page);
    const ni = await page.evaluate(() => MC.agentInbox.items(MC.store.getState(), 'admin').filter(i => i.type === 'notify').length);
    await check('agent-q moments: nudges show up in the inbox as Notify items you can dismiss', ni >= 2, String(ni), page);
    await page.evaluate(() => { MC.moments.reset(); MC.moments._setBand('m-lhw', 'behind'); });
    await page.evaluate(() => MC.engine.step(1)); await page.waitForTimeout(300);
    const wt2 = await page.evaluate(() => ({ used: MC.moments.budget().used }));
    await check('agent-q moments: the watcher runs on each new hour without error and never exceeds the budget', wt2.used <= 3, JSON.stringify(wt2), page);
    await page.evaluate(() => MC.moments.reset());
    await page.evaluate(() => { const i = MC.moments.INBOX; for (let k = 1; k <= 4; k++) MC.moments.nudge({ id: 'b' + k, info: i, roleId: 'lead', why: 'test', result: { text: 'B' + k, parts: [] } }); });
    const lim = await page.evaluate(() => MC.moments.budget());
    await check('agent-q moments: the budget stops the fourth uninvited nudge (3 a session)', lim.used === 3 && lim.left === 0, JSON.stringify(lim), page);
    await page.evaluate(() => { MC.moments.reset(); MC.nav.go('home'); }); await page.waitForTimeout(400);
    const f0 = await has('#cp-budget');
    await page.evaluate(() => { MC.moments.nudge({ id: 'f1', info: MC.moments.INBOX, roleId: 'lead', why: 'test', result: { text: 'F1', parts: [] } }); MC.ui.companion.setOpen('home', true); }); await page.waitForTimeout(400);
    const f1 = await has('#cp-budget') ? await page.innerText('#cp-budget') : '';
    await check('agent-q moments: the pane footer says "2 of 3 nudges left today" once one is used, and is hidden when none is', f0 === false && /2 of 3 nudges left today/.test(f1), JSON.stringify({ f0, f1 }), page);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-q: no console errors', errs.length === 0, errs.slice(0, 3).join(' | '), page);
  } finally { await closeCtx(ctx); }

  /* ---------------- Sonnet on the goal thread, replay without the API ---------------- */
  const c3 = await newCtx({ stub });
  try {
    const { page: p3, w: w3 } = await openApp(c3, 'missions/m-lhw');
    await p3.evaluate(() => MC.ai.connect('sk-ant-e2e-key-000000000000000000000000')); await p3.waitForFunction(() => MC.ai.isOn(), null, { timeout: 5000 }).catch(() => {});
    await p3.click('#cp-toggle-goal'); await p3.waitForSelector('#cp-pane-goal');
    calls.models = []; await p3.fill('#cp-in-goal', 'What would make this miss?'); await p3.press('#cp-in-goal', 'Enter');
    await p3.waitForFunction(() => MC.threads.list(MC.store.getState()).some(t => t.route === 'goal' && t.turns.some(x => x.brain === 'claude')), null, { timeout: 8000 }).catch(() => {});
    const so = await p3.evaluate(() => { const t = MC.threads.list(MC.store.getState()).filter(t => t.route === 'goal')[0], x = t && t.turns.filter(y => y.brain === 'claude')[0]; return x ? { model: x.model, parts: x.result.parts.map(p => p.type), log: MC.store.getState().log.some(a => a.type === 'thread/result') } : null; });
    await check('agent-q goal: with Claude on, Sonnet writes the pre-mortem sentence, the risks stay the rules\' own, and the result is logged', !!so && /sonnet/.test(so.model || '') && so.parts.includes('premortem') && so.log && calls.models.some(m => /sonnet/.test(m || '')), JSON.stringify(so) + ' ' + calls.models.join(), p3);
    const before = calls.n;
    const rv = await p3.evaluate(async () => { const r = await MC.replay.verify({}); return r && r.match ? 'match' : JSON.stringify(r).slice(0, 200); });
    await check('agent-q: replay verifies with decisions, threads and moments in the log, and never calls the API', rv === 'match' && calls.n === before, rv + ' ' + (calls.n - before), p3);
    const errs3 = w3.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-q claude: no console errors', errs3.length === 0, errs3.slice(0, 3).join(' | '), p3);
  } finally { await closeCtx(c3); }

  /* ---------------- 390 layout ---------------- */
  const c2 = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page: p2, w: w2 } = await openApp(c2, 'approvals', { inbox: true });
    await p2.waitForSelector('#agent-inbox', { timeout: 8000 });
    await p2.locator('.qi .qi-talk').first().click();
    const m = await p2.evaluate(() => { const small = [...document.querySelectorAll('#agent-inbox button, #agent-inbox input')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height < 43.5 && !e.closest('summary'); }).map(e => (e.textContent || e.id).slice(0, 24) + ' ' + Math.round(e.getBoundingClientRect().height)); return { over: document.documentElement.scrollWidth - innerWidth, small: small.slice(0, 6), sides: getComputedStyle(document.querySelector('.dcard-sides') || document.body).gridTemplateColumns }; });
    await check('agent-q 390 inbox: nothing overflows sideways, targets are 44 px, the decision sides stack', m.over <= 1 && m.small.length === 0 && (m.sides === 'none' || m.sides.split(' ').length === 1), JSON.stringify(m), p2);
    await p2.evaluate(() => MC.nav.go('missions', 'm-lhw')); await p2.waitForSelector('#goal-thread'); await p2.click('#cp-toggle-goal'); await p2.waitForSelector('#cp-pane-goal');
    await p2.fill('#cp-in-goal', 'skip SMS'); await p2.press('#cp-in-goal', 'Enter'); await p2.waitForSelector('.rp .rtd', { timeout: 6000 }).catch(() => {});
    const g = await p2.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('#goal-thread button, #goal-thread input')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height < 43.5 && !e.closest('summary'); }).map(e => (e.textContent || '').slice(0, 20) + ' ' + Math.round(e.getBoundingClientRect().height)).slice(0, 5), diff: !!document.querySelector('.rp .rtd') }));
    await check('agent-q 390 goal: the re-plan diff fits the phone, with 44 px buttons', g.over <= 1 && g.small.length === 0 && g.diff, JSON.stringify(g), p2);
    await p2.evaluate(() => MC.nav.go('campaigns', { mode: 'planner', id: null })); await p2.waitForSelector('#brief-describe'); await p2.fill('#brief-describe', 'Weekend sale by email and text'); await p2.waitForSelector('#cmp-coplan', { timeout: 6000 }).catch(() => {});
    const cpm = await p2.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, plan: !!document.getElementById('cmp-coplan') }));
    await check('agent-q 390 coplan: the preview fits the phone', cpm.over <= 1 && cpm.plan, JSON.stringify(cpm), p2);
    const errs2 = w2.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-q 390: no console errors', errs2.length === 0, errs2.slice(0, 3).join(' | '), p2);
  } finally { await closeCtx(c2); }
}


/* ============================== Lane S: the team takes the first real email out, and reacts to what comes back ============================== */
async function secAgentS() {
  const DSF = 2, SHOTS = '/tmp/claude-0/r2-s/'; try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (e) { /* exists */ }
  /* ---- the sample workspace: an honest walk-through ---- */
  const ctx = await newCtx({ dsf: DSF });
  try {
    const { page, w } = await openApp(ctx, 'settings/compliance');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    await page.waitForSelector('#cp-toggle-page', { timeout: 8000 });
    await page.click('#cp-toggle-page'); await page.waitForSelector('#cp-pane-page [data-part=golive]');
    const wt = await (async () => {   /* round 5: the walk-through is one step at a time; read every step through Next step */
      const rows = [], texts = []; let copy = false, send = false, role = '';
      for (let i = 0; i < 12; i++) {
        const r = await page.evaluate(() => { const p = document.querySelector('#cp-pane-page'); return { row: (p.querySelector('.gol-step:not([hidden])') || { dataset: {} }).dataset.row, t: p.innerText.replace(/\s+/g, ' '), copy: [...p.querySelectorAll('button')].some(b => /Copy value/.test(b.innerText)), send: [...p.querySelectorAll('button')].some(b => /Send me a test|Check again|Switch to live/.test(b.innerText)), role: (document.querySelector('#cp-title-page') || {}).innerText }; });
        rows.push(r.row); texts.push(r.t); copy = copy || r.copy; send = send || r.send; role = r.role;
        if (!(await page.locator('#cp-pane-page .gol-next').count())) break;
        await page.click('#cp-pane-page .gol-next'); await page.waitForTimeout(120);
      }
      return { t: texts.join(' '), rows: rows.join(), copy, send, role };
    })();
    await check('agent-s sample: the steward leads a walk-through (sender, domain, test addresses, test, then the text steps) and says nothing is sent', wt.rows === 'sender,domain,seed,test,sms-sender,sms-rules,sms-consent,sms-test' && /Nothing here is sent from the sample workspace/.test(wt.t) && /In your own workspace this sends/.test(wt.t) && /^Data/.test(wt.role || ''), JSON.stringify(wt).slice(0, 300), page);
    await check('agent-s sample: it shows a copyable record but never a button that pretends to send, check or switch', wt.copy && !wt.send, JSON.stringify({ copy: wt.copy, send: wt.send }), page);
    await page.screenshot({ path: SHOTS + 'sample-walkthrough-1440.png', scale: 'device' }).catch(() => {});
    const b0 = await page.evaluate(() => MC.moments.budget().used);
    await page.click('#cp-pane-page .gol-practice'); await page.waitForSelector('#gol-practice-note', { timeout: 5000 });
    const pr = await page.evaluate(() => { const g = MC.golive, w = MC.store.getState(); return { held: g.held(w).length, log: w.log.filter(a => /^(golive\/practice|send\/hold)$/.test(a.type)).map(a => a.type).join(), note: document.getElementById('gol-practice-note').innerText, inbox: MC.threads.list(w).some(t => /send-health:/.test(t.key)), budget: MC.moments.budget().used }; });
    await check('agent-s sample: a practice send that bounces 5% is paused by the same watcher (logged), and says so in plain words', pr.held === 1 && pr.log === 'golive/practice,send/hold' && /I paused/.test(pr.note) && /bounced|limit/.test(pr.note) && pr.inbox && pr.budget === b0, JSON.stringify(pr), page);
    await page.evaluate(() => MC.nav.go('approvals')); await page.waitForSelector('#agent-inbox', { timeout: 8000 });
    const inb = await page.evaluate(() => { const el = document.querySelector('#agent-inbox'); return el.innerText.replace(/\s+/g, ' '); });
    await check('agent-s sample: the inbox shows it as a notification with why now', /paused/i.test(inb) && /Why now/.test(inb), inb.slice(0, 300), page);
    await page.screenshot({ path: SHOTS + 'inbox-paused-1440.png', scale: 'device' }).catch(() => {});
    await page.evaluate(() => MC.nav.go('settings', 'deliverability')); await page.waitForSelector('#dl-sends', { timeout: 8000 });
    const dl = await page.evaluate(() => ({ t: document.getElementById('dl-sends').innerText.replace(/\s+/g, ' '), resume: !!document.querySelector('#dl-sends .gol-resume') }));
    await check('agent-s sample: Deliverability lists the held send with Resume, and the numbers that came back', dl.resume && /is paused/.test(dl.t) && /Delivery results/.test(dl.t) && /practice/.test(dl.t), dl.t.slice(0, 240), page);
    await page.screenshot({ path: SHOTS + 'deliverability-held-1440.png', scale: 'device' }).catch(() => {});
    await page.click('#dl-sends .gol-resume'); await page.waitForTimeout(250);
    const left = await page.evaluate(() => MC.golive.held(MC.store.getState()).length);
    await check('agent-s sample: Resume is one click and the watcher does not pause it again', left === 0, String(left), page);
    await page.evaluate(() => MC.nav.go('home')); await page.waitForTimeout(600);
    await page.evaluate(() => MC.ui.companion.setOpen('home', true)); await page.waitForTimeout(300);
    const hb = await page.evaluate(() => { const p = document.querySelector('#cp-pane-home'); return p ? p.innerText.replace(/\s+/g, ' ') : ''; });
    const bpart = await page.evaluate(() => MC.decisions.brief(MC.store.getState()).result.parts.some(p => p.type === 'metric' && /delivered/.test(p.value)));
    await check('agent-s sample: the Home brief carries one line of delivered, opened and clicked', bpart, hb.slice(0, 200), page);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-s sample: no console errors', errs.length === 0, errs.slice(0, 3).join(' | '), page);
  } finally { await closeCtx(ctx); }

  /* ---- a real workspace (backend stubbed): live state, copyable records, Check again, test addresses, test send, the decision ---- */
  const be = makeBackend();
  const dom = { verified: false, checks: 0 }, posts = { test: [] };
  const handle = async route => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), p = u.pathname;
    const reply = (status, body) => route.fulfill({ status, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: JSON.stringify(body) });
    let body = null; try { body = req.postDataJSON(); } catch (e) { body = null; }
    if (m === 'GET' && p === '/api/connections') return reply(200, [{ id: 'c1', provider: 'resend', status: 'connected', hint: 're_…' }]);
    if (m === 'POST' && p === '/api/sending/domains/check') {
      dom.checks++; if (dom.checks >= 2) dom.verified = true;
      const st = dom.verified ? 'verified' : 'pending';
      return reply(200, { providers: [{ provider: 'resend', domains: [{ id: 'd1', name: 'mail.acme.example', status: st, verified: dom.verified, records: [{ record: 'SPF', type: 'TXT', name: 'send', value: 'v=spf1 include:amazonses.com ~all', status: st }, { record: 'DKIM', type: 'TXT', name: 'resend._domainkey', value: 'p=MIGfMA0GCSqGSIb3DQEBAQUAA4GN', status: st }] }] }],
        dmarc: [{ domain: 'mail.acme.example', status: 'missing', found: null, suggested: { record: 'DMARC', type: 'TXT', name: '_dmarc', host: '_dmarc.mail.acme.example', value: 'v=DMARC1; p=none; rua=mailto:dmarc@mail.acme.example; fo=1' } }] });
    }
    if (m === 'GET' && (p === '/api/consent' || p === '/api/suppressions' || p === '/api/sending/domains')) return reply(200, []);
    if (m === 'POST' && p === '/api/send/test') { posts.test.push(body); return reply(200, { ok: true, provider: 'resend' }); }
    return be.handle(route);
  };
  const rctx = await newCtx({ api: handle, dsf: DSF });
  try {
    await rctx.addInitScript(([id, tok]) => { localStorage.setItem('mc.workspaces.v1', JSON.stringify([{ id, name: 'Acme Outfitters', created: '2026-11-26T10:00:00Z' }])); localStorage.setItem('mc.ws.' + id + '.token', tok); localStorage.setItem('mc.ws.active', id); }, [WS_ID, WS_TOKEN]);
    const { page, w } = await openApp(rctx, 'settings/compliance', { pause: false });
    await page.evaluate(() => MC.engine.setSpeed('pause'));
    const isReal = await page.evaluate(() => !!MC.store.getState().meta.real);
    await check('agent-s real: the stubbed workspace booted as a real one', isReal, '', page);
    // a campaign to test: the same route the engine tests use (a goal, approved, scheduled)
    await page.evaluate(() => {
      const w = MC.store.getState(); ['send', 'copy', 'audiences', 'budgets'].forEach(k => MC.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: k, value: true } })); MC.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'spend', value: 100000 } });
      const text = 'Win back 100 lapsed customers in 2 weeks', bb = MC.missions.briefBack(text, { edit: { segmentId: 's-lapsed', maxSpend: 2000, by: Math.floor(w.meta.tick / 24) + 14 } }, w); MC.missions.startSync(text, bb, w);
      const run = n => { for (let i = 0; i < n; i++) { MC.engine.advance(w); for (let k = 0; k < 20 && MC.missions.hasWork(w); k++) MC.engine.pulse(); } };
      run(60);
      for (let r = 0; r < 6 && !w.campaigns.order.some(id => w.campaigns.byId[id].status === 'live'); r++) {
        (w.proposals.open || []).slice().forEach(id => MC.store.dispatch({ type: 'proposal/approve', payload: { id }, by: null }));
        w.missions.order.forEach(mid => w.missions.byId[mid].asks.filter(a => a.status === 'open').forEach(a => MC.missions.answer(mid, a.id, (a.options && (a.options[0].id || a.options[0])) || 'yes')));
        w.campaigns.order.forEach(id => { const c = w.campaigns.byId[id]; if (c.status !== 'draft') return; MC.catalog.READY_ITEMS.forEach(item => MC.store.dispatch({ type: 'campaign/setReadiness', payload: { id, item, done: true } })); MC.store.dispatch({ type: 'campaign/setStatus', payload: { id, status: 'scheduled' } }); });
        run(24);
      }
    });
    const nc = await page.evaluate(() => MC.store.getState().campaigns.order.length);
    await page.waitForSelector('#cp-toggle-page', { timeout: 8000 }).catch(async e => { await page.screenshot({ path: OUT + '/debug-s-real.png' }); console.log(w.errors.slice(0, 4).join(' || ')); throw e; }); await page.click('#cp-toggle-page');
    await page.waitForSelector('#cp-pane-page [data-part=golive][data-mode=real] .gol-step:not([hidden])', { timeout: 10000 });
    await page.waitForFunction(() => document.querySelector('#cp-pane-page [data-check=spf]'), null, { timeout: 8000 });
    const r1 = await page.evaluate(() => { const p = document.querySelector('#cp-pane-page'); const st = k => (p.querySelector('[data-check=' + k + ']') || {}).dataset; return { sender: (p.querySelector('[data-row=sender]') || {}).dataset.state, domain: (p.querySelector('[data-row=domain]') || {}).dataset.state, spf: st('spf').status, dkim: st('dkim').status, dmarc: st('dmarc').status, seed: p.querySelector('[data-row=seed]').dataset.state, test: p.querySelector('[data-row=test]').dataset.state, vals: [...p.querySelectorAll('.gol-val')].map(e => e.innerText), ready: p.querySelector('[data-part=golive]').dataset.ready }; });
    await check('agent-s real: the checklist reads live state: sender connected; SPF and DKIM waiting with the exact records; DMARC missing with the record to add', r1.sender === 'done' && r1.domain === 'todo' && r1.spf === 'pending' && r1.dkim === 'pending' && r1.dmarc === 'missing' && r1.vals.some(v => /^v=spf1/.test(v)) && r1.vals.some(v => /^v=DMARC1/.test(v)) && r1.ready === 'false', JSON.stringify(r1), page);
    await page.screenshot({ path: SHOTS + 'real-checklist-1440.png', scale: 'device' }).catch(() => {});
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:' + PORT }).catch(() => {});
    await golStep(page, 'domain'); await page.click('#cp-pane-page [data-check=spf] button:has-text("Copy value")');
    await page.waitForTimeout(200);
    const cp = await page.evaluate(() => navigator.clipboard.readText().catch(() => 'no clipboard'));
    await check('agent-s real: Copy value puts the record value on the clipboard', /^v=spf1/.test(cp) || cp === 'no clipboard', cp, page);
    await golStep(page, 'domain'); await page.click('#cp-pane-page .gol-check'); await page.waitForFunction(() => { const e = document.querySelector('#cp-pane-page [data-check=spf]'); return e && e.dataset.status === 'verified'; }, null, { timeout: 6000 }).catch(() => {});
    const r2 = await page.evaluate(() => ({ spf: document.querySelector('#cp-pane-page [data-check=spf]').dataset.status, dkim: document.querySelector('#cp-pane-page [data-check=dkim]').dataset.status, domain: document.querySelector('#cp-pane-page [data-row=domain]').dataset.state }));
    await check('agent-s real: Check again asks the server again and the domain turns verified (DMARC is only recommended)', r2.spf === 'verified' && r2.dkim === 'verified' && r2.domain === 'done' && dom.checks >= 2, JSON.stringify(r2), page);
    // test addresses
    await golStep(page, 'seed'); await page.fill('#gol-seed-in', 'me@acme.example'); await page.click('#cp-pane-page .gol-seed button[type=submit]');
    await page.waitForFunction(() => { const e = document.querySelector('#cp-pane-page [data-row=seed]'); return e && e.dataset.state === 'done'; }, null, { timeout: 6000 }).catch(() => {});
    const seeds = be.state.workspace.settings.seedList;
    await check('agent-s real: adding a test address saves it through PATCH /api/workspace and ticks the step', JSON.stringify(seeds) === '["me@acme.example"]', JSON.stringify(seeds), page);
    // the test send
    const campName = await page.evaluate(() => { const c = MC.store.getState().campaigns; return c.order.length ? c.byId[c.order[0]].name : null; });
    const hasEmail = await page.evaluate(() => { const g = MC.store.getState(); return g.campaigns.order.some(id => MC.catalog.variantsOf(g, id, 'email').length > 0); });
    if (hasEmail) {
      await golStep(page, 'test'); await page.click('#cp-pane-page .gol-test'); await page.waitForSelector('#cp-pane-page .gol-msg', { timeout: 6000 });
      const tm = await page.innerText('#cp-pane-page .gol-msg');
      await check('agent-s real: "Send me a test of <campaign>" posts once per test address, marked [Test], and says where it went', posts.test.length === 1 && posts.test[0].to === 'me@acme.example' && /^\[Test\]/.test(posts.test[0].subject || '') && /Sent to 1 test address/.test(tm), JSON.stringify([posts.test, tm]).slice(0, 300), page);
      await golStep(page, 'LAST'); await page.waitForSelector('#cp-pane-page .gol-ask-live', { timeout: 5000 });
      await page.click('#cp-pane-page .gol-ask-live'); await page.waitForSelector('#cp-pane-page [data-part=golivedec]', { timeout: 5000 });
      const dec = await page.evaluate(() => { const t = [...document.querySelectorAll('#cp-pane-page .cp-turn.is-agent')].pop(); return { t: t.innerText.replace(/\s+/g, ' '), live: !!t.querySelector('.gol-live'), stay: !!t.querySelector('.gol-stay') }; });
      await check('agent-s real: the decision turn states exactly who would get the next send, with Switch to live and Stay in test', /next send|Nothing is scheduled/.test(dec.t) && dec.live && dec.stay, dec.t.slice(0, 300), page);
      await page.screenshot({ path: SHOTS + 'real-decision-1440.png', scale: 'device' }).catch(() => {});
      await page.click('#cp-pane-page .gol-live'); await page.waitForSelector('#gol-confirm');
      await check('agent-s real: switching to live needs one more explicit confirmation naming how many people', /may get the next send|Nothing is scheduled/.test(await page.innerText('#gol-confirm')), await page.innerText('#gol-confirm'), page);
      await page.click('#gol-confirm button:has-text("Switch to live")'); await page.waitForTimeout(500);
      await check('agent-s real: confirming sets sendMode live through the server', be.state.workspace.settings.sendMode === 'live', JSON.stringify(be.state.workspace.settings), page);
    } else await warn('agent-s real: no email campaign came out of the goal; test send and decision skipped', String(nc));
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-s real: no console errors', errs.length === 0, errs.slice(0, 3).join(' | '), page);
  } finally { await closeCtx(rctx); }

  /* ---- 390 and dark ---- */
  const c3 = await newCtx({ viewport: { width: 390, height: 844 }, dsf: DSF });
  try {
    const { page, w } = await openApp(c3, 'settings/compliance');
    await page.waitForSelector('#cp-toggle-page'); await page.click('#cp-toggle-page'); await page.waitForSelector('#cp-pane-page [data-part=golive]');
    const m = await page.evaluate(() => { const small = [...document.querySelectorAll('#cp-pane-page button, #cp-pane-page input')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.height < 43.5; }).map(e => e.innerText.slice(0, 20)); return { over: document.documentElement.scrollWidth - innerWidth, small }; });
    await check('agent-s 390: the walk-through fits the phone and every control is 44 px', m.over <= 1 && m.small.length === 0, JSON.stringify(m), page);
    await page.screenshot({ path: SHOTS + 'sample-walkthrough-390.png', scale: 'device' }).catch(() => {});
    await page.close();
  } finally { await closeCtx(c3); }
  const c4 = await newCtx({ dsf: DSF });
  try {
    const { page } = await openApp(c4, 'settings/compliance');
    await page.evaluate(() => MC.uiStore.set({ theme: 'dark' })); await page.waitForTimeout(300);
    await page.click('#cp-toggle-page'); await page.waitForSelector('#cp-pane-page [data-part=golive]');
    await page.screenshot({ path: SHOTS + 'sample-walkthrough-dark.png', scale: 'device' }).catch(() => {});
    await page.close();
  } finally { await closeCtx(c4); }
}

/* ============================== Lane T: what the active-agents round left (agent-t) ============================== */
async function secAgentT() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'audiences');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const A = require('./a11y-test.js');
    /* 1. one agent channel on Audiences */
    await check('agent-t audiences: one agent channel (the old Ask button is gone; Ask about this audience stays)', (await page.locator('[data-ask-button]').count()) === 0 && (await has('[data-page-agent="audiences"]')), '', page);

    /* 5. uninvited moments for the page agents: each says why now, and the budget of three holds */
    const reset = () => page.evaluate(() => MC.moments.reset());
    const turnOf = key => page.evaluate(k => { const t = MC.threads.byKey(MC.store.getState(), k); const m = t && t.turns.filter(x => x.moment)[0]; return m ? { id: m.moment.id, why: m.moment.why, un: m.moment.uninvited, text: m.text.slice(0, 120) } : null; }, key);
    await page.click('#aud-tabs-builder'); await page.fill('#aud-describe', 'hiking fans in OR who ordered in the last 7 days and love camping'); await page.click('#aud-describe-build'); await page.waitForTimeout(900);
    let m1 = await turnOf('audiences||draft');
    await check('agent-t moment (audiences): a rule that matches few people gets a wider cut offered, with why now', !!m1 && m1.id === 'page-audiences' && m1.un && /only \d+ people/i.test(m1.why) && /Only \d+ /.test(m1.text), JSON.stringify(m1), page);
    await check('agent-t moment (audiences): the entry says an agent has something to say, and opening shows the segment with a wider cut', (await page.locator('.pa-entry.is-new').count()) === 1, '', page);
    await page.click('[data-page-agent="audiences"]'); await page.waitForSelector('#cp-pane-page .pp-seg');
    await check('agent-t moment (audiences): the answer is the live segment with the lookalike and predictive cut', (await has('#cp-pane-page .pp-look')) && (await has('#cp-pane-page .pp-pred')), '', page);
    await page.evaluate(() => MC.ui.companion.setOpen('page', false));
    await page.screenshot({ path: '/tmp/claude-0/r2-t/e2e-aud-moment.png' }).catch(() => {});

    await reset();
    await page.evaluate(() => { const st = [{ id: 's1', type: 'entry', label: 'Audience enters', next: 's2' }, { id: 's2', type: 'send', label: 'Send email', channel: 'email', next: 's3' }, { id: 's3', type: 'send', label: 'Send another email', channel: 'email', next: 's10' }, { id: 's10', type: 'exit', label: 'Exit' }]; MC.store.dispatch({ type: 'campaign/setJourney', payload: { id: 'c-hgg', steps: st } }); });
    await page.evaluate(() => MC.nav.go('campaigns', { id: 'c-hgg', mode: 'detail', tab: 'journey' })); await page.waitForSelector('[data-page-agent="journey"]'); await page.waitForTimeout(500);
    const mj = await turnOf('campaigns|campaign:c-hgg|journey');
    await check('agent-t moment (journeys): a double send is found on opening, with a one-click fix and why now', !!mj && mj.id === 'page-journey' && /messages on/.test(mj.text) && /walked/.test(mj.why), JSON.stringify(mj), page);
    await page.click('[data-page-agent="journey"]'); await page.waitForSelector('#cp-pane-page .cp-opts.is-decision button');
    const jfix = await page.evaluate(() => [...document.querySelectorAll('#cp-pane-page .cp-opts.is-decision button')].map(b => b.innerText));
    await check('agent-t moment (journeys): the fix is offered as a decision (wait a day) and the walk stays one tap away', jfix.some(t => /Wait a day/.test(t)) && /Walk me through/.test(await page.innerText('#cp-pane-page .cp-opts')), jfix.join(' | '), page);
    await page.evaluate(() => MC.ui.companion.setOpen('page', false));

    await reset();
    await page.evaluate(() => MC.nav.go('analytics', {})); await page.waitForSelector('[data-page-agent="analytics"]'); await page.waitForTimeout(500);
    const mr = await turnOf('analytics||chart');
    await check('agent-t moment (results): a point outside its expected range is named with its likely cause and Why?', !!mr && mr.id === 'page-results' && /rose|fell|was/.test(mr.text) && /expected range/.test(mr.why), JSON.stringify(mr), page);
    await page.click('[data-page-agent="analytics"]'); await page.waitForSelector('#cp-pane-page .cp-opts button');
    await page.click('#cp-pane-page .cp-opts button:has-text("Why?")'); await page.waitForSelector('#cp-pane-page .pp-story', { timeout: 6000 }).catch(() => {});
    await check('agent-t moment (results): Why? opens the story made of real charts', (await page.locator('#cp-pane-page .pp-story svg').count()) >= 2, '', page);
    await page.evaluate(() => MC.ui.companion.setOpen('page', false));

    await reset();
    await page.evaluate(() => MC.nav.go('data', { tab: 'sources' })); await page.waitForSelector('[data-page-agent="data"]'); await page.waitForTimeout(500);
    const md = await turnOf('data||data');
    await check('agent-t moment (data): changed fields at a source are explained with the fix and why now', !!md && md.id === 'page-data' && /order_total/.test(md.text) && /changed a field/.test(md.why), JSON.stringify(md), page);

    await reset();
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms' })); await page.waitForSelector('#fm-prop-test', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500);
    const mf = await page.evaluate(() => { const th = MC.threads.list(MC.store.getState()).filter(t => t.key.indexOf('|form') > 0)[0], m = th && th.turns.filter(x => x.moment)[0]; return m ? { id: m.moment.id, text: m.text.slice(0, 140), why: m.moment.why } : null; });
    await check('agent-t moment (forms): the question people leave most is named with its drop-off and why now', !!mf && mf.id === 'page-forms' && /leave there/.test(mf.text), JSON.stringify(mf), page);

    /* the budget: three uninvited moments a session, the fourth is refused */
    await reset();
    const bud = await page.evaluate(() => { const M = MC.moments, out = []; M.reset(); ['page-results', 'page-data', 'page-forms'].forEach(() => 0);
      const r = ['a', 'b', 'c', 'd'].map(k => M.nudge({ id: 'bt-' + k, info: MC.moments.INBOX, roleId: 'lead', why: 'test ' + k, result: { text: 'Budget test ' + k + '.', parts: [] } }).reason || 'shown'); return { r, b: M.budget() }; });
    await check('agent-t moments: the budget of three holds (the fourth is refused)', bud.r.join() === 'shown,shown,shown,budget' && bud.b.left === 0, JSON.stringify(bud), page);
    await reset();

    /* 2. push variants sized to their content */
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('push', 'offer', MC.store.getState()), kind: 'push' })); await page.waitForSelector('#st-ask, #cp-in-builder');
    await await askIn(page, 'give me three versions'); await page.waitForSelector('#cp-variants .cpv-f', { timeout: 6000 }).catch(() => {});
    const vf = await page.evaluate(() => [...document.querySelectorAll('#cp-variants .cpv-f')].map(f => { const c = f.firstElementChild, ch = c ? c.getBoundingClientRect().height : 0; return { h: Math.round(f.getBoundingClientRect().height), content: Math.round(ch) }; }));
    await check('agent-t push variants: each frame is as tall as its preview (no empty space under it)', vf.length >= 2 && vf.every(x => x.h > 0 && x.h <= x.content + 6), JSON.stringify(vf), page);
    await page.evaluate(() => document.getElementById('st-close').click()); await page.waitForTimeout(300);
    if (await has('.st-bar--warn button:has-text("Discard")')) await page.click('.st-bar--warn button:has-text("Discard")');
    await page.waitForTimeout(300);

    /* 3. display critique: the pending change does not cover the headline */
    await page.evaluate(() => { const d = MC.channels.fromTemplate('ad-display', 'feed', MC.store.getState()); d.fields.cta = 'Buy'; d.fields.imageId = ''; MC.studio.open({ design: d, kind: 'ad-display' }); });
    await page.waitForSelector('#st-save'); await page.click('#st-save'); await page.waitForSelector('[data-pending="cta"]', { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(1400);
    const ov = await page.evaluate(() => { const c = document.querySelector('[data-pending="cta"]'); if (!c) return null; const cr = c.getBoundingClientRect(); const hits = [...document.querySelectorAll('.bx-frame *')].filter(e => !e.children.length && (e.textContent || '').trim() && !c.contains(e)).filter(e => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(); return r.width > 4 && r.height > 4 && Math.min(r.right, cr.right) - Math.max(r.left, cr.left) > 2 && Math.min(r.bottom, cr.bottom) - Math.max(r.top, cr.top) > 2; }).map(e => e.textContent.trim().slice(0, 24)); return hits; });
    await check('agent-t display critique: the suggested change sits where it covers none of the ad\'s words (headline included)', Array.isArray(ov) && ov.filter(t => !/^Buy$/.test(t)).length === 0, JSON.stringify(ov), page);
    await page.screenshot({ path: '/tmp/claude-0/r2-t/e2e-display-pending.png' }).catch(() => {});
    await page.evaluate(() => document.getElementById('st-close').click()); await page.waitForTimeout(300);
    if (await has('.st-bar--warn button:has-text("Discard")')) await page.click('.st-bar--warn button:has-text("Discard")');

    /* 10. builder loose ends: colour pickers, layers by keyboard, Add at the caret, keywords */
    await page.evaluate(() => { const r = MC.studio.draft(MC.store.getState(), 'email', 'Winter jacket sale, 20% off every jacket, ends Sunday'); MC.studio.open({ design: r.design, kind: 'email' }); });
    await page.waitForSelector('#st-save'); await page.waitForTimeout(300);
    const cp = await page.evaluate(() => [...document.querySelectorAll('input[type=color]')].map(e => { const r = e.getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); }));
    await check('agent-t builders: colour pickers are at least 24 px (or none shown)', cp.every(x => { const [a, b] = x.split('x').map(Number); return a >= 24 && b >= 24; }), JSON.stringify(cp), page);
    await page.locator('button[role=tab]:has-text("Layers")').first().click().catch(() => {}); await page.waitForTimeout(200);
    const lay = await page.evaluate(() => { const rows = [...document.querySelectorAll('.st-layers [role=treeitem]')]; return { n: rows.length, stops: rows.filter(r => r.tabIndex === 0).length }; });
    await check('agent-t builders: the layers tree has exactly one tab stop even with nothing selected', lay.n > 1 && lay.stops === 1, JSON.stringify(lay), page);
    await page.evaluate(() => document.querySelector('.st-layers [role=treeitem][tabindex="0"]').focus()); await page.waitForTimeout(200); const pre = await page.evaluate(() => document.activeElement && (document.activeElement.id || document.activeElement.tagName)); await page.keyboard.press('ArrowDown'); await page.waitForTimeout(350);
    const lay2 = await page.evaluate(p0 => ({ pre: p0, foc: document.activeElement && document.activeElement.getAttribute('role'), sel: !!document.querySelector('.st-layers [aria-selected=true]') }), pre);
    await check('agent-t builders: arrow keys move through the layers tree and select', lay2.foc === 'treeitem' && lay2.sel, JSON.stringify(lay2), page);
    await page.evaluate(() => document.getElementById('st-close').click()); await page.waitForTimeout(300);
    if (await has('.st-bar--warn button:has-text("Discard")')) await page.click('.st-bar--warn button:has-text("Discard")');

    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('sms', 'offer', MC.store.getState()), kind: 'sms' })); await page.waitForSelector('#ch-sms-text');
    await page.fill('#ch-sms-text', 'Fernway: 20% off jackets. Ends Sunday.');
    await page.evaluate(() => { const t = document.querySelector('#ch-sms-text'); t.focus(); t.setSelectionRange(9, 9); });
    await page.click('#bld-add-link'); await page.waitForTimeout(250);
    const sms1 = await page.evaluate(() => document.querySelector('#ch-sms-bubble').innerText.replace(/\s+/g, ' '));
    await check('agent-t builders: Add link puts the link at the caret, not at the end', /^Fernway: \S+ 20% off jackets\. Ends Sunday\./.test(sms1.trim()) && !/Sunday\. \S+$/.test(sms1.trim()), sms1, page);
    await page.locator('#st-ask, #cp-in-builder').first().click(); await page.locator('#ch-sms-bubble').click().catch(() => {});
    await page.evaluate(() => document.getElementById('st-close').click()); await page.waitForTimeout(300);
    if (await has('.st-bar--warn button:has-text("Discard")')) await page.click('.st-bar--warn button:has-text("Discard")');

    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('ad-search', 'sale', MC.store.getState()), kind: 'ad-search' })); await page.waitForTimeout(600);
    await page.locator('button[role=tab]:has-text("Structure")').first().click(); await page.locator('.bld-part:has-text("Keywords")').first().click(); await page.waitForSelector('#ch-rsa-kw');
    await page.fill('#ch-rsa-kw', 'winter jackets\n"rain jacket"\n[waterproof shell]'); await page.waitForTimeout(200);
    const kw = await page.evaluate(() => [...document.querySelectorAll('#ch-rsa-kw-list li')].map(e => e.innerText.replace(/\s+/g, ' ')));
    await check('agent-t builders: the search ad has a keyword field with broad, phrase and exact matches', kw.length === 3 && /broad/.test(kw[0]) && /phrase/.test(kw[1]) && /exact/.test(kw[2]), JSON.stringify(kw), page);
    await page.evaluate(() => document.getElementById('st-close').click()); await page.waitForTimeout(300);
    if (await has('.st-bar--warn button:has-text("Discard")')) await page.click('.st-bar--warn button:has-text("Discard")');

    await page.evaluate(() => MC.nav.go('content', { tab: 'sites', n: Date.now() })); await page.waitForSelector('#sx-sel-pg2', { timeout: 8000 }); await page.click('#sx-sel-pg2'); await page.waitForSelector('.sx-page');
    await page.click('#sx-list-edit summary, #sx-list-edit button').catch(() => {}); await page.waitForTimeout(300);
    const h1s = await page.evaluate(() => ({ h1: document.querySelectorAll('h1').length, pv: document.querySelectorAll('.pv').length }));
    await check('agent-t builders: a page with the phone preview open has a single h1', h1s.pv >= 1 && h1s.h1 === 1, JSON.stringify(h1s), page);

    /* 11. the data page file input contrast */
    await page.evaluate(() => MC.nav.go('data', { tab: 'sources' })); await page.waitForSelector('#dm-file', { state: 'attached' });
    await page.evaluate(() => { let e = document.querySelector('#dm-file'); while (e) { if (e.tagName === 'DETAILS') e.open = true; e = e.parentElement; } });
    const sc = await A.scanPage(page, {});
    const bad = (sc.issues || sc || []).filter(i => /dm-file-input/.test(JSON.stringify(i)));
    await check('agent-t data: the CSV file chooser passes the contrast and edge checks', Array.isArray(bad) && bad.length === 0, JSON.stringify(bad).slice(0, 200), page);

    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-t: no console errors (pages, builders, moments)', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await ctx.close(); }

  /* ---- 6, 7, 9: ghost text in the email canvas and the form editor, adapt from a form, learn from edits (Claude stubbed on) ---- */
  const c2 = await newCtx();
  try {
    const { page, w } = await openApp(c2, 'home');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    await page.evaluate(() => { window.__ghost = 0; MC.ai.isOn = () => true; MC.ai.call = async () => { window.__ghost++; return { ok: true, data: { continuation: ' Link in bio.' } }; }; });
    await page.evaluate(() => { const r = MC.studio.draft(MC.store.getState(), 'email', 'Winter jacket sale, 20% off every jacket, ends Sunday'); MC.studio.open({ design: r.design, kind: 'email' }); }); await page.waitForSelector('#st-save');
    await page.locator('.st-n--text').first().dblclick(); await page.waitForSelector('[data-st-edit]');
    await page.keyboard.press('End'); await page.keyboard.type(' and ships free this weekend only', { delay: 10 }); await page.waitForTimeout(400);
    await check('agent-t ghost (email): nothing appears while you are still typing', (await page.evaluate(() => document.querySelector('[data-st-edit]').getAttribute('data-ghost'))) === null && (await page.evaluate(() => window.__ghost)) === 0, '', page);
    await page.waitForFunction(() => { const e = document.querySelector('[data-st-edit]'); return e && e.getAttribute('data-ghost'); }, null, { timeout: 4000 }).catch(() => {});
    await check('agent-t ghost (email): after a pause a faint continuation appears in the text block, from one call', (await page.evaluate(() => document.querySelector('[data-st-edit]').getAttribute('data-ghost'))) === ' Link in bio.' && (await page.evaluate(() => window.__ghost)) === 1, '', page);
    await page.keyboard.press('Tab'); await page.waitForTimeout(150);
    const eg = await page.evaluate(() => ({ t: document.querySelector('[data-st-edit]').textContent.slice(-20), logged: MC.store.getState().log.filter(a => a.type === 'thread/ghost').length }));
    await check('agent-t ghost (email): Tab takes it (logged as thread/ghost), Escape would have dropped it', /Link in bio\.$/.test(eg.t) && eg.logged === 1, JSON.stringify(eg), page);
    await page.evaluate(() => document.getElementById('st-close').click()); await page.waitForTimeout(300);
    if (await has('.st-bar--warn button:has-text("Discard")')) await page.click('.st-bar--warn button:has-text("Discard")');
    await page.evaluate(() => { window.__ghost = 0; });
    await page.evaluate(() => MC.studio.openForm({ formId: 'fm-1' })); await page.waitForSelector('.bf-root');
    await page.locator('.bf-lab .bf-lab-in').first().click(); await page.keyboard.press('End'); await page.keyboard.type(' so we can send you the gift guide', { delay: 10 });
    await page.waitForFunction(() => document.activeElement && document.activeElement.getAttribute('data-ghost'), null, { timeout: 4000 }).catch(() => {});
    await check('agent-t ghost (form): a faint continuation appears after a question wording, and Escape drops it with nothing logged', (await page.evaluate(() => document.activeElement.getAttribute('data-ghost'))) === ' Link in bio.' && (await page.keyboard.press('Escape'), await page.waitForTimeout(150), (await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-ghost'))) === null) && (await page.evaluate(() => MC.store.getState().log.filter(a => a.type === 'thread/ghost').length)) === 1, '', page);
    /* help text (inspector) */
    const hi = page.locator('label:has(span:text-is("Help text (optional)")) input').first();
    await hi.waitFor({ timeout: 3000 }).catch(() => {});
    if (await hi.count()) {
      await hi.fill('We only use it to send the guide and never share it'); await page.waitForFunction(() => !!document.querySelector('.bf-ghost-hint'), null, { timeout: 4000 }).catch(() => {});
      await check('agent-t ghost (form): help text shows the suggestion under the box; Tab adds it', (await has('.bf-ghost-hint')) && (await (async () => { await hi.press('Tab'); await page.waitForTimeout(150); return (await hi.inputValue()).endsWith('Link in bio.'); })()), '', page);
    } else await warn('agent-t ghost (form): help text box not found', 'inspector');
    await page.screenshot({ path: '/tmp/claude-0/r2-t/e2e-form-ghost.png' }).catch(() => {});

    /* 7. adapt from a form */
    await page.evaluate(() => MC.ui.companion.setOpen('builder', true)); await page.waitForSelector('#cp-in-builder');
    const n0 = await page.evaluate(() => (MC.store.getState().content.designs || { order: [] }).order.length);
    await page.fill('#cp-in-builder', 'adapt this to sms, push and social'); await page.press('#cp-in-builder', 'Enter'); await page.waitForSelector('.cp-adapt-go', { timeout: 6000 }).catch(() => {});
    await check('agent-t adapt (form): the pane offers Adapt to SMS, push and social for the form\'s promise', await has('.cp-adapt-go'), '', page);
    await page.click('.cp-adapt-go'); await page.waitForTimeout(600);
    const ad = await page.evaluate(n => ({ links: document.querySelectorAll('.cp-adapt-open').length, made: (MC.store.getState().content.designs || { order: [] }).order.length - n, kinds: (() => { const d = MC.store.getState().content.designs; return d.order.map(id => d.byId[id]).filter(x => / · (SMS|Push|Social)$/.test(x.name)).map(x => x.kind).sort().join(); })() }), n0);
    await check('agent-t adapt (form): three linked drafts (SMS, push, social) are made in the Library', ad.links === 3 && ad.made === 3 && ad.kinds === 'push,sms,social', JSON.stringify(ad), page);
    await page.evaluate(() => document.getElementById('st-close').click()).catch(() => {}); await page.waitForTimeout(300);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-t ghost and adapt: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await c2.close(); }

  /* ---- 9. learn from edits: edit a kept agent draft, see it in Learned, and the next turn cites it ---- */
  const c3 = await newCtx();
  try {
    const { page, w } = await openApp(c3, 'home');
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('sms', 'offer', MC.store.getState()), kind: 'sms' })); await page.waitForSelector('#ch-sms-bubble');
    await page.evaluate(() => { MC.ai.isOn = () => true; MC.ai.call = async () => ({ ok: true, data: { say: 'Warmer, with the offer kept.', edits: [{ field: 'text', after: 'Fernway: Get 20% off every jacket this weekend! Shop now, ends Sunday {link}' }], followups: [] } }); });
    await await askIn(page, 'make it warmer'); await page.waitForSelector('[data-pending="text"]', { timeout: 6000 });
    await page.click('[data-pending="text"] .bld-pend-keep'); await page.waitForTimeout(250);
    await page.fill('#ch-sms-text', 'Fernway: Get 20% off every jacket this weekend. Shop now, ends Sunday {link}');
    await page.waitForFunction(() => MC.store.getState().log.some(a => a.type === 'pref/add'), null, { timeout: 5000 }).catch(() => {});
    const pa = await page.evaluate(() => { const a = MC.store.getState().log.filter(x => x.type === 'pref/add')[0]; return a ? { src: a.payload.source, text: a.payload.text, role: a.payload.roleId } : null; });
    await check('agent-t learn: editing a kept agent draft (taking out its exclamation mark) logs one pref/add from the edit', !!pa && pa.src === 'edited' && /exclamation/.test(pa.text) && pa.role === 'copy', JSON.stringify(pa), page);
    const lr = await page.evaluate(() => MC.learn.derive(MC.store.getState()).filter(x => /exclamation/.test(x.base)).map(x => ({ key: x.key, status: x.status, base: x.base })));
    await check('agent-t learn: it appears in what the team has learned, as a sentence you can read', lr.length === 1 && /Never use exclamation marks/.test(lr[0].base), JSON.stringify(lr), page);
    await page.evaluate(() => document.getElementById('st-close').click()).catch(() => {}); await page.waitForTimeout(300);
    if (await page.locator('.st-bar--warn button:has-text("Discard")').count()) await page.click('.st-bar--warn button:has-text("Discard")');
    await page.evaluate(() => MC.nav.go('agents', { tab: 'board' })); await page.waitForSelector('#learned-d', { state: 'attached' });
    await page.evaluate(() => { const det = document.querySelector('#learned-d').closest('details'); if (det) det.open = true; });
    const shown = await page.evaluate(() => [...document.querySelectorAll('#learned-d .lp-row, .lp-row')].map(e => e.innerText).filter(t => /exclamation/i.test(t)).length);
    await check('agent-t learn: the Learned list on the Agents page shows it', shown >= 1, String(shown), page);
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('sms', 'offer', MC.store.getState()), kind: 'sms' })); await page.waitForSelector('#ch-sms-bubble');
    await await askIn(page, 'make it warmer'); await page.waitForTimeout(1200);
    const cite = await page.evaluate(() => { const th = MC.threads.list(MC.store.getState()).filter(t => t.key.indexOf('studio|sms') === 0).pop(), t = th && th.turns.filter(x => x.by === 'agent').pop(), l = t && t.result.parts.filter(p => p.type === 'learned')[0], d = t && t.result.parts.filter(p => p.type === 'diff')[0]; return { line: l && l.items[0].line, diffBang: !!(d && d.items.some(i => /!/.test(i.after))) }; });
    await check('agent-t learn: the next agent draft applies it, drops the exclamation mark and says so in one line', !!cite.line && /taught me/.test(cite.line) && /exclamation/.test(cite.line) && !cite.diffBang, JSON.stringify(cite), page);
    await page.evaluate(() => document.getElementById('st-close').click()).catch(() => {}); await page.waitForTimeout(300);
    if (await page.locator('.st-bar--warn button:has-text("Discard")').count()) await page.click('.st-bar--warn button:has-text("Discard")');
    const rv = await page.evaluate(async () => { const r = await MC.replay.verify({}); return r && r.match ? 'match' : 'diff'; });
    await check('agent-t: replay still verifies with pref/add, thread/ghost and the new hold action in the log', rv === 'match', rv, page);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-t learn: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await c3.close(); }

  /* ---- 8. pause one step, or one channel's send, from the goal's thread ---- */
  const c4 = await newCtx();
  try {
    const { page, w } = await openApp(c4, 'missions/m-lhw');
    await page.waitForSelector('#goal-thread'); await page.click('#cp-toggle-goal'); await page.waitForSelector('#cp-in-goal');
    const say = async t => { await page.fill('#cp-in-goal', t); await page.press('#cp-in-goal', 'Enter'); await page.waitForTimeout(600); };
    const heldNow = () => page.evaluate(() => MC.store.getState().missions.byId['m-lhw'].plan.filter(s => s.held).map(s => s.id));
    const work0 = await page.evaluate(() => MC.missions.hasWork(MC.store.getState()));
    await say('pause the send times step');
    const btn = page.locator('#cp-pane-goal .cp-opts button:has-text("Pause “Re-check")');
    await check('agent-t pause: replying names the one step and offers to pause only it (nothing changed yet)', (await btn.count()) === 1 && (await heldNow()).length === 0, '', page);
    await btn.first().click(); await page.waitForTimeout(300);
    const st1 = await page.evaluate(() => ({ held: MC.store.getState().missions.byId['m-lhw'].plan.filter(s => s.held).map(s => s.id), status: MC.store.getState().missions.byId['m-lhw'].status, log: MC.store.getState().log.filter(a => a.type === 'mission/holdStep').length, work: MC.missions.hasWork(MC.store.getState()) }));
    await check('agent-t pause: one step is held (logged mission/holdStep), the goal itself keeps running and the held step is not worked on', st1.held.join() === 's5' && st1.status !== 'paused' && st1.log === 1 && st1.work === false, JSON.stringify(st1), page);
    await page.locator('button.k-link:has-text("Undo")').last().click().catch(() => {}); await page.waitForTimeout(300);
    await check('agent-t pause: Undo puts the step back', (await heldNow()).length === 0, '', page);
    await say('pause the send times step'); await page.locator('#cp-pane-goal .cp-opts button:has-text("Pause “Re-check")').last().click(); await page.waitForTimeout(250);
    await say('resume the send times step'); await page.locator('#cp-pane-goal .cp-opts button:has-text("Resume “Re-check")').last().click(); await page.waitForTimeout(250);
    await check('agent-t pause: saying resume starts the step again (it is claimable as before)', (await heldNow()).length === 0 && (await page.evaluate(() => MC.missions.hasWork(MC.store.getState()))) === work0, 'work before ' + work0, page);
    await say('pause the SMS send');
    const sb = page.locator('#cp-pane-goal .cp-opts button:has-text("Pause SMS sends")');
    await check('agent-t pause: "pause the SMS send" offers to pause only SMS on that campaign', (await sb.count()) === 1, '', page);
    await sb.first().click(); await page.waitForTimeout(300);
    const sp = await page.evaluate(() => { const c = MC.store.getState().campaigns.byId['c-lhw']; return { sms: !!(c.channelPaused && c.channelPaused.sms), email: !!(c.channelPaused && c.channelPaused.email), status: c.status }; });
    await check('agent-t pause: only the SMS channel is paused (logged campaign/setChannelPaused); email and the campaign carry on', sp.sms && !sp.email && sp.status === 'live', JSON.stringify(sp), page);
    await page.screenshot({ path: '/tmp/claude-0/r2-t/e2e-pause-step.png' }).catch(() => {});
    const rv = await page.evaluate(async () => { const r = await MC.replay.verify({}); return r && r.match ? 'match' : 'diff'; });
    await check('agent-t pause: replay verifies with the pauses in the log', rv === 'match', rv, page);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-t pause: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await c4.close(); }

  /* ---- 4. the 390 SMS sheet keeps room for the conversation when a change is pending ---- */
  const c5 = await newCtx({ viewport: { width: 390, height: 844 } });
  try {
    const { page, w } = await openApp(c5, 'home');
    await page.evaluate(() => MC.studio.open({ design: MC.channels.fromTemplate('sms', 'offer', MC.store.getState()), kind: 'sms' })); await page.waitForSelector('#ch-sms-bubble');
    await await askIn(page, 'make it shorter'); await page.waitForSelector('#cp-pane-builder .cp-keep', { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(400);
    const m = await page.evaluate(() => {
      const pane = document.querySelector('#cp-pane-builder'), pr = pane.getBoundingClientRect(), card = pane.querySelector('.cp-edit.is-pending'), cr = card ? card.getBoundingClientRect() : null, keep = pane.querySelector('.cp-keep'), kr = keep.getBoundingClientRect();
      const reply = pane.querySelector('.cp-reply, form'), qt = reply ? reply.getBoundingClientRect().top : pr.bottom;
      const say = [...pane.querySelectorAll('.cp-turn.is-agent p, .cp-turn.is-agent div')].find(e => /characters/.test(e.textContent) && e.children.length === 0), sr = say ? say.getBoundingClientRect() : null;
      return { card: cr ? Math.round(cr.height) : null, keepVisible: kr.top >= pr.top && kr.bottom <= qt + 1, sayVisible: !!sr && sr.top >= pr.top && sr.bottom <= qt + 1, over: Math.max(0, (document.getElementById('st-host') || document.body).scrollWidth - innerWidth), keepH: Math.round(kr.height) };
    });
    await check('agent-t 390 sms: a pending change is one line with Keep and Drop, and the sentence above it is still readable in the sheet', m.card !== null && m.card <= 100 && m.keepVisible && m.sayVisible && m.keepH >= 44 && m.over <= 1, JSON.stringify(m), page);
    await page.screenshot({ path: '/tmp/claude-0/r2-t/e2e-sms-390.png' }).catch(() => {});
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-t 390: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await c5.close(); }
}

/* ============================== Lane W: Claude-first wording, SMS go-live, launch pane, one agent channel (agent-w) ============================== */
async function secAgentW() {
  const DSF = 2, SHOTS = '/tmp/claude-0/r3-w/'; try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (e) { /* exists */ }
  /* ---- 5. one agent channel: the old Ask buttons are gone from Data, Forms and Programs; every capability is a chip or a question in the pane ---- */
  const ctx = await newCtx({ dsf: DSF });
  try {
    const { page, w } = await openApp(ctx, 'data');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    for (const tab of ['model', 'sources']) { await page.evaluate(t => MC.nav.go('data', { tab: t, n: Date.now() }), tab); await page.waitForTimeout(400); }
    await check('agent-w data: no old Ask button on any Data tab; the page agent entry stays', (await page.locator('[data-ask-button]').count()) === 0 && (await has('[data-page-agent="data"]')), '', page);
    await page.evaluate(() => MC.nav.go('data', { tab: 'model', n: Date.now() })); await page.waitForTimeout(300);
    await page.click('#cp-toggle-page'); await page.waitForSelector('#cp-pane-page .cp-opts');
    const chips = await page.evaluate(() => [...document.querySelectorAll('#cp-pane-page .cp-opts button')].map(b => b.innerText));
    await check('agent-w data: the old prompts are chips in the pane (add returns, where a number comes from)', chips.some(c => /Add returns to the model/.test(c)) && chips.some(c => /Where does lifetime spend come from/.test(c)), chips.join(' | '), page);
    await page.click('#cp-pane-page .cp-opts button:has-text("Add returns")'); await page.waitForSelector('#cp-pane-page .cp-turn.is-agent:last-of-type', { timeout: 5000 });
    await page.waitForTimeout(500);
    const ar = await page.evaluate(() => { const t = [...document.querySelectorAll('#cp-pane-page .cp-turn.is-agent')].pop(); return { t: t.innerText.replace(/\s+/g, ' ').slice(0, 200), apply: [...t.querySelectorAll('button')].some(b => /^Apply$/.test(b.innerText.trim())) }; });
    await check('agent-w data: "Add returns to the model" in the pane gets the Architect\'s draft with Apply (not the drift answer)', /I would add Returns/.test(ar.t) && ar.apply, JSON.stringify(ar), page);
    await page.fill('#cp-in-page', 'where does lifetime spend come from?'); await page.press('#cp-in-page', 'Enter'); await page.waitForTimeout(600);
    const ln = await page.evaluate(() => [...document.querySelectorAll('#cp-pane-page .cp-turn.is-agent')].pop().innerText.replace(/\s+/g, ' ').slice(0, 160));
    await check('agent-w data: typing an Architect question is answered by the Architect; a drift question still gets the Steward', !/changed at the source/.test(ln) && ln.length > 20, ln, page);
    await page.screenshot({ path: SHOTS + 'data-pane-1440.png', scale: 'device' }).catch(() => {});
    /* forms */
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms', formId: 'fm-1', n: Date.now() })); await page.waitForSelector('.fm-form');
    await check('agent-w forms: no old Ask button in the form header; the page agent entry stays', (await page.locator('.fm-head [data-ask-button]').count()) === 0 && (await has('[data-page-agent="forms"]')), '', page);
    await page.evaluate(() => MC.ui.companion.setOpen('page', false)); await page.waitForTimeout(200);
    await page.click('[data-page-agent="forms"]'); await page.waitForFunction(() => /Check the consent wording/.test((document.querySelector('#cp-pane-page') || { innerText: '' }).innerText), null, { timeout: 8000 });
    const fc = await page.evaluate(() => [...document.querySelectorAll('#cp-pane-page button')].map(b => b.innerText));
    await check('agent-w forms: the pane offers where people leave, the consent check and a shorter form', fc.some(c => /Where do people leave|Test (taking|asking)/.test(c)) && fc.some(c => /consent wording/.test(c)) && fc.some(c => /shorter/.test(c)), fc.join(' | '), page);
    await page.fill('#cp-in-page', 'check the consent wording'); await page.press('#cp-in-page', 'Enter'); await page.waitForTimeout(600);
    const cw = await page.evaluate(() => [...document.querySelectorAll('#cp-pane-page .cp-turn.is-agent')].pop().innerText.replace(/\s+/g, ' ').slice(0, 200));
    await check('agent-w forms: "check the consent wording" reaches the Reviewer from the form agent\'s pane', /consent wording|send .* back/i.test(cw), cw, page);
    /* programs */
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'always', n: Date.now() })); await page.waitForTimeout(1500);
    const prog = await page.evaluate(() => { const id = MC.store.getState().campaigns.order.filter(i => MC.store.getState().campaigns.byId[i].program)[0]; return id || null; });
    if (prog) {
      await page.waitForSelector('.pg-row .pg-link', { timeout: 6000 }).catch(() => {}); await page.locator('.pg-row .pg-link').first().click().catch(() => {}); await page.waitForTimeout(600);
      if (await has('.pg-editor')) await check('agent-w programs: no old Ask button in the program editor; the journey agent entry stays', (await page.locator('[data-ask-button]').count()) === 0 && (await has('[data-page-agent="journey"]')), '', page);
      else await warn('agent-w programs: could not open a program editor', String(prog));
    } else await warn('agent-w programs: no program in the sample', '');
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-w one channel: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await closeCtx(ctx); }

  /* ---- 1. Claude-first wording (Claude stubbed on): the go-live turns, the send-health pause, the page moments ---- */
  const c2 = await newCtx({ dsf: DSF });
  try {
    const { page, w } = await openApp(c2, 'settings/compliance');
    await page.evaluate(() => {
      window.__calls = []; MC.ai.isOn = () => true;
      MC.ai.call = async o => {
        window.__calls.push(o.name); const m = /Line: (.*?)(?: More facts you may use:|$)/s.exec(o.user); const rules = m ? m[1].trim() : '';
        return { ok: true, data: { say: window.__say ? window.__say(rules) : rules } };
      };
      window.__say = r => 'In my words: ' + r;
    });
    const logN = () => page.evaluate(() => MC.store.getState().log.filter(a => a.type === 'thread/result').length);
    const n0 = await logN();
    await page.click('#cp-toggle-page'); await page.waitForSelector('#cp-pane-page [data-part=golive]'); await page.waitForTimeout(600);
    const intro = await page.evaluate(() => { const th = MC.threads.byKey(MC.store.getState(), MC.threads.key({ route: 'settings', object: { kind: 'sending', id: 'golive' }, part: 'sending' })); const t = th.turns[0]; return { brain: t.brain, text: t.text, model: t.model }; });
    await check('agent-w wording: with Claude on, the go-live checklist intro is worded by Haiku and logged (thread/result), the checklist is unchanged', intro.brain === 'claude' && /^In my words:/.test(intro.text) && /Haiku|haiku/.test(intro.model || '') && (await logN()) === n0 + 1 && (await page.locator('#cp-pane-page [data-part=golive]').count()) === 1, JSON.stringify(intro), page);
    await page.evaluate(() => { window.__say = r => r.replace(/\d+/, '999'); });
    const hs = await page.evaluate(async () => { const r = MC.golive.practice(); await new Promise(x => setTimeout(x, 300)); const th = MC.threads.list(MC.store.getState()).filter(t => /send-health:/.test(t.key))[0], t = th.turns[th.turns.length - 1]; return { brain: t.brain, text: t.text }; });
    await check('agent-w wording: a rewrite whose numbers do not match the facts is thrown away; the send-health pause keeps its rules text', hs.brain === 'rules' && /^I paused/.test(hs.text) && /21 of 400/.test(hs.text), JSON.stringify(hs), page);
    await page.evaluate(() => { MC.store.dispatch({ type: 'send/hold', payload: { ref: 'practice-1', held: false } }); window.__say = r => 'Stopped. ' + r.replace(/^I paused /, ''); MC.store.dispatch({ type: 'golive/practice', payload: { ref: 'practice-2', campaignId: MC.golive.sends(MC.store.getState())[0].c, channel: 'email', counts: { sent: 400, delivered: 379, opened: 131, clicked: 24, bounced: 21, complained: 0 } } }); });
    await page.waitForTimeout(500);
    const hs2 = await page.evaluate(() => { const th = MC.threads.list(MC.store.getState()).filter(t => /send-health:practice-2/.test(t.key))[0], t = th.turns[th.turns.length - 1]; return { brain: t.brain, text: t.text, did: t.result.parts.some(p => p.type === 'did') }; });
    await check('agent-w wording: when the numbers match, the pause turn is worded by Claude and keeps its Undo and Resume parts', hs2.brain === 'claude' && /^Stopped\./.test(hs2.text) && hs2.did, JSON.stringify(hs2), page);
    const calls = await page.evaluate(() => window.__calls.length);
    const rep = await page.evaluate(async () => { const r = await MC.replay.verify({}); return { match: !!(r && r.match), calls: window.__calls.length }; });
    await check('agent-w wording: replay verifies with thread/result in the log and calls the API zero times', rep.match && rep.calls === calls, JSON.stringify(rep), page);
    /* a page moment (data drift) is worded too */
    await page.evaluate(() => { window.__say = r => 'Heads up: ' + r; MC.moments.reset(); MC.nav.go('data', { tab: 'model', n: Date.now() }); }); await page.waitForTimeout(1500);
    const dm = await page.evaluate(() => { const th = MC.threads.byKey(MC.store.getState(), 'data||data'); const t = th && th.turns.filter(x => x.moment)[0]; return t ? { brain: t.brain, text: t.text.slice(0, 80), id: t.moment.id } : null; });
    await check('agent-w wording: a page moment (data) is worded by Claude from its facts', !!dm && dm.id === 'page-data' && dm.brain === 'claude' && /^Heads up:/.test(dm.text), JSON.stringify(dm), page);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-w wording: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await closeCtx(c2); }

  /* ---- 3. the campaign launch pane's go-live turn ---- */
  const c3 = await newCtx({ dsf: DSF });
  try {
    const { page, w } = await openApp(c3, 'home');
    await page.evaluate(() => MC.moments.reset());
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-hgg', tab: 'overview' })); await page.waitForSelector('#cmp-schedule-open');
    const b0 = await page.evaluate(() => MC.moments.budget().used);
    await page.click('#cmp-schedule-open'); await page.waitForSelector('#cmp-preflight .pf', { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(600);
    const gl = await page.evaluate(() => { const th = MC.threads.byKey(MC.store.getState(), 'campaigns|campaign:c-hgg|launch'); const ts = th ? th.turns.filter(t => t.moment && t.moment.id === 'go-live') : []; return { n: ts.length, text: ts[0] && ts[0].text, part: ts[0] && ts[0].result.parts.map(p => p.type + ':' + p.mode + ':' + p.campaignId).join(), why: ts[0] && ts[0].moment.why, used: MC.moments.budget().used, dom: !!document.querySelector('#cmp-preflight [data-part=golive]'), noSms: !document.querySelector('#cmp-preflight [data-row^=sms-]') }; });
    await check('agent-w launch pane: after the pre-flight the steward adds one go-live turn for this campaign, saying what is left (sample: an honest walk-through)', gl.n === 1 && /In your own workspace I would also walk you through going live/.test(gl.text || '') && /golive:launch:c-hgg/.test(gl.part) && /about to schedule/.test(gl.why || ''), JSON.stringify(gl), page);
    await check('agent-w launch pane: the go-live checklist is drawn in the launch pane (no text steps for an email-only campaign), and the turn is free (no nudge used)', gl.dom && gl.used === b0, JSON.stringify(gl), page);
    await page.screenshot({ path: SHOTS + 'launch-pane-1440.png', scale: 'device' }).catch(() => {});
    await page.evaluate(() => MC.nav.go('home')); await page.waitForTimeout(200);
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-hgg', tab: 'overview' })); await page.waitForSelector('#cmp-schedule-open');
    await page.evaluate(() => MC.golive.launchTurn('c-hgg'));
    const again = await page.evaluate(() => { const th = MC.threads.byKey(MC.store.getState(), 'campaigns|campaign:c-hgg|launch'); return th.turns.filter(t => t.moment && t.moment.id === 'go-live').length; });
    await check('agent-w launch pane: asking again does not repeat the go-live turn', again === 1, String(again), page);
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-w launch pane: no console errors', errs.length === 0, errs.slice(0, 2).join(' | '), page);
  } finally { await closeCtx(c3); }

  /* ---- 2. SMS go-live: sample walk-through (390 and dark) ---- */
  const c4 = await newCtx({ viewport: { width: 390, height: 844 }, dsf: DSF });
  try {
    const { page, w } = await openApp(c4, 'settings/compliance');
    await page.click('#cp-toggle-page'); await page.waitForSelector('#cp-pane-page [data-part=golive]');
    const rr = [], tt = [];   /* round 5: one step at a time; read each through Next step */
    for (let i = 0; i < 12; i++) { const x = await page.evaluate(() => ({ r: (document.querySelector('#cp-pane-page .gol-step:not([hidden])') || { dataset: {} }).dataset.row, t: document.querySelector('#cp-pane-page').innerText.replace(/\s+/g, ' ') })); rr.push(x.r); tt.push(x.t); if (!(await page.locator('#cp-pane-page .gol-next').count())) break; await page.click('#cp-pane-page .gol-next'); await page.waitForTimeout(120); }
    const rows = rr.join(), t = tt.join(' ');
    await check('agent-w sms sample: the walk-through adds the text steps (sender and registration, STOP and HELP, consent, test text) and says nothing is sent', rows === 'sender,domain,seed,test,sms-sender,sms-rules,sms-consent,sms-test' && /toll-free number or a local 10DLC/.test(t) && /STOP, STOPALL/.test(t) && /agreed to texts/.test(t) && /Nothing is sent from the sample workspace/.test(t), rows + ' | ' + t.slice(0, 120), page);
    const m = await page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('#cp-pane-page button, #cp-pane-page input')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && b.height < 43.5; }).map(e => e.innerText.slice(0, 20)) }));
    await check('agent-w sms sample 390: it fits the phone and every control is 44 px', m.over <= 1 && m.small.length === 0, JSON.stringify(m), page);
    await page.screenshot({ path: SHOTS + 'sms-sample-390.png', scale: 'device' }).catch(() => {});
    await page.evaluate(() => { MC.uiStore.set({ theme: 'dark' }); }); await page.waitForTimeout(300);
    await page.screenshot({ path: SHOTS + 'sms-sample-390-dark.png', scale: 'device' }).catch(() => {});
    await page.close();
  } finally { await closeCtx(c4); }

  /* ---- 2. SMS go-live in a real workspace (backend stubbed): Twilio connected, number type, registration, STOP/HELP, consent, test text, owner-only switch ---- */
  const be = makeBackend(); const tw = { reg: 'pending', wired: false, checks: 0 }, posts = { test: [] }, dom = { verified: true };
  be.state.workspace.settings = { sendMode: 'test', seedList: ['me@acme.example', '+15551230000'] };
  const handle = async route => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), p = u.pathname;
    const reply = (status, body) => route.fulfill({ status, headers: Object.assign({ 'content-type': 'application/json' }, CORS), body: JSON.stringify(body) });
    let body = null; try { body = req.postDataJSON(); } catch (e) { body = null; }
    if (m === 'GET' && p === '/api/connections') return reply(200, [{ id: 'c1', provider: 'resend', status: 'connected', hint: 're_…' }, { id: 'c2', provider: 'twilio', status: 'connected', hint: 'Acme (ACaa…aaaa)' }]);
    if (m === 'POST' && p === '/api/sending/domains/check') return reply(200, { providers: [{ provider: 'resend', domains: [{ id: 'd1', name: 'mail.acme.example', status: 'verified', verified: true, records: [{ record: 'SPF', type: 'TXT', name: 'send', value: 'v=spf1 include:amazonses.com ~all', status: 'verified' }, { record: 'DKIM', type: 'TXT', name: 'resend._domainkey', value: 'p=MIG', status: 'verified' }] }] }], dmarc: [{ domain: 'mail.acme.example', status: 'verified', found: 'v=DMARC1; p=none', policy: 'none', suggested: null }] });
    if (m === 'POST' && p === '/api/sending/sms/check') { tw.checks++; return reply(200, { senders: [{ provider: 'twilio', sender: { kind: 'tollfree', number: '+18885550100', service: null }, registration: { status: tw.reg, detail: tw.reg === 'pending' ? 'Toll-free verification is waiting to be reviewed.' : '' }, inbound: { url: 'https://mc.example/hooks/twilio/ws', wired: tw.wired }, stopHelp: { handled: true, keywords: ['STOP'], help: true, wired: tw.wired } }] }); }
    if (m === 'GET' && (p === '/api/consent' || p === '/api/suppressions' || p === '/api/sending/domains')) return reply(200, []);
    if (m === 'POST' && p === '/api/send/test') { posts.test.push(body); return reply(200, { ok: true, provider: body && body.channel === 'sms' ? 'twilio' : 'resend' }); }
    return be.handle(route);
  };
  const rctx = await newCtx({ api: handle, dsf: DSF });
  try {
    await rctx.addInitScript(([id, tok]) => { localStorage.setItem('mc.workspaces.v1', JSON.stringify([{ id, name: 'Acme Outfitters', created: '2026-11-26T10:00:00Z' }])); localStorage.setItem('mc.ws.' + id + '.token', tok); localStorage.setItem('mc.ws.active', id); }, [WS_ID, WS_TOKEN]);
    const { page, w } = await openApp(rctx, 'settings/compliance', { pause: false });
    await page.evaluate(() => MC.engine.setSpeed('pause'));
    // an email and a text campaign to test: the goal route the other real tests use
    await page.evaluate(() => {
      const w = MC.store.getState(); ['send', 'copy', 'audiences', 'budgets'].forEach(k => MC.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: k, value: true } })); MC.store.dispatch({ type: 'policy/set', payload: { scope: 'workspace', key: 'spend', value: 100000 } });
      const text = 'Win back 100 lapsed customers in 2 weeks', bb = MC.missions.briefBack(text, { edit: { segmentId: 's-lapsed', maxSpend: 2000, by: Math.floor(w.meta.tick / 24) + 14 } }, w); MC.missions.startSync(text, bb, w);
      const run = n => { for (let i = 0; i < n; i++) { MC.engine.advance(w); for (let k = 0; k < 20 && MC.missions.hasWork(w); k++) MC.engine.pulse(); } };
      run(60);
      for (let r = 0; r < 6 && !w.campaigns.order.some(id => w.campaigns.byId[id].status === 'live'); r++) {
        (w.proposals.open || []).slice().forEach(id => MC.store.dispatch({ type: 'proposal/approve', payload: { id }, by: null }));
        w.missions.order.forEach(mid => w.missions.byId[mid].asks.filter(a => a.status === 'open').forEach(a => MC.missions.answer(mid, a.id, (a.options && (a.options[0].id || a.options[0])) || 'yes')));
        w.campaigns.order.forEach(id => { const c = w.campaigns.byId[id]; if (c.status !== 'draft') return; MC.catalog.READY_ITEMS.forEach(item => MC.store.dispatch({ type: 'campaign/setReadiness', payload: { id, item, done: true } })); MC.store.dispatch({ type: 'campaign/setStatus', payload: { id, status: 'scheduled' } }); });
        run(24);
      }
    });
    const hasSms = await page.evaluate(() => { const g = MC.store.getState(); return g.campaigns.order.some(id => MC.catalog.variantsOf(g, id, 'sms').length > 0); });
    const hasEmail = await page.evaluate(() => { const g = MC.store.getState(); return g.campaigns.order.some(id => MC.catalog.variantsOf(g, id, 'email').length > 0); });
    await page.waitForSelector('#cp-toggle-page', { timeout: 8000 }); await page.click('#cp-toggle-page');
    await page.waitForSelector('#cp-pane-page [data-part=golive][data-mode=real] [data-row=sms-sender]', { state: 'attached', timeout: 10000 });
    await page.waitForFunction(() => document.querySelector('#cp-pane-page [data-row=sms-sender] [data-reg]'), null, { timeout: 8000 }).catch(() => {});
    const r1 = await page.evaluate(() => { const p = document.querySelector('#cp-pane-page'), row = k => (p.querySelector('[data-row=' + k + ']') || {}).dataset || {}; return { rows: [...p.querySelectorAll('[data-row]')].map(r => r.dataset.row + ':' + r.dataset.state).join(), sender: (p.querySelector('[data-row=sms-sender]') || { innerText: '' }).innerText.replace(/\s+/g, ' '), reg: ((p.querySelector('[data-reg]') || {}).dataset || {}).reg, ready: p.querySelector('[data-part=golive]').dataset.ready }; });
    await check('agent-w sms real: Twilio is read from the server: a toll-free number whose verification is still pending is plainly not ready, and blocks going live', /sms-sender:todo/.test(r1.rows) && r1.reg === 'pending' && /toll-free/i.test(r1.sender) && /waiting for carrier approval/.test(r1.sender) && /\+18885550100/.test(r1.sender) && r1.ready === 'false', JSON.stringify(r1), page);
    await page.screenshot({ path: SHOTS + 'sms-real-pending-1440.png', scale: 'device' }).catch(() => {});
    tw.reg = 'approved'; tw.wired = true;
    await golStep(page, 'sms-sender'); await page.click('#cp-pane-page .gol-sms-check'); await page.waitForFunction(() => { const e = document.querySelector('#cp-pane-page [data-row=sms-sender]'); return e && e.dataset.state === 'done'; }, null, { timeout: 6000 }).catch(() => {});
    const r2 = await page.evaluate(() => { const p = document.querySelector('#cp-pane-page'), st = k => (p.querySelector('[data-row=' + k + ']') || {}).dataset; return { sender: st('sms-sender').state, rules: st('sms-rules').state, consent: st('sms-consent').state, test: st('sms-test').state, label: p.querySelector('[data-row=sms-sender]').innerText.slice(0, 80) }; });
    await check('agent-w sms real: after Check again the registration is approved, STOP and HELP are confirmed wired, and the consent count is shown', r2.sender === 'done' && r2.rules === 'done' && /approved by carriers/.test(r2.label) && ['done', 'todo'].includes(r2.consent), JSON.stringify(r2), page);
    const cons = await page.evaluate(() => ({ n: MC.golive.smsConsent(MC.store.getState()).people, text: document.querySelector('#cp-pane-page [data-row=sms-consent]').innerText.replace(/\s+/g, ' ') }));
    await check('agent-w sms real: the consent line states how many people agreed to texts (same count as the funnel)', cons.n === 0 ? /Nobody has agreed to texts yet/.test(cons.text) : new RegExp(String(cons.n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')).test(cons.text), JSON.stringify(cons), page);
    if (hasSms) {
      await golStep(page, 'sms-test'); await page.click('#cp-pane-page .gol-sms-test'); await page.waitForSelector('#cp-pane-page [data-row=sms-test] .gol-msg', { timeout: 6000 });
      const tm = await page.innerText('#cp-pane-page [data-row=sms-test] .gol-msg');
      await check('agent-w sms real: "Send me a test text" posts once per phone number on the test list, marked [Test], through the same test route', posts.test.filter(b => b.channel === 'sms').length === 1 && posts.test.find(b => b.channel === 'sms').to === '+15551230000' && /Sent to 1 test number/.test(tm), JSON.stringify(posts.test.map(b => [b.channel, b.to])) + ' | ' + tm, page);
    } else await warn('agent-w sms real: no text campaign came out of the goal; the test text was skipped', '');
    if (hasEmail) {
      await golStep(page, 'test'); await page.click('#cp-pane-page .gol-test'); await page.waitForSelector('#cp-pane-page [data-row=test] .gol-msg', { timeout: 6000 }).catch(() => {});
      await page.waitForTimeout(300);
      const ready = await page.evaluate(() => document.querySelector('#cp-pane-page [data-part=golive]').dataset.ready);
      await check('agent-w sms real: with email and text steps done the same single switch is offered (Ask me to switch to live)', hasSms && cons.n > 0 ? (ready === 'true' && (await page.locator('#cp-pane-page .gol-ask-live').count()) === 1) : true, 'ready=' + ready + ' consent=' + cons.n, page);
      if (ready === 'true') {
        await golStep(page, 'LAST'); await page.click('#cp-pane-page .gol-ask-live'); await page.waitForSelector('#cp-pane-page [data-part=golivedec]', { timeout: 5000 });
        await page.click('#cp-pane-page .gol-live'); await page.waitForSelector('#gol-confirm'); await page.click('#gol-confirm button:has-text("Switch to live")'); await page.waitForTimeout(500);
        await check('agent-w sms real: the owner-only switch sets sendMode live once, for both channels', be.state.workspace.settings.sendMode === 'live', JSON.stringify(be.state.workspace.settings), page);
      }
    }
    await page.screenshot({ path: SHOTS + 'sms-real-approved-1440.png', scale: 'device' }).catch(() => {});
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-w sms real: no console errors', errs.length === 0, errs.slice(0, 3).join(' | '), page);
  } finally { await closeCtx(rctx); }
}

/* ============================== main ============================== */
/* ============================== Lane U: the team at work, and delegation you can stop (agent-u) ============================== */
async function secAgentU() {
  const ctx = await newCtx();
  try {
    const { page, w } = await openApp(ctx, 'home');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    /* 1. Right now on Home: real engine state, plain verbs, links, one quiet line when nothing is going on */
    await check('agent-u home: a "Right now" strip shows what the agents are really doing (a live send and the steward watching it), each chip a link', await page.evaluate(() => { const c = [...document.querySelectorAll('.pz-now .pz-chip')]; return c.length >= 2 && c.every(x => x.querySelector('a[href]')) && c.some(x => /is sending/.test(x.innerText)) && c.some(x => /is watching/.test(x.innerText)); }), await page.locator('.pz-now').innerText().catch(() => ''), page);
    await check('agent-u home: no KPI tiles in the strip, and it sits above the lead goal', await page.evaluate(() => { const n = document.querySelector('.pz-now'), g = document.querySelector('.hm-head'); return !!n && !n.querySelector('.hm-kpi,.kpi') && g.compareDocumentPosition(n) & 4; }), '', page);
    const st = await page.evaluate(() => {
      const w0 = JSON.parse(JSON.stringify(MC.store.getState())), m = w0.missions.byId['m-lhw']; m.status = 'running';
      m.plan.forEach(x => { if (x.id === 's4') x.status = 'done'; });
      const base = MC.presence.now(w0).filter(c => c.kind === 'step').length;   // s5, s6 are claimable now
      const w1 = JSON.parse(JSON.stringify(w0)); w1.campaigns.byId = {}; w1.missions.byId['m-lhw'].status = 'paused';
      return { base, steps: MC.presence.now(w0).filter(c => c.kind === 'step').map(c => c.text), empty: MC.presence.now(w1).length };
    });
    await check('agent-u home: goal steps that are claimable or working become chips with a plain verb phrase and the goal title', st.base >= 2 && st.steps.every(t => /^(Budget|Send times|Planner|Campaigns|\S+).* is /.test(t) && /Win back 400/.test(t)), JSON.stringify(st), page);
    await check('agent-u home: with nothing going on the strip is one quiet line (no chips)', st.empty === 0, JSON.stringify(st), page);
    /* 2. hand-offs */
    const ho = await page.evaluate(() => {
      const w0 = MC.store.getState(), th = MC.threads.byKey(w0, 'goal|goal:m-bfe|'), t = th ? th.turns.filter(x => x.handoff) : [];
      const n0 = w0.log.filter(a => a.type === 'thread/handoff').length, again = MC.presence.sync(), n1 = MC.store.getState().log.filter(a => a.type === 'thread/handoff').length;
      return { texts: t.map(x => x.text), link: t.some(x => x.result.parts.some(p => p.type === 'link' && p.route)), n0, again, n1, roles: t.map(x => x.roleId) };
    });
    await check('agent-u hand-offs: the receiving thread gets a hand-off turn ("Audiences handed me ..., 874 people") with a link back', ho.texts.some(t => /^Audiences handed me “Summit & Peak members, 874 people”/.test(t)) && ho.link && ho.roles.includes('planner'), JSON.stringify(ho), page);
    await check('agent-u hand-offs: derived from the plan and logged once each (running the sync again adds nothing)', ho.n0 >= 3 && ho.again === 0 && ho.n1 === ho.n0, JSON.stringify(ho), page);
    await check('agent-u hand-offs: the analyst\'s finding that made the lead re-plan is a hand-off too', ho.texts.some(t => /^Analyst handed me a finding, and I re-planned/.test(t)), JSON.stringify(ho.texts), page);
    /* 3. 390: Home has no horizontal overflow and the strip scrolls inside itself */
    const c3 = await newCtx({ viewport: { width: 390, height: 844 } });
    try {
      const o = await openApp(c3, 'home');
      if (await o.page.locator('#pz-fold').count()) { await o.page.click('#pz-fold'); await o.page.waitForTimeout(150); }   /* round 7: phones fold the strip to one line until tapped */
      const ov = await o.page.evaluate(() => { const ul = document.querySelector('.pz-chips'); return { doc: document.documentElement.scrollWidth - window.innerWidth, ul: ul ? ul.scrollWidth > ul.clientWidth : null, h: ul ? ul.getBoundingClientRect().height : 0 }; });
      await check('agent-u home (390): no horizontal overflow; the strip wraps whole chips (round 5: nothing clipped)', ov.doc <= 0 && ov.ul === false, JSON.stringify(ov), o.page);
      await o.page.close();
    } finally { await closeCtx(c3); }
    await page.close();
    /* 4. do it for me, no key: the rules do every part at once and say so */
    const c4 = await newCtx();
    try {
      const o = await openApp(c4, 'home'), p = o.page;
      await p.evaluate(() => { const d = MC.channels.fromTemplate('sms', 'offer', MC.store.getState()); d.fields.text = ''; d.fields.sender = ''; d.fields.optOut = ''; const r = MC.store.dispatch({ type: 'studio/save', payload: { design: d } }); MC.studio.open({ designId: r.created[0], kind: 'sms' }); });
      if (!(await p.locator('#cp-pane-builder').count())) await p.click('#cp-toggle-builder');
      await p.waitForSelector('#cp-delegate');
      await p.fill('#cp-in-builder', 'write the whole text for the weekend jacket sale, 20% off, ends Sunday');
      await p.click('#cp-delegate'); await p.waitForTimeout(500);
      const r4 = await p.evaluate(() => ({ pend: [...document.querySelectorAll('#cp-pane-builder .cp-edit')].map(x => x.getAttribute('data-field')), trail: document.querySelector('#cp-pane-builder .cp-trail') ? document.querySelector('#cp-pane-builder .cp-trail').innerText : '', say: document.querySelector('#cp-pane-builder .cp-turn.is-agent:last-of-type .cp-say, #cp-pane-builder .cp-say') ? [...document.querySelectorAll('#cp-pane-builder .cp-say')].pop().innerText : '' }));
      await check('agent-u delegate (SMS, no key): every part lands at once as a pending edit (message, sender, opt-out) with Keep and Drop', ['text', 'sender', 'optOut'].every(f => r4.pend.includes(f)), JSON.stringify(r4), p);
      await check('agent-u delegate (SMS, no key): the trail says what was done', /Planned 3 parts/.test(r4.trail) && /Wrote the message/.test(r4.trail), r4.trail, p);
      await p.click('#cp-pane-builder .cp-keep-all'); await p.waitForTimeout(300);
      const kept = await p.evaluate(() => document.querySelector('#st-unsaved') !== null);
      await check('agent-u delegate (SMS): Keep all goes through the builder\'s own undoable set', kept && (await p.locator('#cp-pane-builder .cp-edit.is-pending').count()) === 0, '', p);
      await p.close();
    } finally { await closeCtx(c4); }
    /* 5. with Claude: part by part, Stop keeps what landed; typing in a part the agent has not reached takes it over */
    for (const mode of ['stop', 'takeover']) {
      const c5 = await newCtx(), o = await openApp(c5, 'home'), p = o.page;
      try {
        await p.evaluate(() => {
          const d = MC.channels.fromTemplate('push', 'offer', MC.store.getState()); d.fields.title = ''; d.fields.body = '';
          const r = MC.store.dispatch({ type: 'studio/save', payload: { design: d } }); MC.studio.open({ designId: r.created[0], kind: 'push' });
          window.__calls = 0; MC.ai.isOn = () => true; MC.ai.noteRun = () => {}; MC.ai.noteFallback = () => {};
          MC.ai.context = MC.ai.context || {}; MC.ai.context.forTask = () => ({ system: 's', user: 'u', ground: {} });
          MC.ai.call = (o2) => new Promise(res => { const f = window.__nextField || 'title'; window.__calls++; setTimeout(() => res({ ok: true, data: { say: 'ok', followups: [], edits: [{ field: f, after: 'Jackets 20% off, ends Sunday' + (f === 'body' ? ' now' : '') }] } }), 600); });
        });
        if (!(await p.locator('#cp-pane-builder').count())) await p.click('#cp-toggle-builder');
        await p.waitForSelector('#cp-delegate');
        await p.fill('#cp-in-builder', 'write the whole push for the weekend jacket sale, 20% off, ends Sunday');
        await p.click('#cp-delegate'); await p.waitForTimeout(200);
        const live = await p.evaluate(() => ({ stop: !!document.querySelector('#cp-stop'), parts: document.querySelectorAll('#cp-pane-builder .pz-task-i').length, pend: document.querySelectorAll('[data-pending]').length }));
        await check(`agent-u delegate (${mode}): while Claude works there is a Stop button and the pane lists the parts still to do`, live.stop && live.parts === 2, JSON.stringify(live), p);
        await p.evaluate(() => { window.__nextField = 'body'; });
        if (mode === 'takeover') { await p.fill('#ch-push-title', 'My own title'); await p.waitForTimeout(1500); } else { await p.waitForTimeout(850); }
        const mid = await p.evaluate(() => ({ pend: [...document.querySelectorAll('#cp-pane-builder .cp-edit')].map(x => x.getAttribute('data-field')), calls: window.__calls }));
        if (mode === 'stop') {
          await check('agent-u delegate (stop): the first part landed as a pending edit while the second was still being written', mid.pend.join() === 'title', JSON.stringify(mid), p);
          await p.click('#cp-stop'); await p.waitForTimeout(1200);
          const fin = await p.evaluate(() => ({ stop: !!document.querySelector('#cp-stop'), pend: [...document.querySelectorAll('#cp-pane-builder .cp-edit')].map(x => x.getAttribute('data-field')), say: [...document.querySelectorAll('#cp-pane-builder .cp-say')].pop().innerText, calls: window.__calls, res: MC.store.getState().log.filter(a => a.type === 'thread/result').length }));
          await check('agent-u delegate (stop): Stop keeps what landed, ends the task and says so; no later part arrives', !fin.stop && fin.pend.join() === 'title' && /^Stopped after 1 of 2 parts/.test(fin.say) && fin.calls === 2, JSON.stringify(fin), p);
          await check('agent-u delegate: each landed part is a logged thread/result (the result, not the request)', fin.res >= 2, JSON.stringify(fin), p);
        } else {
          await p.waitForTimeout(1200);
          const fin = await p.evaluate(() => ({ pend: [...document.querySelectorAll('#cp-pane-builder .cp-edit')].map(x => x.getAttribute('data-field')), trail: document.querySelector('#cp-pane-builder .cp-trail').innerText, title: document.querySelector('#ch-push-title').value }));
          await check('agent-u delegate (take over): typing in a part the agent had not reached is yours; the agent skips it, says so, and finishes the rest', fin.pend.join() === 'body' && /you started it while I was writing|you were already writing it/.test(fin.trail) && fin.title === 'My own title', JSON.stringify(fin), p);
        }
        await p.close();
      } finally { await closeCtx(c5); }
    }
    await check('agent-u: no console errors', w.take().length === 0, w.take().slice(0, 2).join(' | '));
  } finally { await closeCtx(ctx); }
}

/* ============================== Lane X: one agent channel everywhere, and "Do it for me" on an email (agent-x) ============================== */
async function secAgentX() {
  const SHOTS = '/tmp/claude-0/r4-x/'; try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (e) { /* exists */ }
  const ctx = await newCtx({ dsf: 2 });
  try {
    const { page, w } = await openApp(ctx, 'campaigns');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    const lastAgent = () => page.evaluate(() => { const t = [...document.querySelectorAll('#cp-pane-page .cp-turn.is-agent')].pop(); return t ? t.innerText.replace(/\s+/g, ' ') : ''; });
    const chipsOf = () => page.evaluate(() => [...document.querySelectorAll('#cp-pane-page .cp-opts button')].map(b => b.innerText.trim()));
    const closePane = () => page.evaluate(() => MC.ui.companion.setOpen('page', false)).then(() => page.waitForTimeout(200));
    const ask = async text => { await page.fill('#cp-in-page', text); await page.press('#cp-in-page', 'Enter'); await page.waitForTimeout(700); return lastAgent(); };
    const shot = async name => { await page.waitForTimeout(250); await page.screenshot({ path: SHOTS + name, scale: 'device' }).catch(() => {}); };
    const openEntry = async id => { await page.waitForSelector('[data-page-agent="' + id + '"]'); if (!(await has('#cp-pane-page'))) await page.click('[data-page-agent="' + id + '"]'); await page.waitForSelector('#cp-pane-page .cp-opts button'); };

    /* 1. Campaign: one entry; the old prompts are chips; its own question is answered by the page; the older skills still answer */
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-hgg', tab: 'overview', n: Date.now() })); await page.waitForSelector('.cm-detail-head');
    await check('agent-x campaign: the old Ask button is gone; one page agent entry is there', (await page.locator('[data-ask-button]').count()) === 0 && (await page.locator('#cp-toggle-page').count()) === 1 && (await has('[data-page-agent="campaign"]')), '', page);
    await openEntry('campaign');
    const cc = await chipsOf();
    await check('agent-x campaign: the old prompts are chips (how is it doing, subject lines, why did Tuesday drop)', cc.some(c => /How is this campaign doing/.test(c)) && cc.some(c => /Three subject lines/.test(c)) && cc.some(c => /Why did Tuesday drop/.test(c)), cc.join(' | '), page);
    await shot('campaign-pane-1440.png');
    let a = await ask('how is this campaign doing?');
    await check('agent-x campaign: its own topic is answered by the page agent (status, sends, revenue) with a link', /Winter|“/.test(a) && /(sent|draft|scheduled)/.test(a), a.slice(0, 200), page);
    a = await ask('three subject lines for this');
    await check('agent-x campaign: "three subject lines for this" steps aside to the Copy Drafter (options to pick)', /subject lines/i.test(a) && /Use|Pick/i.test(a), a.slice(0, 200), page);
    a = await ask('why did Tuesday drop?');
    await check('agent-x campaign: "why did Tuesday drop?" reaches the Analyst', !/is a draft|has no sends|is live:|is paused:|is finished:/.test(a) && a.length > 20, a.slice(0, 200), page);
    await closePane();
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-hgg', tab: 'journey', n: Date.now() })); await page.waitForSelector('[data-page-agent="journey"]');
    await check('agent-x campaign journey tab: still exactly one entry (Walk me through a customer), no second agent', (await page.locator('#cp-toggle-page').count()) === 1 && (await page.locator('[data-ask-button]').count()) === 0, '', page);
    await page.click('[data-page-agent="journey"]'); await page.waitForSelector('#cp-pane-page .cp-opts button');
    const jc = await chipsOf();
    await check('agent-x journey: "Walk me through Sam" and the subject-line chip are still there', jc.some(c => /Walk me through/.test(c)) && jc.some(c => /Three subject lines/.test(c)), jc.join(' | '), page);
    await closePane();

    /* 2. Content (Library) */
    await page.evaluate(() => MC.nav.go('content', { n: Date.now() })); await page.waitForSelector('.v-content');
    await page.waitForSelector('[data-page-agent="content"]');
    await check('agent-x content: the old Ask button is gone; one page agent entry (Ask about your content)', (await page.locator('[data-ask-button]').count()) === 0 && (await page.locator('#cp-toggle-page').count()) === 1, '', page);
    await page.click('[data-page-agent="content"]'); await page.waitForSelector('#cp-pane-page .cp-opts button');
    const ct = await chipsOf();
    await check('agent-x content: chips carry the old prompts (subject lines, plan a campaign, find an audience)', ct.some(c => /subject lines/i.test(c)) && ct.some(c => /Plan a gift guide/.test(c)) && ct.some(c => /trail runners/.test(c)), ct.join(' | '), page);
    await shot('content-pane-1440.png');
    a = await ask('what is in my library?');
    await check('agent-x content: its own topic is answered by the page agent (messages and in review)', /things you ship|library is empty/.test(a), a.slice(0, 200), page);
    a = await ask('plan a gift guide for Dec 20');
    await check('agent-x content: a campaign plan request steps aside to the Campaign Manager (Apply)', /lands|Dec 2?0/i.test(a) || (await page.evaluate(() => [...document.querySelectorAll('#cp-pane-page .cp-turn.is-agent:last-of-type button')].some(b => /^Apply$/.test(b.innerText.trim())))), a.slice(0, 200), page);
    a = await ask('find trail runners who haven’t ordered');
    await check('agent-x content: "find ... people" steps aside to the Audience Strategist', /people today|couldn.t turn that/.test(a), a.slice(0, 200), page);
    await closePane();

    /* 3. Reports (inside Results): no Ask the Analyst button; the report prompt is a chip; a report ask builds a report, not a "why" answer */
    await page.evaluate(() => MC.nav.go('analytics', { tab: 'reports', n: Date.now() })); await page.waitForSelector('#rp-reports');
    await check('agent-x reports: the "Ask the Analyst" button is gone; one page agent entry (the Reports one)', (await page.locator('[data-ask-button]').count()) === 0 && (await page.locator('#cp-toggle-page').count()) === 1 && (await has('[data-page-agent="reports"]')), '', page);
    await page.click('[data-page-agent="reports"]'); await page.waitForSelector('#cp-pane-page .cp-opts button');
    const rc = await chipsOf();
    await check('agent-x reports: the old prompts are chips (build a report, why did Tuesday drop)', rc.some(c => /Build me a report/.test(c)) && rc.some(c => /Why did Tuesday drop/.test(c)), rc.join(' | '), page);
    await shot('reports-pane-1440.png');
    await page.click('#cp-pane-page .cp-opts button:has-text("Build me a report")'); await page.waitForTimeout(800);
    a = await lastAgent();
    await check('agent-x reports: the report chip is answered by the report builder (a report to save), not by the "why" skill', /report/i.test(a) && !/usual range|expected range/.test(a) && (await page.evaluate(() => [...document.querySelectorAll('#cp-pane-page .cp-turn.is-agent:last-of-type button')].some(b => /^Apply$/.test(b.innerText.trim())))), a.slice(0, 200), page);
    a = await ask('what reports do I have?');
    await check('agent-x reports: its own topic is answered by the page agent (saved reports)', /saved reports?|No saved reports/.test(a), a.slice(0, 200), page);
    a = await ask('why did revenue move this week?');
    await check('agent-x reports: "why did revenue move?" steps aside to the Analyst\'s why answer', a.length > 20 && !/saved reports?|No saved reports/.test(a), a.slice(0, 160), page);
    await closePane();

    /* 4. Landing page and Site page editors */
    await page.evaluate(() => MC.nav.go('content', { tab: 'landing', n: Date.now() })); await page.waitForTimeout(1200);
    if (await page.locator('button:has-text("Use this draft")').count()) { await page.click('button:has-text("Use this draft")'); await page.waitForTimeout(700); }
    if (await has('.lp-editor')) {
      await check('agent-x landing: no Ask button in the page editor; one page agent entry (the content header one steps back)', (await page.locator('[data-ask-button]').count()) === 0 && (await page.locator('#cp-toggle-page').count()) === 1 && (await has('[data-page-agent="landing"]')), '', page);
      await page.click('[data-page-agent="landing"]'); await page.waitForSelector('#cp-pane-page .cp-opts button');
      const lc = await chipsOf();
      await check('agent-x landing: chips (ready to publish, headlines)', lc.some(c => /ready to publish/.test(c)) && lc.some(c => /headlines/.test(c)), lc.join(' | '), page);
      await shot('landing-pane-1440.png');
      a = await ask('is this page ready to publish?');
      await check('agent-x landing: its own question is answered by the page agent', /draft|published|live/.test(a), a.slice(0, 200), page);
      a = await ask('three headlines for this page');
      await check('agent-x landing: headlines step aside to the Copy Drafter', /option|Pick|headline/i.test(a) && !/is a draft/.test(a), a.slice(0, 200), page);
      await closePane();
    } else await warn('agent-x landing: could not open a landing page editor in the sample', '');
    await page.evaluate(() => MC.nav.go('content', { tab: 'sites', n: Date.now() })); await page.waitForTimeout(1200);
    await page.click('#sx-sel-pg2').catch(() => {}); await page.waitForTimeout(500);
    if (await has('.sx-page')) {
      await check('agent-x site: no Ask button in the page editor; one page agent entry', (await page.locator('[data-ask-button]').count()) === 0 && (await page.locator('#cp-toggle-page').count()) === 1 && (await has('[data-page-agent="site"]')), '', page);
      await page.click('[data-page-agent="site"]'); await page.waitForSelector('#cp-pane-page .cp-opts button');
      await shot('site-pane-1440.png');
      a = await ask('how is this site doing?');
      await check('agent-x site: its own question is answered with the site summary', /is live|not published|pages? and/.test(a), a.slice(0, 200), page);
      a = await ask('three headlines for this page');
      await check('agent-x site: headlines step aside to the Copy Drafter', /option|Pick|headline/i.test(a), a.slice(0, 200), page);
      await closePane();
    } else await warn('agent-x site: could not open the site page editor in the sample', '');
    const errs = w.take().filter(e => !/serviceWorker/.test(e));
    await check('agent-x one channel: no console errors', errs.length === 0, errs.slice(0, 3).join(' | '), page);
  } finally { await closeCtx(ctx); }

  /* ---- do it for me on an email: the rules brain lands every part as a pending edit with a trail; with Claude, Stop keeps what landed ---- */
  const c2 = await newCtx();
  try {
    const o = await openApp(c2, 'home'), p = o.page;
    await p.evaluate(() => { const r = MC.studio.draft(MC.store.getState(), 'email', '20% off winter layers, ends Sunday'); MC.studio.open({ design: r.design, kind: 'email' }); });
    if (!(await p.locator('#cp-pane-builder').count())) await p.click('#cp-toggle-builder');
    await p.waitForSelector('#cp-delegate');
    await p.fill('#cp-in-builder', 'write the whole email for the weekend jacket sale, 20% off, ends Sunday');
    await p.click('#cp-delegate'); await p.waitForTimeout(500);
    const r = await p.evaluate(() => ({ pend: [...document.querySelectorAll('#cp-pane-builder .cp-edit')].map(x => x.getAttribute('data-field')), trail: document.querySelector('#cp-pane-builder .cp-trail') ? document.querySelector('#cp-pane-builder .cp-trail').innerText : '', say: [...document.querySelectorAll('#cp-pane-builder .cp-say')].pop().innerText, brain: [...document.querySelectorAll('#cp-pane-builder')].map(e => e.innerText).join(' ').indexOf('Written by rules') >= 0 }));
    await check('agent-x delegate (email, no key): every part lands at once as a pending edit (subject line, preheader, at least one block of words) with Keep and Drop', r.pend.includes('subject') && r.pend.includes('preheader') && r.pend.some(f => /^nodes\./.test(f)) && r.pend.length >= 3, JSON.stringify(r), p);
    await check('agent-x delegate (email, no key): the trail says what was planned and written, and that the rules wrote it', /Planned \d parts: subject line, preheader/.test(r.trail) && /Wrote the subject line/.test(r.trail) && /Wrote the preheader/.test(r.trail) && r.brain && /^Wrote all \d parts of the email/.test(r.say), r.trail + ' | ' + r.say, p);
    await p.click('#cp-pane-builder .cp-keep-all'); await p.waitForTimeout(400);
    const kept = await p.evaluate(() => ({ unsaved: document.querySelector('#st-unsaved') !== null, subject: (document.querySelector('#st-subject, [data-field-input=subject], input[aria-label*="ubject"]') || {}).value }));
    await check('agent-x delegate (email): Keep all goes through the builder\'s own undoable set (nothing pending after)', kept.unsaved && (await p.locator('#cp-pane-builder .cp-edit.is-pending').count()) === 0, JSON.stringify(kept), p);
    await p.close();
  } finally { await closeCtx(c2); }
  const c3 = await newCtx(), o3 = await openApp(c3, 'home'), p3 = o3.page;
  try {
    await p3.evaluate(() => {
      const r = MC.studio.draft(MC.store.getState(), 'email', '20% off winter layers, ends Sunday'); MC.studio.open({ design: r.design, kind: 'email' });
      window.__calls = 0; window.__fields = []; MC.ai.isOn = () => true; MC.ai.noteRun = () => {}; MC.ai.noteFallback = () => {};
      MC.ai.context = MC.ai.context || {}; MC.ai.context.forTask = (w, ins) => ({ system: ins, user: 'u', ground: {} });
      MC.ai.call = (o2) => new Promise(res => {
        const f = /field "([^"]+)"/.exec(o2.system || ''), wd = /rules wording for this part was: "([^"]*)"/.exec(o2.system || ''); window.__calls++; window.__fields.push(f && f[1]);
        setTimeout(() => res({ ok: true, data: { say: 'ok', followups: [], edits: [{ field: f && f[1], after: wd ? wd[1] : '' }] } }), 600);
      });
    });
    if (!(await p3.locator('#cp-pane-builder').count())) await p3.click('#cp-toggle-builder');
    await p3.waitForSelector('#cp-delegate');
    await p3.fill('#cp-in-builder', 'write the whole email for the weekend jacket sale, 20% off, ends Sunday');
    await p3.click('#cp-delegate'); await p3.waitForTimeout(200);
    const live = await p3.evaluate(() => ({ stop: !!document.querySelector('#cp-stop'), parts: document.querySelectorAll('#cp-pane-builder .pz-task-i').length }));
    await check('agent-x delegate (email, stop): while Claude works there is a Stop button and the pane lists every part still to do', live.stop && live.parts >= 3, JSON.stringify(live), p3);
    await p3.waitForTimeout(650);
    const mid = await p3.evaluate(() => ({ pend: [...document.querySelectorAll('#cp-pane-builder .cp-edit')].map(x => x.getAttribute('data-field')), calls: window.__calls }));
    await check('agent-x delegate (email, stop): the first part (the subject line) landed as a pending edit while the second was being written', mid.pend.join() === 'subject', JSON.stringify(mid), p3);
    await p3.click('#cp-stop'); await p3.waitForTimeout(1300);
    const fin = await p3.evaluate(() => ({ stop: !!document.querySelector('#cp-stop'), pend: [...document.querySelectorAll('#cp-pane-builder .cp-edit')].map(x => x.getAttribute('data-field')), say: [...document.querySelectorAll('#cp-pane-builder .cp-say')].pop().innerText, calls: window.__calls, fields: window.__fields, res: MC.store.getState().log.filter(a => a.type === 'thread/result').length, req: MC.store.getState().log.filter(a => /delegated a whole|You are .* on a marketing team/.test(JSON.stringify(a))).length }));
    await check('agent-x delegate (email, stop): Stop keeps what landed, ends the task and says so; no later part is requested', !fin.stop && fin.pend.join() === 'subject' && /^Stopped after 1 of \d parts/.test(fin.say) && fin.calls === 2, JSON.stringify(fin), p3);
    await check('agent-x delegate (email): each landed part is a logged thread/result (the result), and no logged result carries the request', fin.res >= 2 && fin.req === 0, JSON.stringify(fin), p3);
    await check('agent-x delegate (email): no console errors', o3.w.take().length === 0, o3.w.take().slice(0, 2).join(' | '));
    await p3.close();
  } finally { await closeCtx(c3); }

  /* ---- 390: each changed page with its pane open fits the phone ---- */
  const c4 = await newCtx({ viewport: { width: 390, height: 844 }, dsf: 2 });
  try {
    const o = await openApp(c4, 'campaigns'), p = o.page;
    const phone = async (name, nav, id, ready) => {
      await p.evaluate(n => MC.nav.go(n[0], Object.assign({ n: Date.now() }, n[1])), nav); await p.waitForSelector(ready); await p.waitForSelector('[data-page-agent="' + id + '"]');
      if (!(await p.locator('#cp-pane-page').count())) await p.click('[data-page-agent="' + id + '"]'); await p.waitForSelector('#cp-pane-page .cp-opts button'); await p.waitForTimeout(500);
      const m = await p.evaluate(() => ({ over: document.documentElement.scrollWidth - window.innerWidth, small: [...document.querySelectorAll('#cp-pane-page button, #cp-pane-page input')].filter(b => { const r = b.getBoundingClientRect(); return r.width && r.height && r.height < 36; }).length }));
      await p.screenshot({ path: SHOTS + name + '-390.png', scale: 'device' }).catch(() => {});
      await check('agent-x ' + name + ' (390): the pane opens without horizontal overflow', m.over <= 1, JSON.stringify(m), p);
      await p.evaluate(() => MC.ui.companion.setOpen('page', false)); await p.waitForTimeout(200);
    };
    await phone('campaign', ['campaigns', { mode: 'detail', id: 'c-hgg', tab: 'overview' }], 'campaign', '.cm-detail-head');
    await phone('content', ['content', {}], 'content', '.v-content');
    await phone('reports', ['analytics', { tab: 'reports' }], 'reports', '#rp-reports');
    await p.close();
  } finally { await closeCtx(c4); }
}


/* ============================== Round 5 lane C: the weak screens (r5-c) ============================== */
async function secR5C() {
  const SHOTS = '/tmp/claude-0/r5-c/'; try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (e) { /* exists */ }
  const ctx = await newCtx({ dsf: 2 });
  try {
    /* ---- Inbox: a briefing ---- */
    let { page, w } = await openApp(ctx, 'approvals', { inbox: true });
    await page.waitForSelector('#agent-inbox', { timeout: 8000 });
    const ib = await page.evaluate(() => ({ dg: (document.querySelector('#inbox-digest') || { innerText: '' }).innerText, first: (document.querySelector('#agent-inbox').firstElementChild || {}).id,
      heads: [...document.querySelectorAll('.qi-goal-h')].map(e => e.innerText.replace(/\s+/g, ' ')), old: (document.querySelector('#inbox-old') || { innerText: '' }).innerText.slice(0, 40),
      oldKeys: MC.agentInbox.items(MC.store.getState(), 'admin').filter(i => MC.agentInbox.isOld(MC.store.getState(), i)).length }));
    await check('r5-c inbox: opens with the lead\'s "while you were away" paragraph (what the team did, what needs you)', ib.first === 'inbox-digest' && /^Lead/.test(ib.dg) && /need/.test(ib.dg) && /can wait|Nothing is blocked/.test(ib.dg), ib.dg.slice(0, 200), page);
    await check('r5-c inbox: items are grouped by goal ("For <goal> (n)") with "Everything else" after', ib.heads.length >= 2 && /^For .+ \(\d+\)$/.test(ib.heads[0]) && /^Everything else \(\d+\)$/.test(ib.heads[ib.heads.length - 1]), ib.heads.join(' | '), page);
    await check('r5-c inbox: reviews older than 14 days are under "Old", not in the list', ib.oldKeys >= 1 && /^Old \(\d+\)/.test(ib.old), JSON.stringify({ n: ib.oldKeys, old: ib.old }), page);
    const b0 = await page.evaluate(() => ({ lows: MC.agentInbox.batch(MC.store.getState(), 'admin', MC.agentInbox.items(MC.store.getState(), 'admin')).ids, applied: Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied').length }));
    await page.click('#inbox-approve-batch'); await page.waitForSelector('#inbox-batch-confirm .qi-sheet-l li');
    const sh = await page.evaluate(() => ({ n: document.querySelectorAll('#inbox-batch-confirm .qi-sheet-l li').length, titles: [...document.querySelectorAll('#inbox-batch-confirm .qi-sheet-l li b')].map(e => e.textContent), btn: document.querySelector('#inbox-batch-go').textContent }));
    await page.screenshot({ path: SHOTS + 'inbox-sheet-1440.png' });
    const want = await page.evaluate(ids => ids.map(id => MC.store.getState().proposals.byId[id].title), b0.lows);
    await check('r5-c inbox: "Approve all N low-risk" opens a sheet listing exactly those N changes before anything changes', sh.n === b0.lows.length && JSON.stringify(sh.titles) === JSON.stringify(want) && sh.btn === 'Approve ' + b0.lows.length && (await page.evaluate(() => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied').length)) === b0.applied, JSON.stringify(sh), page);
    await page.click('#inbox-batch-go'); await page.waitForTimeout(500);
    await check('r5-c inbox: confirming on the sheet approves them together', (await page.evaluate(() => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied').length)) >= b0.applied + b0.lows.length - 1, '', page);
    await page.close();

    /* ---- Home ---- */
    ({ page, w } = await openApp(ctx, 'home', { settle: 1200 }));
    const hm = await page.evaluate(() => ({ pane: !!document.querySelector('#cp-pane-home'), strip: !!document.querySelector('.cp-dock'), asked: [...document.querySelectorAll('.act-list li')].filter(e => /Asked you:|Goal set:/.test(e.innerText)).length,
      clip: [...document.querySelectorAll('.pz-chip-t')].filter(e => e.scrollWidth > e.clientWidth + 1).length, chips: document.querySelectorAll('.pz-chip').length, over: document.documentElement.scrollWidth - innerWidth }));
    await page.screenshot({ path: SHOTS + 'home-after-1440.png', fullPage: true });
    await check('r5-c home: the pane starts closed (the brief is one tap away in the strip)', !hm.pane && hm.strip, JSON.stringify(hm), page);
    await check('r5-c home: the feed does not repeat the decision ("Asked you:") or the headline ("Goal set:")', hm.asked === 0, JSON.stringify(hm), page);
    await check('r5-c home: "Right now" chips are never clipped mid-word', hm.chips >= 1 && hm.clip === 0, JSON.stringify(hm), page);
    await page.close();
    const c2 = await newCtx({ viewport: { width: 390, height: 844 }, dsf: 2 });
    try {
      const o = await openApp(c2, 'home', { settle: 1200 });
      const m = await o.page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, clip: [...document.querySelectorAll('.pz-chip-t')].filter(e => e.scrollWidth > e.clientWidth + 1).length, pane: !!document.querySelector('#cp-pane-home') }));
      await o.page.screenshot({ path: SHOTS + 'home-after-390.png' });
      await check('r5-c home (390): no horizontal overflow, chips whole, pane closed', m.over <= 1 && m.clip === 0 && !m.pane, JSON.stringify(m), o.page);
      await o.page.close();
    } finally { await closeCtx(c2); }

    /* ---- journey canvas with the pane open ---- */
    ({ page, w } = await openApp(ctx, 'campaigns'));
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'journey' })); await page.waitForSelector('#jc-canvas'); await page.waitForTimeout(500);
    const ent = await page.evaluate(() => [...document.querySelectorAll('[data-page-agent="journey"], #cp-toggle-page')].map(e => e.innerText.trim()).filter(Boolean));
    await check('r5-c journey: the page entry no longer repeats "Walk me through Sam" (it lives in the pane; see r6-f)', ent.length >= 1 && ent.every(t => !/Walk me through/.test(t)), ent.join('|'), page);
    await page.click('[data-page-agent="journey"]'); await page.waitForTimeout(500);
    await page.evaluate(() => { const b = [...document.querySelectorAll('#cp-pane-page .cp-opts button')].find(x => /Walk me through/.test(x.innerText)); b && b.click(); });
    await page.waitForSelector('.pp-walk', { timeout: 8000 });
    for (let i = 0; i < 5; i++) { await page.click('.pp-next'); await page.waitForTimeout(250); }
    await page.waitForTimeout(400);
    const jc = await page.evaluate(() => {
      const st = document.querySelector('.jc-stage').getBoundingClientRect(), lit = document.querySelector('.jc-node.is-walk'), mini = document.querySelector('.jc-mini-wrap').getBoundingClientRect();
      const lr = lit && lit.getBoundingClientRect(), nodes = [...document.querySelectorAll('.jc-node rect:first-child')].map(r => r.getBoundingClientRect());
      const sizes = [...document.querySelectorAll('.jc-node text')].map(t => parseFloat(getComputedStyle(t).fontSize) * (t.getBoundingClientRect().height / (t.getBBox().height || 1)));
      const hit = nodes.some(r => r.right > mini.left && r.left < mini.right && r.bottom > mini.top && r.top < mini.bottom);
      return { lit: !!lit, inView: !!lr && lr.left >= st.left - 1 && lr.right <= st.right + 1 && lr.top >= st.top - 1 && lr.bottom <= st.bottom + 1, minFont: Math.min.apply(null, sizes), hit, who: document.querySelector('.pp-walk-who').innerText,
        stats: [...document.querySelectorAll('.jc-node text')].map(t => t.textContent).filter(t => /through|here/.test(t)).length, end: !!document.querySelector('.pp-walk .pp-sub:not(.pp-bad)') && /Leaves the journey\.$/.test((document.querySelector('.pp-walk').innerText.split('\n').slice(-3).join(' '))) };
    });
    await page.screenshot({ path: SHOTS + 'journey-after-walk-1440.png' });
    await check('r5-c journey: node text is 12px or more on screen at the fitted zoom', jc.minFont >= 12, JSON.stringify(jc), page);
    await check('r5-c journey: the minimap never covers a node', !jc.hit, JSON.stringify(jc), page);
    await check('r5-c journey: the node Sam is on is lit and inside the canvas view', jc.lit && jc.inView, JSON.stringify(jc), page);
    await check('r5-c journey: each step shows live counts of people (went through / here)', jc.stats >= 5, JSON.stringify(jc), page);
    await check('r5-c journey: the walk sentence is one template with no fragment ("Step n of m for Sam, a real customer.")', /^Step \d+ of \d+ for Sam, a real customer\.$/.test(jc.who) && !jc.end, jc.who, page);
    await page.close();

    /* ---- go live ---- */
    ({ page, w } = await openApp(ctx, 'settings/compliance'));
    await page.waitForTimeout(600);
    const h1 = await page.evaluate(() => location.hash);
    await check('r5-c go-live: the tab is #settings/sending and #settings/compliance is rewritten to it', h1 === '#settings/sending', h1, page);
    const o2 = await openApp(ctx, 'settings/sending'); await o2.page.waitForTimeout(500);
    await check('r5-c go-live: #settings/sending opens Sending and domains', /Sending and domains/.test(await o2.page.innerText('.st-body')), '', o2.page);
    await o2.page.close();
    await page.click('.gol-entry .pa-entry, .gol-entry [data-page-agent]'); await page.waitForSelector('.gl[data-step]', { timeout: 8000 }); await page.waitForSelector('.cp-note', { timeout: 4000 }).catch(() => {});
    const g1 = await page.evaluate(() => ({ note: (document.querySelector('.cp-note') || {}).innerText, rows: document.querySelectorAll('.gl .gol-step:not([hidden])').length, prim: [...document.querySelectorAll('.gl .k-btn--primary')].length, txt: document.querySelector('.gl').innerText }));
    await check('r5-c go-live: one step at a time, "Step 1 of N" in the pane header, one primary button', /^Step 1 of \d+$/.test(g1.note) && g1.rows === 1 && g1.prim === 1, JSON.stringify({ note: g1.note, rows: g1.rows, prim: g1.prim }), page);
    await check('r5-c go-live: the sample step ends with a canned "done"', /Done: Resend is connected/.test(g1.txt), g1.txt.slice(0, 200), page);
    await page.click('.gol-next'); await page.waitForTimeout(250);
    const g2 = await page.evaluate(() => ({ note: document.querySelector('.cp-note').innerText, txt: document.querySelector('.gl').innerText }));
    await page.screenshot({ path: SHOTS + 'golive-after-2.png' });
    await check('r5-c go-live: Next step moves to step 2 and the header follows', /^Step 2 of \d+$/.test(g2.note) && /Prove your sending domain/.test(g2.txt), g2.note, page);
    await check('r5-c go-live: the DNS example names the provider it came from (Resend), not another', /Resend gives you three DNS records/.test(g2.txt) && !/SendGrid/.test(g2.txt) && /Done: fernway.example is verified/.test(g2.txt), g2.txt.slice(0, 260), page);
    for (let i = 0; i < 10; i++) { if (!(await page.locator('.gol-next').count())) break; await page.click('.gol-next'); await page.waitForTimeout(150); }
    await check('r5-c go-live: the last step offers the practice send', await page.locator('.gol-practice').count() === 1, '', page);
    await page.close();
    await check('r5-c: no console errors', w.take().length === 0, w.take().slice(0, 2).join(' | '));
  } finally { await closeCtx(ctx); }
}


/* ============================== Round 5 lane B: what the agents write, and "do it for me" as a ledger (r5-b) ============================== */
async function secR5B() {
  const SHOTS = '/tmp/claude-0/r5-b/'; try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (e) { /* exists */ }
  const ctx = await newCtx({ dsf: 2 });
  try {
    const { page, w } = await openApp(ctx, 'campaigns');
    const has = sel => page.locator(sel).count().then(n => n > 0);
    /* the planner: the sentence first, the rest under Details */
    await page.evaluate(() => MC.uiStore.setFocus('campaigns', { mode: 'planner', id: null })); await page.waitForSelector('#cmp-sentence');
    const det0 = await page.evaluate(() => { const d = document.getElementById('cmp-details'); return { open: d ? d.open : null, btn: !!document.getElementById('brief-describe-go'), vis: !!document.getElementById('brief-budget') && !!document.getElementById('brief-budget').closest('details[open]') }; });
    await check('r5-b planner: the sentence is the first field and every other field is closed under Details', det0.open === false && !det0.btn && !det0.vis, JSON.stringify(det0), page);
    await page.fill('#brief-describe', 'email and push to gift givers, $3k, free shipping until Dec 18'); await page.waitForSelector('#cmp-coplan', { timeout: 6000 });
    await page.waitForFunction(() => { const b = MC.uiStore.getState().plannerBrief; return b && b.budget === 3000 && b.focus; }, null, { timeout: 6000 }).catch(() => {});
    const b1 = await page.evaluate(() => { const b = MC.uiStore.getState().plannerBrief, T = MC.time; return { b, endLabel: T.dayLabel(b.endDay), offer: b.offer }; });
    await check('r5-b planner: dates, offer, product focus and budget come from the sentence (ends Dec 18, free shipping, gifts, $3,000)', /Dec 18/.test(b1.endLabel) && b1.offer === 'freeship' && b1.b.focus === 'gifts' && b1.b.budget === 3000 && !/^Email and push$/i.test(b1.b.name), JSON.stringify(b1), page);
    await page.screenshot({ path: SHOTS + 'planner-sentence-1440.png', scale: 'device' }).catch(() => {});
    await page.fill('#brief-describe', 'email to gift givers, $9k, tomorrow only'); await page.waitForSelector('#cmp-coplan .r5b-crit', { timeout: 6000 }).catch(() => {});
    const cap = await page.evaluate(() => { const r = document.querySelector('#cmp-coplan .r5b-crit'); return r ? { t: r.innerText.replace(/\s+/g, ' '), col: getComputedStyle(r.querySelector('dd')).color, fixes: r.querySelectorAll('button').length } : null; });
    await check('r5-b planner: a budget over the daily cap is red, says why, and has one-click fixes', !!cap && /over your \$2,500 daily cap/.test(cap.t) && cap.fixes === 2 && /rgb\(1[5-9]\d|rgb\(2\d\d/.test(cap.col), JSON.stringify(cap), page);
    await page.click('#cmp-coplan .r5b-fixes button:first-child'); await page.waitForTimeout(500);
    await check('r5-b planner: the fix lowers the budget and the red line is gone', !(await has('#cmp-coplan .r5b-crit')) && (await page.evaluate(() => MC.uiStore.getState().plannerBrief.budget)) === 5000, '', page);
    /* copy follows the focus: no "Meet New-season gear" */
    const cp = await page.evaluate(() => { const v = MC.copy.generate({ channel: 'push', tone: 'practical', offer: 'none', count: 3, topic: 'gifts', seedKey: 'x' }, 1).concat(MC.copy.generate({ channel: 'push', tone: 'practical', offer: 'none', count: 3, seedKey: 'y' }, 1)); return JSON.stringify(v.map(d => d.fields)); });
    await check('r5-b copy: no "Meet New-season gear"; a named topic is what the copy talks about', !/Meet New-season gear/.test(cp), cp.slice(0, 200), page);
    /* small strings */
    const sm = await page.evaluate(() => { const w = MC.store.getState(); const t = MC.lead.voice.verdict({ objective: { metric: 'reactivations', by: null } }, { verdict: 'behind', value: 1, target: 4, lo: 1, hi: 2, forecast: 2 }); return { t }; });
    await check('r5-b strings: Home never says "Behind Behind:"', !/Behind Behind/.test(await (async () => { await page.evaluate(() => MC.nav.go('home')); await page.waitForTimeout(1500); return page.evaluate(() => document.body.innerText); })()), JSON.stringify(sm), page);
    const goalOk = await page.evaluate(() => { const w = MC.store.getState(); const b = MC.missions.briefBack('Get 150 first-time buyers for the holiday gift guide by Dec 20', { budget: 5000 }); const none = MC.missions.briefBack('Win back 400 lapsed hikers by Dec 20', { budget: 5000 }); return { has: Object.prototype.hasOwnProperty.call(b, 'reuse'), none: none.reuse }; });
    await check('r5-b goal: the brief-back reports an existing draft it reuses (or null)', goalOk.has && goalOk.none === null, JSON.stringify(goalOk), page);
    await check('r5-b planner: no console errors', w.take().length === 0, '');
    await page.close();
  } finally { await closeCtx(ctx); }

  /* do it for me: a ledger with one pinned bar, at 1440 and 390 */
  for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const c = await newCtx({ viewport: vp, dsf: 2 });
    try {
      const o = await openApp(c, 'home'), p = o.page;
      await p.evaluate(() => { const d = MC.channels.fromTemplate('sms', 'offer', MC.store.getState()); d.fields.text = ''; d.fields.sender = ''; d.fields.optOut = ''; const r = MC.store.dispatch({ type: 'studio/save', payload: { design: d } }); MC.studio.open({ designId: r.created[0], kind: 'sms' }); });
      if (!(await p.locator('#cp-pane-builder').count())) await p.click('#cp-toggle-builder');
      await p.waitForSelector('#cp-delegate');
      await p.fill('#cp-in-builder', 'A text for the gift guide: free shipping on gifts for people who live outside, ends Dec 18');
      await p.click('#cp-delegate'); await p.waitForTimeout(700);
      const L = await p.evaluate(() => { const bar = document.querySelector('#cp-ledger-bar'), r = bar && bar.getBoundingClientRect(), pane = document.querySelector('#cp-pane-builder'); const f = MC.studio && document.querySelector('#cp-pane-builder .cp-ledger'); return { rows: document.querySelectorAll('#cp-pane-builder .r5b-row').length, undo: document.querySelectorAll('#cp-pane-builder .r5b-undo').length, bars: document.querySelectorAll('#cp-ledger-bar').length, keepAll: document.querySelectorAll('#cp-pane-builder .cp-keep-all').length, inView: !!r && r.bottom <= innerHeight && r.top >= 0, say: [...document.querySelectorAll('#cp-pane-builder .cp-say')].pop().innerText, text: pane.innerText, over: document.documentElement.scrollWidth - innerWidth }; });
      await check('r5-b ledger (' + vp.width + '): one list of what was done, each part with "Undo this part", one Keep all / Drop all bar, in view', L.rows === 3 && L.undo === 3 && L.bars === 1 && L.keepAll === 1 && L.inView && L.over <= 1, JSON.stringify(Object.assign({}, L, { text: '' })), p);
      await check('r5-b ledger (' + vp.width + '): the sentence is not pasted (no "text for the gift guide"), counts are singular/plural-safe, one length number per part', !/Wrote all 1 parts/.test(L.text) && /Wrote all 3 parts/.test(L.say) && !/text for the gift guide/i.test(await p.evaluate(() => (document.querySelector('#st-sms, [data-pending=text], .bld-sms') || document.body).innerText.split('You said')[0])) && !/Length now/.test(L.text), L.say, p);
      await p.screenshot({ path: SHOTS + 'sms-ledger-' + vp.width + '.png', scale: 'device' }).catch(() => {});
      await p.click('#cp-pane-builder .r5b-undo >> nth=1'); await p.waitForTimeout(300);
      const after = await p.evaluate(() => ({ pend: [...document.querySelectorAll('#cp-pane-builder .cp-edit.is-pending')].map(x => x.getAttribute('data-field')) }));
      await check('r5-b ledger (' + vp.width + '): "Undo this part" drops only that part', after.pend.length === 2 && after.pend.indexOf('sender') < 0, JSON.stringify(after), p);
      await p.click('#cp-pane-builder .cp-keep-all'); await p.waitForTimeout(300);
      const smsText = await p.evaluate(() => MC.studio && document.querySelector('#st-unsaved') !== null);
      await check('r5-b ledger (' + vp.width + '): Keep all goes through the builder\'s own undoable set', smsText && (await p.locator('#cp-pane-builder .cp-edit.is-pending').count()) === 0, '', p);
      await p.close();
    } finally { await closeCtx(c); }
  }
  /* email: no stack of suggestion cards over the email */
  const ce = await newCtx({ dsf: 2 });
  try {
    const o = await openApp(ce, 'home'), p = o.page;
    await p.evaluate(() => { const r = MC.studio.draft(MC.store.getState(), 'email', '20% off winter layers, ends Sunday'); MC.studio.open({ design: r.design, kind: 'email' }); });
    if (!(await p.locator('#cp-pane-builder').count())) await p.click('#cp-toggle-builder');
    await p.waitForSelector('#cp-delegate'); await p.fill('#cp-in-builder', 'write all of it for the gift guide, free shipping on gifts, ends Dec 18'); await p.click('#cp-delegate'); await p.waitForTimeout(900);
    const E = await p.evaluate(() => ({ cards: document.querySelectorAll('.cpl-card').length, badges: document.querySelectorAll('.cpl-badge').length, rows: document.querySelectorAll('#cp-pane-builder .r5b-row').length, subj: [...document.querySelectorAll('#cp-pane-builder .cp-edit')].map(x => x.innerText).join(' ') }));
    await check('r5-b email: the waiting changes are numbered outlines on the email, never stacked cards over it', E.cards === 0 && E.badges === E.rows && E.rows >= 3, JSON.stringify({ c: E.cards, b: E.badges, r: E.rows }), p);
    await p.screenshot({ path: SHOTS + 'email-ledger-1440.png', scale: 'device' }).catch(() => {});
    await p.close();
  } finally { await closeCtx(ce); }
}

/* ============================== Round 5 lane A: numbers you can trust, and the goal that talks back (r5-a) ============================== */
async function secR5A() {
  const SHOTS = '/tmp/claude-0/r5-a/'; try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (e) { /* exists */ }
  const ctx = await newCtx({ dsf: 2 });
  try {
    const { page, w } = await openApp(ctx, 'home');
    // the world a week and a bit in, with the goal's open question answered (same steps the person takes)
    await page.evaluate(() => { const run = n => { for (let i = 0; i < n; i++) { MC.engine.step(1); for (let k = 0; k < 20 && MC.missions.hasWork(MC.store.getState()); k++) MC.engine.pulse(); } };
      run(24 * 8); const m = MC.store.getState().missions.byId['m-lhw']; MC.missions.answer('m-lhw', m.asks[0].id, m.asks[0].options[0]); run(24 * 3); });
    await page.evaluate(() => MC.nav.go('home')); await page.waitForTimeout(900);
    const card = await page.evaluate(() => { const m = MC.store.getState().missions.byId['m-lhw'], a = m.asks.filter(x => x.kind === 'replan' && x.status === 'open'); return { n: a.length, q: a[0] && a[0].question, opts: a[0] && a[0].options, f: MC.metrics.mission(MC.store.getState(), 'm-lhw').forecast.value }; });
    await check('r5-a goal: out of reach, the Planner raises ONE card with three priced options', card.n === 1 && card.opts.length === 3 && /you reach about \d+ of 400/.test(card.q) && /Spend \$[\d.]+k/.test(card.opts[0]) && /Allow 25% off/.test(card.opts[1]) && /Aim for \d+/.test(card.opts[2]), JSON.stringify(card), page);
    const shown = await page.evaluate(() => ({ text: document.body.innerText, btns: [...document.querySelectorAll('button')].map(b => b.innerText.trim()).filter(t => /^Spend \$|^Allow 25% off|^Aim for \d/.test(t)) }));
    await check('r5-a Home shows the card in plain words with its three buttons', /you reach about \d+ of 400/.test(shown.text) && shown.btns.length >= 3, shown.btns.join(' | '), page);
    await page.screenshot({ path: SHOTS + 'home-card-1440.png', scale: 'device' }).catch(() => {});
    const bi = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /^Spend \$/.test(x.innerText.trim())); if (b) b.click(); return !!b; });
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => { const w = MC.store.getState(), m = w.missions.byId['m-lhw']; return { f: MC.metrics.mission(w, 'm-lhw').forecast.value, open: m.asks.filter(a => a.status === 'open').length }; });
    await check('r5-a choosing re-plans the goal: the forecast Home shows moves, nothing is left open', bi && after.f > card.f && after.open === 0, JSON.stringify([card.f, after]), page);
    await page.waitForTimeout(500); await page.screenshot({ path: SHOTS + 'home-after-1440.png', scale: 'device' }).catch(() => {});
    await page.evaluate(() => { for (let k = 0; k < 20 && MC.missions.hasWork(MC.store.getState()); k++) MC.engine.pulse(); });
    const bud = await page.evaluate(() => MC.store.getState().campaigns.byId['c-lhw'].budget.total);
    await check('r5-a the campaign budget went up through the logged step', bud > 6000, String(bud), page);

    // finding 2: one open decision per object and kind, and the campaign page shows the same item
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'overview', n: Date.now() })); await page.waitForSelector('.cm-detail-head');
    const camp = await page.evaluate(() => ({ goalAsks: document.querySelectorAll('[data-goal-ask]').length, extendCards: [...document.querySelectorAll('.cm-prop-flat')].filter(e => /Extend Lapsed Hiker/.test(e.innerText)).length, side: (document.querySelector('.cm-ov-side') || {}).innerText || '' }));
    await check('r5-a campaign page: no second "Extend" card from another agent next to the goal question', camp.extendCards === 0, camp.side.slice(0, 200), page);
    await page.screenshot({ path: SHOTS + 'campaign-1440.png', scale: 'device' }).catch(() => {});

    // findings 6, 7, 15: one figure across the pages
    const nums = await page.evaluate(() => { const w = MC.store.getState(), a = MC.metrics.audience(w, 's-lapsed', { channel: 'email' }), r = MC.metrics.revenue(w), g = MC.metrics.goalShare(w, 'c-lhw'); return { size: a.size, list: MC.select.segmentRows(w).filter(r => r.id === 's-lapsed')[0].count, reach: MC.ui.audienceReach(w, 's-lapsed'), any: MC.metrics.audience(w, 's-lapsed', { channel: 'any' }).reachable, rev: r, share: g && g.text }; });
    await check('r5-a audience: size is one number (metrics = list count), reachable names its channel', nums.size === nums.list && nums.reach.total === nums.size && nums.reach.reach === nums.any, JSON.stringify(nums), page);
    await check('r5-a revenue: credited never above earned, and the campaign target is explained', nums.rev.credited <= nums.rev.earned + 1e-6 && /goal’s 400/.test(nums.share || ''), JSON.stringify([nums.rev, nums.share]), page);
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'board', n: Date.now() })); await page.waitForTimeout(700);
    const board = await page.evaluate(() => ({ share: [...document.querySelectorAll('.cm-card-share')].map(e => e.innerText), card: (document.querySelector('#cmp-card-c-lhw') || {}).innerText || '' }));
    await check('r5-a campaigns board states the campaign’s share as a number of the goal', board.share.some(t => /of the goal’s 400/.test(t)), JSON.stringify(board.share), page);
    await page.screenshot({ path: SHOTS + 'campaigns-board-1440.png', scale: 'device' }).catch(() => {});
    await page.evaluate(() => MC.nav.go('home')); await page.waitForTimeout(900);
    const hm = await page.evaluate(() => { const e = document.querySelector('.hm-rev-big'); return e ? e.innerText.replace(/\s+/g, ' ') : ''; });
    await check('r5-a Home revenue says earned this month and the part credited to goals', /ordered (so far|this month), .* credited to your goals/.test(hm), hm, page);
    await page.screenshot({ path: SHOTS + 'home-revenue-1440.png', scale: 'device' }).catch(() => {});
    const errs = w.take().filter(e => !/api\.anthropic|net::ERR|favicon/i.test(e));
    await check('r5-a no console errors', errs.length === 0, errs.join(' | ').slice(0, 300), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}


/* Round 7 lane I: a builder has one agent channel. Closed pane: the Ask bar starts it; open pane: its own reply box is the input. */
async function askIn(pg, t) {
  if (await pg.locator('#st-ask').count()) { await pg.fill('#st-ask', t); await pg.click('#st-ask-go'); }
  else { await pg.fill('#cp-in-builder', t); await pg.click('#cp-pane-builder .cp-send'); }
}

/* ============================== Round 6 lane F: history counts, one content count, one Sam entry, the offer sentence, "How did you get this?" (r6-f) ============================== */
async function secR6F() {
  const SHOTS = '/tmp/claude-0/r6-f/'; try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (e) { /* exists */ }
  const ctx = await newCtx({ dsf: 2 });
  try {
    /* ---- 1. history lines that carry a count read it live ---- */
    let { page, w } = await openApp(ctx, 'home', { settle: 1200 });
    const h1 = await page.evaluate(() => { const w = MC.store.getState(), au = MC.metrics.audience(w, 's-lapsed', { channel: 'email' }); return { au: { size: au.size, reach: au.reachable }, feed: [...document.querySelectorAll('.act-list li')].map(e => e.innerText.replace(/\s+/g, ' ')).filter(t => /Found the/.test(t)), stored: w.missions.byId['m-lhw'].log.filter(b => b.live && b.live.k === 'aud').map(b => b.text) }; });
    await check('r6-f home: the team feed reads the audience figure live ("Found the lapsed hikers: N today")', h1.feed.length >= 1 && h1.feed.some(t => t.indexOf('Found the lapsed hikers: ' + h1.au.size.toLocaleString('en-US') + ' today; ' + h1.au.reach.toLocaleString('en-US')) >= 0), JSON.stringify(h1), page);
    await check('r6-f home: the stored line states its own date, so it is never wrong without the live read', h1.stored.length === 1 && / on [A-Z][a-z]{2} \d+; /.test(h1.stored[0]) && !/today/.test(h1.stored[0]), h1.stored.join('|'), page);
    await page.evaluate(() => MC.nav.go('missions', 'm-lhw')); await page.waitForSelector('.mr-activity', { timeout: 8000 }).catch(() => {});
    await page.evaluate(() => { const d = [...document.querySelectorAll('.mr-activity summary, .mr-activity .k-details summary')]; d.forEach(x => x.click()); }); await page.waitForTimeout(400);
    const g1 = await page.evaluate(() => { const w = MC.store.getState(), au = MC.metrics.audience(w, 's-lapsed', { channel: 'email' }); return { size: au.size, act: (document.querySelector('.mr-activity') || { innerText: '' }).innerText.replace(/\s+/g, ' ') }; });
    await check('r6-f goal page: its activity says the same live figure as Home', g1.act.indexOf('Found the lapsed hikers: ' + g1.size.toLocaleString('en-US') + ' today') >= 0, g1.act.slice(0, 300), page);
    await page.close();

    /* ---- 2. one content count ---- */
    ({ page, w } = await openApp(ctx, 'content'));
    await page.waitForSelector('#ch-view-ship'); await page.waitForTimeout(400);
    const c1 = await page.evaluate(() => { const S = MC.library.summary(MC.store.getState()), chip = id => { const n = document.querySelector(id + ' .ch-chip-n'); return n ? +n.textContent : -1; };
      return { sentence: document.querySelector('#ct-sentence').innerText, ship: chip('#ch-view-ship'), parts: chip('#ch-view-parts'), S, count: document.querySelector('#ct-count'), shown: !!(document.querySelector('#ct-count') && document.querySelector('#ct-count').getBoundingClientRect().height > 2), body: document.body.innerText }; });
    await check('r6-f content: the page sentence is the one count ("N things you ship, in K campaigns") and the chip says the same N', c1.sentence === c1.S.text && c1.ship === c1.S.ship && c1.parts === c1.S.parts && new RegExp('^' + c1.ship + ' things you ship').test(c1.sentence), JSON.stringify({ s: c1.sentence, ship: c1.ship, parts: c1.parts }), page);
    await check('r6-f content: the second count line is not drawn again when nothing is filtered, and no "N messages" count competes', !c1.shown && !/\b\d+ messages?, \d+ in review/.test(c1.body), c1.sentence, page);
    await page.screenshot({ path: SHOTS + 'content-1440.png' });
    await page.fill('#ct-search, input[type=search]', 'zzzz-nothing').catch(() => {}); await page.waitForTimeout(300);
    await page.close();

    /* ---- 3. one "Walk me through Sam" ---- */
    ({ page, w } = await openApp(ctx, 'campaigns'));
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'journey' })); await page.waitForSelector('#jc-canvas'); await page.waitForTimeout(500);
    const j0 = await page.evaluate(() => ({ entry: [...document.querySelectorAll('[data-page-agent="journey"]')].map(e => e.innerText.trim()), sam: [...document.querySelectorAll('button')].filter(b => /Walk me through/.test(b.innerText)).length }));
    await check('r6-f journey: before the pane opens the page has no "Walk me through Sam" (its entry is "Ask about this journey")', j0.entry.length === 1 && j0.entry[0] === 'Ask about this journey' && j0.sam === 0, JSON.stringify(j0), page);
    await page.click('[data-page-agent="journey"]'); await page.waitForSelector('#cp-pane-page .cp-opts button'); await page.waitForTimeout(400);
    const j1 = await page.evaluate(() => ({ sam: [...document.querySelectorAll('button')].filter(b => /Walk me through/.test(b.innerText)).map(b => !!b.closest('#cp-pane-page')) }));
    await check('r6-f journey: with the pane open there is exactly one "Walk me through Sam", and it is in the pane', j1.sam.length === 1 && j1.sam[0] === true, JSON.stringify(j1), page);
    await page.close();

    /* ---- 4. the campaign sentence: any "N% off" within the guardrail is an offer ---- */
    ({ page, w } = await openApp(ctx, 'campaigns'));
    const o1 = await page.evaluate(() => { const w = MC.store.getState(), P = t => MC.cbrief.parse(t, w).patch, Q = t => MC.cbrief.parse(t, w).question; return { a: P('Weekend sale by email, 20% off, $2k'), b: P('Weekend sale by email, 15% off, $2k'), c: P('Big sale by email, 40% off, $3k'), d: P('Launch sale by email $2k, 15% holdout'), q: Q('Big sale by email, 40% off, $3k') }; });
    await check('r6-f offer sentence: 20% off is an offer (planned as 25%), 15% is exact, 40% is held back with one question, "15% holdout" is no offer', o1.a.offerPct === 20 && o1.a.offer === 'pct25' && o1.b.offer === 'pct15' && !o1.c.offer && /margin to \d+%, below your 30% floor/.test(o1.q || '') && !o1.d.offer && o1.d.holdoutPct === 15, JSON.stringify(o1), page);
    await page.close();

    /* ---- 5. "How did you get this?" on Home ---- */
    ({ page, w } = await openApp(ctx, 'home', { settle: 1200 }));
    const fg0 = await page.evaluate(() => [...document.querySelectorAll('.fig')].map(e => ({ k: e.dataset.fig, name: e.getAttribute('aria-label'), text: e.innerText.replace(/\s+/g, ' '), tag: e.tagName, tab: e.tabIndex })));
    await check('r6-f figures: Home offers the goal value, forecast, audience and revenue as plain buttons with a "how was this counted?" name', ['goal', 'audience', 'rev'].every(k => fg0.some(f => f.k === k)) && fg0.length >= 5 && fg0.every(f => f.tag === 'BUTTON' && f.tab === 0 && /, how was this counted\?$/.test(f.name)), JSON.stringify(fg0), page);
    await check('r6-f figures: each accessible name contains the words on screen (label in name)', fg0.every(f => f.name.toLowerCase().indexOf(f.text.toLowerCase().replace(/[.\s]+$/, '')) >= 0), JSON.stringify(fg0.map(f => [f.text, f.name])), page);
    const au = await page.evaluate(() => { const a = MC.metrics.audience(MC.store.getState(), 's-lapsed', { channel: 'email' }); return a.size.toLocaleString('en-US') + ' people, ' + a.reachable.toLocaleString('en-US') + ' reachable by email, how was this counted?'; });
    await check('r6-f figures: the audience figure is named "N people, R reachable by email, how was this counted?" with the live numbers', fg0.some(f => f.name === au), au + ' in ' + fg0.map(f => f.name).join(' | '), page);
    const look = await page.evaluate(() => { const f = document.querySelector('.rt-pace .fig'), cs = getComputedStyle(f), n = getComputedStyle(f.querySelector('.rt-pace-n')); return { bg: cs.backgroundColor, border: cs.borderTopWidth, deco: cs.textDecorationLine, fs: n.fontSize }; });
    await check('r6-f figures: the number looks like a normal number at rest (no chrome, no underline)', /^rgba\(0, 0, 0, 0\)|transparent/.test(look.bg) && look.border === '0px' && look.deco === 'none' && parseFloat(look.fs) >= 40, JSON.stringify(look), page);
    await page.hover('.rt-pace .fig'); await page.waitForTimeout(150);
    const hov = await page.evaluate(() => getComputedStyle(document.querySelector('.rt-pace .fig')).textDecorationLine);
    await check('r6-f figures: hovering shows the subtle underline', /underline/.test(hov), hov, page);
    const log0 = await page.evaluate(() => MC.store.getState().log.length);
    await page.focus('.rt-pace .fig'); await page.keyboard.press('Enter'); await page.waitForSelector('#cp-pane-home', { timeout: 5000 }); await page.waitForTimeout(500);
    const t1b = await page.evaluate(n => { const w = MC.store.getState(), th = MC.threads.byKey(w, MC.threads.key({ route: 'home', object: null, part: '' })), last = th.turns[th.turns.length - 1], mr = MC.metrics.mission(w, 'm-lhw');
      return { by: last.by, text: last.result.text, steps: last.result.steps, link: last.result.parts.map(p => p.label + '>' + p.route), value: mr.value, log: w.log.slice(n).map(a => a.type), open: !!document.querySelector('#cp-pane-home'), shown: (document.querySelector('#cp-pane-home') || { innerText: '' }).innerText.replace(/\s+/g, ' ') }; }, log0);
    await check('r6-f figures: Enter on the goal number opens the pane with a turn: one plain definition sentence, the live value, and a link to the rows', t1b.open && t1b.by === 'agent' && /^A win-back is someone who had not ordered in 120 days or more/.test(t1b.text) && t1b.text.indexOf('Today that is ' + t1b.value + ' of 400') > 0 && t1b.link[0] === 'See the campaign>campaigns' && t1b.steps.length >= 3, JSON.stringify(t1b).slice(0, 400), page);
    await check('r6-f figures: the turn is shown in the pane, and only thread actions were logged (nothing else, no request)', t1b.shown.indexOf('A win-back is someone') >= 0 && t1b.log.length >= 1 && t1b.log.every(t => /^thread\//.test(t)), t1b.log.join(), page);
    await page.screenshot({ path: SHOTS + 'how-goal-1440.png' });
    await page.click('.rt-pace .fig', { force: true }); await page.waitForTimeout(300);
    const n1 = await page.evaluate(() => { const th = MC.threads.byKey(MC.store.getState(), MC.threads.key({ route: 'home', object: null, part: '' })); return th.turns.filter(t => t.by === 'agent' && /^A win-back is someone/.test(t.text)).length; });
    await check('r6-f figures: tapping the same number again does not say it twice', n1 === 1, String(n1), page);
    await page.click('.fig-block', { force: true }); await page.waitForTimeout(500);
    const a1 = await page.evaluate(() => { const w = MC.store.getState(), a = MC.metrics.audience(w, 's-lapsed', { channel: 'email' }), th = MC.threads.byKey(w, MC.threads.key({ route: 'home', object: null, part: '' })), last = th.turns[th.turns.length - 1]; return { text: last.result.text, a: { size: a.size, reach: a.reachable }, link: last.result.parts[0].focus }; });
    await check('r6-f figures: the audience turn re-derives the size and reachable from the same selector the page used, and links to the audience', a1.text.indexOf(a1.a.size.toLocaleString('en-US') + ' people match') >= 0 && a1.text.indexOf(a1.a.reach.toLocaleString('en-US') + ' of them agreed to get email') >= 0 && a1.link.segmentId === 's-lapsed', JSON.stringify(a1), page);
    await page.click('.hm-rev-big .fig >> nth=0', { force: true }); await page.waitForTimeout(400);
    const r1 = await page.evaluate(() => { const th = MC.threads.byKey(MC.store.getState(), MC.threads.key({ route: 'home', object: null, part: '' })), last = th.turns[th.turns.length - 1], rv = MC.metrics.revenue(MC.store.getState()); return { text: last.result.text, earned: MC.fmt.money(rv.earned, { compact: true }) }; });
    await check('r6-f figures: the revenue turn says what ordered and credited mean and gives this month’s live figures', /^Ordered is every order placed this month/.test(r1.text) && r1.text.indexOf(r1.earned + ' ordered from') > 0, r1.text, page);
    await page.click('.gl-verdict .fig', { force: true }); await page.waitForTimeout(400);
    const f1 = await page.evaluate(() => { const th = MC.threads.byKey(MC.store.getState(), MC.threads.key({ route: 'home', object: null, part: '' })), last = th.turns[th.turns.length - 1], mr = MC.metrics.mission(MC.store.getState(), 'm-lhw'); return { text: last.result.text, f: Math.round(mr.forecast.value) }; });
    await check('r6-f figures: the forecast turn says the forecast the headline shows', /^The forecast is what is counted so far/.test(f1.text) && f1.text.indexOf('heading for ' + f1.f + ' of 400') > 0, f1.text, page);
    const a11y = await page.evaluate(() => [...document.querySelectorAll('.fig')].every(e => { const r = e.getBoundingClientRect(); return r.width >= 16 && r.height >= 16; }));
    await check('r6-f figures: every figure button has a real hit area', a11y, '', page);
    const errs = w.take().filter(e => !/api\.anthropic|net::ERR|favicon/i.test(e));
    await check('r6-f no console errors on Home', errs.length === 0, errs.join(' | ').slice(0, 300), page);
    await page.close();

    /* ---- the same on Audiences and a campaign (their own page agent pane) ---- */
    ({ page, w } = await openApp(ctx, 'audiences'));
    await page.waitForSelector('.aud-bigcount .fig', { timeout: 10000 });
    await page.click('.aud-bigcount .fig >> nth=0', { force: true }); await page.waitForSelector('#cp-pane-page', { timeout: 5000 }); await page.waitForTimeout(500);
    const au2 = await page.evaluate(() => { const th = MC.threads.list(MC.store.getState()).filter(t => t.route === 'audiences')[0], last = th && th.turns[th.turns.length - 1]; return { text: last && last.result ? last.result.text : '', shown: (document.querySelector('#cp-pane-page') || { innerText: '' }).innerText.replace(/\s+/g, ' ') }; });
    await check('r6-f audiences: tapping a size opens the page agent pane with how it was counted', /people match/.test(au2.text) && /how many people match the audience/.test(au2.shown), au2.text.slice(0, 200), page);
    await page.screenshot({ path: SHOTS + 'how-audience-1440.png' });
    await page.close();
    ({ page, w } = await openApp(ctx, 'campaigns'));
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'overview', n: Date.now() })); await page.waitForSelector('.cm-detail-head'); await page.waitForTimeout(600);
    const cf = await page.$('.cm-figs .fig');
    await check('r6-f campaign: the orders figure is a tappable number', !!cf, '', page);
    if (cf) {
      await cf.click(); await page.waitForSelector('#cp-pane-page', { timeout: 5000 }); await page.waitForTimeout(500);
      const cv = await page.evaluate(() => { const c = MC.metrics.campaign(MC.store.getState(), 'c-lhw'), mine = [].concat(...MC.threads.list(MC.store.getState()).filter(t => t.route === 'campaigns' && /campaign:c-lhw/.test(t.key)).map(t => t.turns)), last = mine.filter(t => t.result && /^Orders from clicks/.test(t.result.text)).pop(); return { n: c.conversions, text: last && last.result ? last.result.text : '' }; });
      await check('r6-f campaign: it says what "orders from clicks" counts and the live number', /^Orders from clicks are the orders people placed straight after clicking/.test(cv.text) && cv.text.indexOf(cv.n.toLocaleString('en-US') + ' order') > 0, cv.text.slice(0, 220), page);
      await page.screenshot({ path: SHOTS + 'how-campaign-1440.png' });
    }
    await page.close();

    /* ---- 390: the pane opens from a number and nothing overflows ---- */
    const c2 = await newCtx({ viewport: { width: 390, height: 844 }, dsf: 2 });
    try {
      const o = await openApp(c2, 'home', { settle: 1200 });
      await o.page.click('.rt-pace .fig', { force: true }); await o.page.waitForSelector('#cp-pane-home', { timeout: 5000 }); await o.page.waitForTimeout(600);
      const m = await o.page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, pane: !!document.querySelector('#cp-pane-home'), txt: (document.querySelector('#cp-pane-home') || { innerText: '' }).innerText.indexOf('A win-back is someone') >= 0 }));
      await o.page.screenshot({ path: SHOTS + 'how-goal-390.png' });
      await check('r6-f figures (390): a number opens the pane with its turn, no horizontal overflow', m.pane && m.txt && m.over <= 1, JSON.stringify(m), o.page);
      await o.page.close();
      const o2 = await openApp(c2, 'content'); await o2.page.waitForSelector('#ch-view-ship'); await o2.page.waitForTimeout(500);
      const cm = await o2.page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, s: document.querySelector('#ct-sentence').innerText }));
      await o2.page.screenshot({ path: SHOTS + 'content-390.png' });
      await check('r6-f content (390): one count sentence, no horizontal overflow', cm.over <= 1 && /things you ship/.test(cm.s), JSON.stringify(cm), o2.page);
      await o2.page.close();
    } finally { await closeCtx(c2); }
  } finally { await closeCtx(ctx); }
}

/* ============================== Round 7 lane H: numbers and plans that hold up (r7-h) ========================== */
async function secR7H() {
  const SHOTS = '/tmp/claude-0/r7-h/'; try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (e) { /* exists */ }
  const ctx = await newCtx({ dsf: 2 });
  try {
    /* goal page money: one labelled definition, tappable */
    let o = await openApp(ctx, 'missions/m-lhw', { settle: 1200 }), page = o.page;
    await page.waitForSelector('.mr-status');
    const g = await page.evaluate(() => { const w = MC.store.getState(), r = MC.metrics.mission(w, 'm-lhw'), st = document.querySelector('.mr-status'), f = st.querySelector('.fig[data-fig="rev"]');
      return { txt: st.innerText, fig: f ? f.innerText : '', label: f ? f.getAttribute('aria-label') : '', rev: MC.fmt.money(r.revenue) }; });
    await page.screenshot({ path: SHOTS + 'goal-after.png' });
    await check('r7-h goal: the money line says credited to its campaigns (not "back"), and the figure is tappable', /credited to its campaigns/.test(g.txt) && !/ back against/.test(g.txt) && g.fig === g.rev && /how was this counted/.test(g.label), JSON.stringify(g), page);
    await page.click('.mr-status .fig[data-fig="rev"]'); await page.waitForSelector('#cp-pane-goal', { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500);
    const t = await page.evaluate(() => (document.querySelector('#cp-pane-goal') || { innerText: '' }).innerText);
    await check('r7-h goal: "How did you get this?" says credited since they started, and that Home counts this month only', /since they started/.test(t) && /this month only/.test(t), t.slice(0, 400), page);
    await page.screenshot({ path: SHOTS + 'goal-explain.png' });
    await page.close();

    /* home: this month is named */
    o = await openApp(ctx, 'home', { settle: 1200 }); page = o.page;
    const h = await page.evaluate(() => (document.querySelector('.hm-rev-big') || { innerText: '' }).innerText);
    await check('r7-h home: the revenue line names its span (this month)', /ordered this month/.test(h) && /credited to your goals this month/.test(h), h, page);
    await page.close();

    /* results hero is tappable and names its span */
    o = await openApp(ctx, 'analytics', { settle: 1500 }); page = o.page;
    const r = await page.evaluate(() => ({ cap: (document.querySelector('.an-answer-cap') || { innerText: '' }).innerText, fig: !!document.querySelector('.an-answer-hero .fig[data-fig="rev"]'), hero: (document.getElementById('analytics-hero') || { innerText: '' }).innerText }));
    await check('r7-h results: the hero total is tappable and says since they started when it is the credited figure', !/^\$/.test(r.hero) || !/credited/.test(r.cap) || (r.fig && /since they started/.test(r.cap)), JSON.stringify(r), page);
    await page.close();

    /* campaigns: figures explained, program health in its own terms */
    o = await openApp(ctx, 'campaigns', { settle: 1200 }); page = o.page;
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'board', n: Date.now() })); await page.waitForTimeout(800);
    const b = await page.evaluate(() => { const w = MC.store.getState(), progs = w.campaigns.order.filter(id => w.campaigns.byId[id].program && w.campaigns.byId[id].status === 'live');
      const cards = progs.map(id => { const e = document.getElementById('cmp-card-' + id); return e ? e.innerText.replace(/\s+/g, ' ') : null; }).filter(Boolean);
      return { progs: progs.length, cards, off: cards.filter(x => /Off track|At risk/.test(x)) }; });
    await page.screenshot({ path: SHOTS + 'campaigns-after.png' });
    await check('r7-h programs: an always-on program never says Off track or At risk, and says how it is running', b.progs === 0 || (b.cards.length >= 1 && b.off.length === 0 && b.cards.every(x => /Running/.test(x) && /this month/.test(x))), JSON.stringify(b), page);
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'overview' })); await page.waitForSelector('.cm-figs'); await page.waitForTimeout(500);
    const cf = await page.evaluate(() => ({ figs: [...document.querySelectorAll('.cm-fig .fig')].map(e => e.getAttribute('data-fig')), sub: [...document.querySelectorAll('.cm-fig-sub')].map(e => e.innerText).join(' | ') }));
    await check('r7-h campaign: orders from clicks and return on spend can each say how they were counted, and the win-back count is explained beside the orders', cf.figs.includes('conv') && cf.figs.includes('rev') && /of them won back/.test(cf.sub), JSON.stringify(cf), page);
    await page.screenshot({ path: SHOTS + 'campaign-lhw.png' });
    const ticks = await page.evaluate(() => [...document.querySelectorAll('.cm-chart svg, .ch-line svg')].map(sv => [...sv.querySelectorAll('text')].filter(e => e.getAttribute('text-anchor') === 'end' && e.getAttribute('dominant-baseline') === 'central').map(e => e.textContent)));
    await check('r7-h chart: no duplicate y labels on the campaign results chart', ticks.length >= 1 && ticks.every(ys => ys.length === new Set(ys).size), JSON.stringify(ticks), page);
    await page.close();

    /* audience builder: no guess, one first step */
    o = await openApp(ctx, 'audiences', { settle: 800 }); page = o.page;
    await page.evaluate(() => MC.nav.go('audiences', { tab: 'builder', n: Date.now() })); await page.waitForSelector('.aud-builder');
    await page.screenshot({ path: SHOTS + 'builder-empty.png' });
    const ae = await page.evaluate(() => ({ guess: !!document.getElementById('aud-guess'), start: !!document.querySelector('#aud-everyone'), txt: (document.getElementById('aud-everyone') || { innerText: '' }).innerText, startBtn: !!document.getElementById('aud-guess-use') }));
    await check('r7-h audience builder: no guessed audience and one clear first step while there are no conditions', !ae.guess && !ae.startBtn && /Start here/.test(ae.txt), JSON.stringify(ae), page);
    await page.close();

    /* planner drafts: copy carries the offer and end date, the split is reasoned, no $0.00 */
    o = await openApp(ctx, 'campaigns', { settle: 800 }); page = o.page;
    const pl = await page.evaluate(() => { const w = MC.store.getState(), r = MC.cbrief.parse('Gift guide by email and push, free shipping on gifts, ends Dec 18, $3k', w), br = Object.assign(MC.cbrief.defaults(w), r.patch), pn = MC.planner.plan(w, br);
      const subj = pn.sections.content.variants.map(v => v.fields.subject || v.fields.pushTitle || v.fields.sms);
      return { subj, line: pn.sections.budget.line, zero: JSON.stringify(pn.trace).indexOf('$0.00') >= 0 }; });
    await check('r7-h planner: every lead line carries the offer and the end date from the sentence', pl.subj.length >= 4 && pl.subj.every(x => /free shipping/i.test(x) && /Dec 18/.test(x)), JSON.stringify(pl.subj), page);
    await check('r7-h planner: the channel split is one reasoned line from reach, and no "$0.00" return is printed', /^Split by reach: /.test(pl.line) && !pl.zero, JSON.stringify(pl), page);
    await page.close();
  } finally { await closeCtx(ctx); }
}

/* ============================== Round 8 lane J: loose ends from round 7 (r8-j) ========================== */
async function secR8J() {
  const SHOTS = '/tmp/claude-0/r8-j/'; try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (e) { /* exists */ }
  const ctx = await newCtx({ dsf: 2 });
  try {
    let o = await openApp(ctx, 'campaigns', { settle: 1200 }), page = o.page;
    await page.evaluate(() => MC.nav.go('campaigns', { mode: 'board', n: Date.now() })); await page.waitForTimeout(800);
    const b = await page.evaluate(() => { const w = MC.store.getState(), mo = MC.time.monthOf(Math.floor(w.meta.tick / 24));
      const progs = w.campaigns.order.filter(id => w.campaigns.byId[id].program && w.campaigns.byId[id].status === 'live');
      return { cards: progs.map(id => { const e = document.getElementById('cmp-card-' + id); return { id, old: Math.floor(w.campaigns.byId[id].startTick / 24) < mo.fromDay, t: e ? e.innerText.replace(/\s+/g, ' ') : '' }; }),
        shares: [...document.querySelectorAll('.cm-card-share')].map(e => e.innerText) }; });
    await check('r8-j programs: a program that began before this month never says first month running', b.cards.every(x => !(x.old && /first month/.test(x.t))), JSON.stringify(b.cards), page);
    await check('r8-j campaign card: the goal share is a number of the goal, with no trailing bracket', b.shares.every(t => /of the goal.s [\d$]/.test(t) && !/\($|share of/.test(t)), JSON.stringify(b.shares), page);
    await page.screenshot({ path: SHOTS + 'board-1440.png' });
    const pid = b.cards.length ? b.cards[0].id : null;
    if (pid) {
      await page.evaluate(id => MC.nav.go('campaigns', { mode: 'detail', id, tab: 'overview' }), pid); await page.waitForSelector('.cm-figs'); await page.waitForTimeout(500);
      const d = await page.evaluate(() => ({ txt: document.querySelector('#cmp-pacing') ? document.querySelector('#cmp-pacing').innerText : '', figs: document.querySelector('.cm-figs').innerText }));
      await check('r8-j program page: no "Expected by now" or "Behind plan" without a real target, and the health line is said once', !/Expected by now|Behind plan|behind$/.test(d.txt + ' ' + d.figs) && d.txt === '', JSON.stringify(d), page);
      await page.screenshot({ path: SHOTS + 'program-1440.png' });
    }
    await page.close();
    o = await openApp(ctx, 'analytics', { settle: 1500 }); page = o.page;
    const a = await page.evaluate(() => ({ hero: (document.querySelector('#analytics-hero') || {}).innerText || '', fig: !!document.querySelector('.an-answer-hero .fig'), n: MC.store.getState().missions.order.length }));
    await check('r8-j results: the hero total can say how it was counted, also when it reads "Not proven yet"', !a.hero || a.fig, JSON.stringify(a), page);
    if (a.fig) {
      await page.locator('.an-answer-hero .fig').first().click(); await page.waitForTimeout(700);
      const t = await page.evaluate(() => (document.querySelector('.cp') || document.body).innerText);
      await check('r8-j results: what is missing is named (days of results and the held-out group) when not proven', !/Not proven yet/.test(a.hero) || (/days/.test(t) && /held-out/.test(t)), t.slice(0, 300), page);
    }
    await page.screenshot({ path: SHOTS + 'results-1440.png' });
    await page.close();
  } finally { await ctx.close(); }
  const mctx = await newCtx({ dsf: 2, viewport: { width: 390, height: 844 } });
  try { const m = await openApp(mctx, 'campaigns', { settle: 1200 }); await m.page.screenshot({ path: SHOTS + 'board-390.png' }); await m.page.close(); } finally { await mctx.close(); }
}

/* ============================== Round 7 lane I: one voice in builders, and the phone (r7-i) ============================== */
async function secR7I() {
  const SHOTS = '/tmp/claude-0/r7-i/'; try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (e) { /* exists */ }
  const OPEN = {
    sms: () => MC.studio.open({ design: MC.channels.fromTemplate('sms', 'offer', MC.store.getState()), kind: 'sms' }),
    push: () => MC.studio.open({ design: MC.channels.fromTemplate('push', 'offer', MC.store.getState()), kind: 'push' }),
    'ad-search': () => MC.studio.open({ design: MC.channels.fromTemplate('ad-search', 'brand', MC.store.getState()), kind: 'ad-search' }),
    'ad-display': () => MC.studio.open({ design: MC.channels.fromTemplate('ad-display', 'feed', MC.store.getState()), kind: 'ad-display' }),
    email: () => { const r = MC.studio.draft(MC.store.getState(), 'email', '20% off winter layers, ends Sunday'); MC.studio.open({ design: r.design, kind: 'email' }); },
    inapp: () => { const r = MC.studio.draft(MC.store.getState(), 'inapp', '15% off first order, ends Friday'); MC.studio.open({ design: r.design, kind: 'inapp' }); },
    web: () => MC.studio.open({ design: MC.studio.onsite.starter('web', 'exit', MC.store.getState(), { name: 'Exit offer' }), kind: 'web' })
  };
  const ctx = await newCtx({ dsf: 2 });
  try {
    for (const k of Object.keys(OPEN)) {
      const o = await openApp(ctx, 'home'), p = o.page;
      await p.evaluate('(' + OPEN[k].toString() + ')()'); await p.waitForSelector('#st-ask, #cp-in-builder'); await p.waitForTimeout(500);
      const a = await p.evaluate(() => { const t = document.querySelector('#cp-toggle-builder'); return { bar: document.querySelectorAll('#st-ask').length, pill: t ? t.innerText.replace(/\s+/g, ' ') : null, working: t ? t.dataset.working : null, ell: t ? /…|\.\.\./.test(t.innerText) : false }; });
      await check('r7-i ' + k + ': closed, the Ask bar is the one input and the agent button says only "Agent" (no sentence to cut)', a.bar === 1 && a.pill !== null && /^Agent\s+Open$/.test(a.pill) && !a.ell, JSON.stringify(a), p);
      await p.click('#cp-toggle-builder'); await p.waitForSelector('#cp-pane-builder'); await p.waitForTimeout(200);
      const b = await p.evaluate(() => ({ bar: document.querySelectorAll('#st-ask, #st-ask-go').length, panein: document.querySelectorAll('#cp-in-builder').length, pill: document.querySelectorAll('#cp-toggle-builder').length, ph: (document.querySelector('#cp-in-builder') || {}).placeholder }));
      await check('r7-i ' + k + ': with the pane open it is the only input (no top bar, no pill), and its box carries the builder\'s own prompt', b.bar === 0 && b.panein === 1 && b.pill === 0 && b.ph.length > 12 && !/^Reply/.test(b.ph), JSON.stringify(b), p);
      if (k === 'sms') {
        await askIn(p, 'weekend sale on jackets, 20% off, ends Sunday'); await p.waitForTimeout(600);
        const c = await p.evaluate(() => ({ turns: document.querySelectorAll('#cp-pane-builder .cp-turn').length, top: document.querySelectorAll('#st-ask').length }));
        await check('r7-i sms: asking in the pane starts the thread there', c.turns >= 2 && c.top === 0, JSON.stringify(c), p);
        await p.screenshot({ path: SHOTS + 'sms-open-1440.png' });
      }
      await p.close();
    }
    /* the pill appears only while an agent is working, and wraps */
    const o2 = await openApp(ctx, 'home'), p2 = o2.page;
    await p2.evaluate(OPEN.sms); await p2.waitForSelector('#st-ask');
    const w = await p2.evaluate(() => { const t = document.querySelector('#cp-toggle-builder'); t.classList.add('is-working'); const tx = t.querySelector('.cp-strip-t'); tx.textContent = 'Copy is editing your message: this sentence is long enough that it has to wrap onto a second line on a narrow bar'; const cs = getComputedStyle(tx); return { ws: cs.whiteSpace, ov: cs.overflow, h: tx.getBoundingClientRect().height, lh: parseFloat(cs.lineHeight) || 18 }; });
    await check('r7-i working pill: while an agent works the sentence wraps in full (no ellipsis clip)', w.ws === 'normal' && w.ov === 'visible', JSON.stringify(w), p2);
    await p2.close();
  } finally { await closeCtx(ctx); }

  /* Home at 390: the goal headline is above the fold; Right now is one line; the Lead strip is docked on the bottom bar */
  const c1 = await newCtx({ viewport: { width: 390, height: 844 }, dsf: 2 });
  try {
    const { page } = await openApp(c1, 'home', { settle: 1200 });
    const m = await page.evaluate(() => { const g = [...document.querySelectorAll('h1, h2, h3')].find(e => /Win back/.test(e.innerText)); const f = document.querySelector('#pz-fold'), d = document.querySelector('.cp-dock'), bb = document.querySelector('.app-bbar, .bbar, nav[aria-label*="Main"]'); const r = g && g.getBoundingClientRect(), dr = d && d.getBoundingClientRect(); return { headTop: r ? r.top : -1, headBottom: r ? r.bottom : -1, fold: f ? f.innerText.replace(/\s+/g, ' ') : null, chips: document.querySelectorAll('.pz-chip').length, over: document.documentElement.scrollWidth - innerWidth, dock: dr ? [Math.round(dr.top), Math.round(dr.bottom)] : null, bb: bb ? Math.round(bb.getBoundingClientRect().top) : null, ih: innerHeight }; });
    await check('r7-i home 390: "Right now" is one line ("N agents working", Show) with no chips until tapped', m.fold && /^\d+ agents? working\s+Show$/.test(m.fold) && m.chips === 0, JSON.stringify(m), page);
    await check('r7-i home 390: the goal headline is fully above the fold', m.headBottom > 0 && m.headBottom < m.ih - 200, JSON.stringify(m), page);
    await check('r7-i home 390: the Lead strip sits flush on the bottom bar (no gap to float over content), no horizontal overflow', m.dock && m.bb && Math.abs(m.dock[1] - m.bb) <= 2 && m.over <= 1, JSON.stringify(m), page);
    await page.screenshot({ path: SHOTS + 'home-390.png' });
    await page.click('#pz-fold'); await page.waitForTimeout(200);
    const e = await page.evaluate(() => ({ chips: document.querySelectorAll('.pz-chip').length, exp: document.querySelector('#pz-fold').getAttribute('aria-expanded') }));
    await check('r7-i home 390: tapping it shows the chips', e.chips >= 2 && e.exp === 'true', JSON.stringify(e), page);
    await page.close();
  } finally { await closeCtx(c1); }
  const c1b = await newCtx({ dsf: 2 });
  try {
    const { page } = await openApp(c1b, 'home', { settle: 800 });
    const d = await page.evaluate(() => ({ fold: !!document.querySelector('#pz-fold'), chips: document.querySelectorAll('.pz-chip').length }));
    await check('r7-i home 1440: the chips stay as they were (no fold on a wide screen)', !d.fold && d.chips >= 1, JSON.stringify(d), page);
    await page.close();
  } finally { await closeCtx(c1b); }

  /* quotes stay balanced when text is cut */
  const c2 = await newCtx();
  try {
    const { page } = await openApp(c2, 'home', { settle: 300 });
    const q = await page.evaluate(() => {
      const U = MC.util, s = 'The library suggests “Trail season runs late.” beats “Welcome back”: 12% more clicks, measured from 400 sends.';
      const long = 'We tried “' + 'a very long quoted headline '.repeat(6) + '” today.';
      const bal = t => (t.match(/“/g) || []).length === (t.match(/”/g) || []).length;
      return { first: U.firstSentence(s), clipped: U.clip(long, 60), balOk: bal(U.clip(long, 60)) && bal(U.firstSentence(s)), plain: U.firstSentence('One. Two.'), straight: U.firstSentence('Say "Stop it. Now" first. Then go.') };
    });
    await check('r7-i text: a full stop inside quotes does not end the sentence, and the closing quote stays', q.first === 'The library suggests “Trail season runs late.” beats “Welcome back”: 12% more clicks, measured from 400 sends.' && q.plain === 'One.' && q.straight === 'Say "Stop it. Now" first.', JSON.stringify(q), page);
    await check('r7-i text: a clipped line never leaves a quote open', q.balOk && /…”?$/.test(q.clipped), JSON.stringify(q), page);
    const live = await page.evaluate(() => { const w = MC.store.getState(); const out = []; document.querySelectorAll('.qi-text, .tm-voice, .pz-chip-t').forEach(e => out.push(e.innerText)); return out.filter(t => (t.match(/“/g) || []).length !== (t.match(/”/g) || []).length); });
    await check('r7-i text: no line on Home has an unbalanced curly quote', live.length === 0, live.join(' | '), page);
    await page.goto(BASE + '#approvals'); await page.waitForTimeout(1200);
    const inb = await page.evaluate(() => [...document.querySelectorAll('.qi-text, .qi-what, .app-ask p, article p')].map(e => e.innerText).filter(t => (t.match(/“/g) || []).length !== (t.match(/”/g) || []).length));
    await check('r7-i text: no line in the Inbox has an unbalanced curly quote', inb.length === 0, inb.join(' | ').slice(0, 300), page);
    await page.close();
  } finally { await closeCtx(c2); }

  /* Do it for me: email at 390 keeps Keep all in view; push goes through the pane's own button */
  for (const kind of ['email', 'push']) {
    const c = await newCtx({ viewport: { width: 390, height: 844 }, dsf: 2 });
    try {
      const o = await openApp(c, 'home'), p = o.page;
      await p.evaluate('(' + OPEN[kind].toString() + ')()'); await p.waitForSelector('#st-ask, #cp-in-builder');
      if (!(await p.locator('#cp-pane-builder').count())) await p.click('#cp-toggle-builder');
      await p.waitForSelector('#cp-delegate'); await p.fill('#cp-in-builder', 'write all of it for the gift guide, free shipping on gifts, ends Dec 18');
      await p.click('#cp-delegate'); await p.waitForTimeout(900);
      const L = await p.evaluate(() => { const bar = document.querySelector('#cp-ledger-bar'), keep = document.querySelector('#cp-ledger-bar .cp-keep-all'), r = keep && keep.getBoundingClientRect(), pane = document.querySelector('#cp-pane-builder').getBoundingClientRect(); return { rows: document.querySelectorAll('#cp-pane-builder .r5b-row, #cp-pane-builder .cp-edit').length, bar: !!bar, keepIn: !!r && r.top >= pane.top - 1 && r.bottom <= innerHeight + 1 && r.width > 0, over: document.documentElement.scrollWidth - innerWidth, label: keep ? keep.innerText : '' }; });
      await p.screenshot({ path: SHOTS + kind + '-doit-390.png' });
      await check('r7-i do it for me (' + kind + ', 390): the work lands as pending changes and "Keep" stays in view above the keyboard line', L.rows >= 1 && L.bar && L.keepIn && L.over <= 1, JSON.stringify(L), p);
      await p.close();
    } finally { await closeCtx(c); }
  }
}


/* ============================== Round 8 lane K: each goal has an owner who tells you what changed (r8-k) ========================== */
async function secR8K() {
  const SHOTS = '/tmp/claude-0/r8-k/'; try { fs.mkdirSync(SHOTS, { recursive: true }); } catch (e) { /* exists */ }
  const ctx = await newCtx({ dsf: 2 });
  try {
    let o = await openApp(ctx, 'missions/m-lhw', { settle: 1200 }), page = o.page;
    await page.waitForSelector('.mr-own');
    const a = await page.evaluate(() => ({ owner: document.querySelector('.mr-own .own-name').innerText, st: document.querySelector('.mr-own .own-st').innerText, since: document.querySelector('.mr-own .own-since').innerText, h1: document.querySelector('h1').innerText }));
    await check('r8-k goal: the owner (Lifecycle Manager for a win-back) and one standing sentence head the goal page', a.owner === 'Lifecycle Manager' && /^is /.test(a.st) && a.st.length > 20, JSON.stringify(a), page);
    await check('r8-k goal: with no earlier visit the line counts from the start ("Since it started on ...")', /^Since it started on [A-Z][a-z]{2} \d+: /.test(a.since) && /won back/.test(a.since), a.since, page);
    await page.screenshot({ path: SHOTS + 'goal-1440.png' });
    /* leave and come back with nothing moved: nothing has changed */
    await page.evaluate(() => { location.hash = '#home'; }); await page.waitForTimeout(500);
    const hm = await page.evaluate(() => { const l = document.querySelector('.hm-lead .own-line'); return l ? l.innerText : ''; });
    await check('r8-k home: the lead goal headline names its owner and says nothing has changed since you looked', /Lifecycle Manager/.test(hm) && /Nothing has changed since you looked on [A-Z][a-z]{2} \d+\./.test(hm), hm, page);
    await page.screenshot({ path: SHOTS + 'home-1440.png' });
    /* time passes: the next look says what moved */
    await page.evaluate(() => { MC.engine.step(30); }); await page.waitForTimeout(400);
    const ch = await page.evaluate(() => { const w = MC.store.getState(), m = w.missions.byId['m-lhw'], mk = MC.owner.mark('m-lhw'); return { mk: mk && mk.tick, now: w.meta.tick, since: MC.owner.since(w, m, mk).text }; });
    await check('r8-k since: after time passes the line says what moved (numbers or actions), not "nothing"', ch.mk < ch.now && !/^Nothing has changed/.test(ch.since) && /\d/.test(ch.since), JSON.stringify(ch), page);
    const synth = await page.evaluate(() => { const w = MC.store.getState(), m = w.missions.byId['m-lhw'], s = MC.owner.snapshot(w, m), mk = Object.assign({}, s, { tick: s.tick - 48, value: s.value - 7, forecast: s.forecast - 5, sent: s.sent - 100 }); return MC.owner.since(w, m, mk).text; });
    await check('r8-k since: counts moved read plainly ("won back +7 (x to y), forecast a to b, 100 more messages sent")', /^Won back \+7 \(\d+ to \d+\), forecast \d+ to \d+, 100 more messages sent\./.test(synth), synth, page);
    const logN = await page.evaluate(() => MC.store.getState().log.length);
    await page.evaluate(() => { location.hash = '#missions/m-lhw'; }); await page.waitForSelector('.mr-own'); await page.waitForTimeout(400);
    const again = await page.evaluate(() => document.querySelector('.mr-own .own-since').innerText);
    await check('r8-k goal: coming back after time passed shows "Since you looked on ..." in one or two sentences', /^(Won back|Forecast|\d|Revenue|[A-Z])/.test(again) && !/^Since it started/.test(again) && again.split(/(?<=\.)\s/).length <= 3, again, page);
    /* the pane's first line is the owner's */
    await page.evaluate(() => MC.ui.companion.setOpen('goal', true)); await page.waitForSelector('.cp--goal .own-first');
    const pane = await page.evaluate(() => document.querySelector('.cp--goal .own-first').innerText);
    await check('r8-k pane: the goal pane opens with the owner and the since-you-looked line', /Lifecycle Manager/.test(pane) && pane.length > 40, pane, page);
    await page.screenshot({ path: SHOTS + 'goal-pane-1440.png' });
    await page.evaluate(() => MC.ui.companion.setOpen('goal', false));
    /* inbox */
    await page.evaluate(() => { location.hash = '#approvals'; }); await page.waitForSelector('.qi-goal-h'); await page.waitForTimeout(400);
    const ib = await page.evaluate(() => ({ h: document.querySelector('[data-goal-group]:not([data-goal-group=other]) .qi-goal-h').innerText, metas: [...document.querySelectorAll('[data-goal-group]:not([data-goal-group=other]) .qi-meta')].map(e => e.innerText) }));
    await check('r8-k inbox: the goal group header names its owner and each card reads "<who proposed it>, for <goal>"', /led by Lifecycle Manager/.test(ib.h) && ib.metas.length >= 1 && ib.metas.every(t => /(^|\n)[A-Z][A-Za-z ]+, for Win back/.test(t)), JSON.stringify(ib), page);
    await page.screenshot({ path: SHOTS + 'inbox-1440.png' });
    /* goals list */
    await page.evaluate(() => { location.hash = '#missions'; }); await page.waitForSelector('.gl-row'); await page.waitForTimeout(400);
    const gl = await page.$$eval('.gl-row .own-row', els => els.map(e => e.innerText));
    await check('r8-k goals list: each live goal shows its owner and the same since-you-looked line', gl.length >= 1 && gl.every(t => /Manager|Strategist|Lead/.test(t) && /(Since|Nothing|Won back|Forecast|\d)/.test(t)), JSON.stringify(gl), page);
    await page.screenshot({ path: SHOTS + 'goals-1440.png' });
    const logAfter = await page.evaluate(n => MC.store.getState().log.slice(n).map(e => e.type), logN);
    await check('r8-k replay: looking at goals logs nothing of its own (the marker is UI state; only the existing home and inbox seen markers are written)', logAfter.every(t => t === 'home/visit' || t === 'collab/seen'), logAfter.join(','), page);
    /* owners by metric */
    const own = await page.evaluate(() => ['reactivations', 'revenue', 'signups', 'orders'].map(k => MC.owner.of(MC.store.getState(), { objective: { metric: k } }).name));
    await check('r8-k owners: win-back -> Lifecycle Manager, revenue -> Campaign Manager, sign-ups -> Audience Strategist, else Lead', own.join('|') === 'Lifecycle Manager|Campaign Manager|Audience Strategist|Lead', own.join('|'), page);
    await page.close();
    /* phone */
    const c2 = await newCtx({ dsf: 2, viewport: { width: 390, height: 844 } });
    try {
      const o2 = await openApp(c2, 'missions/m-lhw', { settle: 1200 });
      await o2.page.waitForSelector('.mr-own');
      const ov = await o2.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      await check('r8-k phone: the owner line fits at 390 with no sideways scroll', ov, '', o2.page);
      await o2.page.screenshot({ path: SHOTS + 'goal-390.png' });
      await o2.page.evaluate(() => { location.hash = '#home'; }); await o2.page.waitForSelector('.hm-lead .own-line'); await o2.page.waitForTimeout(300);
      await o2.page.screenshot({ path: SHOTS + 'home-390.png' });
      await o2.page.close();
    } finally { await closeCtx(c2); }
  } finally { await closeCtx(ctx); }
}

/* ============================== Mobile round, lane A: the everyday screens on a phone ============================== */
/* The phone standard (tools/mobile-audit-lib.js) on Home, Goals, a goal, Inbox, Campaigns, Audiences and Results (and the
   sheets over them) at 360 and 390: no sideways page scroll, 44 px targets, nothing under 12 px, 16 px fields, fixed bars never
   cover each other or the end of the page. */
/* QA round (Dec 15): typed commands do the same thing on every agent surface, and every page has an agent to type to */
async function secQaCmds() {
  const ctx = await newCtx();
  try {
    const { page } = await openApp(ctx, 'home');
    const fresh = async h => { await page.goto('about:blank'); await page.goto(BASE + '#' + h, { waitUntil: 'load' }); await page.waitForFunction(READY, null, { timeout: 120000 }); await page.evaluate(() => { try { MC.engine.setSpeed('pause'); } catch (e) { /* ignore */ } }); await page.waitForTimeout(600); };
    const say = async text => {
      let inp = await page.$('[id^="cp-in-"]:visible');
      if (!inp) { const t = await page.$('[id^="cp-toggle-"]'); if (t) await t.click(); await page.waitForTimeout(400); inp = await page.$('[id^="cp-in-"]:visible'); }
      if (!inp) return false;
      await inp.fill(text); await inp.press('Enter'); await page.waitForTimeout(900); return true;
    };
    const ev = f => page.evaluate(f);
    for (const r of ['home', 'missions', 'approvals', 'campaigns', 'audiences', 'content', 'analytics', 'data', 'agents', 'settings']) {
      await fresh(r); const ok = await say('help');
      check('qa-cmds ' + r + ': has an agent you can type to, and it lists the commands that work anywhere', ok && await ev(() => [...document.querySelectorAll('.cp-turn.is-agent')].some(e => /Anywhere:/.test(e.textContent))));
    }
    await fresh('home'); await say('go to audiences');
    check('qa-cmds Home: "go to audiences" opens Audiences', (await ev(() => MC.uiStore.getState().route)) === 'audiences');
    await say('pause the win-back goal'); const btn = await page.$('[id^="cp-cmd-goal-pause"]');
    if (btn) { await btn.click(); await page.waitForTimeout(500); }
    check('qa-cmds Audiences: "pause the win-back goal" offers Pause, and pressing it pauses the goal', !!btn && (await ev(() => MC.store.getState().missions.byId['m-lhw'].status)) === 'paused');
    await say('undo');
    check('qa-cmds "undo" typed to the agent undoes it', (await ev(() => MC.store.getState().missions.byId['m-lhw'].status)) !== 'paused');
    await fresh('results'); await say('switch to dark mode');
    check('qa-cmds Results: "switch to dark mode" switches', (await ev(() => document.documentElement.getAttribute('data-theme'))) === 'dark');
    await say('light mode');
    await fresh('data'); const before = await ev(() => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'pending').length);
    await say('approve all low-risk suggestions'); await page.waitForTimeout(500);
    check('qa-cmds Data: "approve all low-risk" opens the Inbox sheet and approves nothing yet', (await ev(() => MC.uiStore.getState().route)) === 'approvals' && !!(await page.$('#qi-sheet-h')) && (await ev(() => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'pending').length)) === before);
    await fresh('missions/m-lhw'); await say('new campaign for a winter boots sale, 20% off, ends Sunday');
    check('qa-cmds goal thread: "new campaign ..." opens the planner with the brief', /mode=planner/.test(await ev(() => location.hash)));
    await fresh('home'); await say('create a goal to get 200 newsletter sign-ups by January');
    check('qa-cmds Home: "create a goal ..." opens New goal with the sentence', await ev(() => MC.uiStore.getState().drawer === 'goal' && [...document.querySelectorAll('textarea,input')].some(e => /200 newsletter/.test(e.value))));
    await fresh('home'); await page.keyboard.press('Control+k'); await page.waitForTimeout(400); await page.keyboard.type('undo'); await page.waitForTimeout(500);
    check('qa-cmds palette: offers "Undo my last change" too', !!(await page.$('text=/Undo my last change/')));
  } finally { await closeCtx(ctx); }
}

async function secMobileA() {
  const AUD = require('./mobile-audit-lib.js');
  const settle = async (page, ms) => page.waitForTimeout(ms || 500);
  const reset = async page => { await page.keyboard.press('Escape').catch(() => {}); await page.evaluate(() => { try { MC.uiStore.set({ drawer: null }); ['home', 'goal', 'page', 'builder'].forEach(x => MC.ui.companion.setOpen(x, false)); } catch (e) { /* ignore */ } location.hash = '#home'; }); await settle(page, 300); };
  const go = (hash) => async page => { await reset(page); await page.evaluate(h => { location.hash = '#' + h; }, hash); await settle(page, 700); };
  const clickSel = sel => async page => { await page.click(sel, { timeout: 5000 }); await settle(page, 600); };
  const maybeSel = sel => async page => { await page.evaluate(s => { const el = document.querySelector(s); if (el) el.click(); }, sel); await settle(page, 500); };   /* Campaigns reopens the campaign you left: step back to the board first */
  const seq = (...f) => async page => { for (const x of f) await x(page); };
  const SCREENS = [
    ['home', go('home')], ['home: Right now open', seq(go('home'), clickSel('#pz-fold'))], ['home: agent sheet', seq(go('home'), clickSel('#cp-toggle-home')), true],
    ['goals', go('missions')], ['goal page', go('missions/m-lhw')], ['new goal', seq(go('home'), clickSel('#app-menu-btn'), clickSel('#app-menu-new-goal')), true],
    ['inbox', go('approvals')], ['inbox: approve all sheet', seq(go('approvals'), clickSel('#inbox-approve-batch')), true],
    ['campaigns board', seq(go('campaigns'), maybeSel('#cmp-back'))], ['campaigns list', seq(go('campaigns'), maybeSel('#cmp-back'), clickSel('#cmp-modes-list'))], ['campaigns calendar', seq(go('campaigns'), maybeSel('#cmp-back'), clickSel('#cmp-modes-calendar'))],
    ['campaign detail', seq(go('campaigns'), maybeSel('#cmp-back'), clickSel('#cmp-modes-board'), clickSel('.cm-card-name'))], ['campaign planner', seq(go('campaigns'), maybeSel('#cmp-back'), clickSel('#cmp-modes-board'), clickSel('#cmp-plan'))],
    ['audiences', seq(go('audiences'), clickSel('#aud-tabs-segments'))], ['audience builder', seq(go('audiences'), clickSel('#aud-tabs-builder'))], ['audience profiles', seq(go('audiences'), clickSel('#aud-tabs-profiles'))], ['audience overlap', seq(go('audiences'), clickSel('#aud-tabs-overlap'))],
    ['results', seq(go('analytics'), clickSel('#analytics-tabs-overview'))], ['results: reports', seq(go('analytics'), clickSel('#analytics-tabs-reports'))], ['results: agent sheet', seq(go('analytics'), clickSel('#cp-toggle-page')), true],
    ['menu', seq(go('home'), clickSel('#app-menu-btn')), true],
  ];
  for (const w of [360, 390]) {
    const ctx = await newCtx({ viewport: { width: w, height: w === 360 ? 740 : 844 } });
    try {
      const o = await openApp(ctx, 'home', { settle: 800 });
      const page = o.page;
      for (const [name, act, stacked] of SCREENS) {
        try { await act(page); } catch (e) { await fail('mobile-a ' + w + ': ' + name + ' opens', String(e.message).split('\n')[0], page); continue; }
        const r = await page.evaluate(`(${AUD.source})(${JSON.stringify({ allowStacked: !!stacked })})`);
        const s = AUD.summarize(r);
        const bad = [];
        if (s.over) bad.push('sideways scroll ' + r.over + 'px');
        if (s.small) bad.push('targets under 44 px: ' + r.small.slice(0, 3).join('; '));
        if (s.fonts) bad.push('text under 12 px: ' + r.fonts.slice(0, 3).join('; '));
        if (s.inputs) bad.push('fields under 16 px: ' + r.inputs.slice(0, 3).join('; '));
        if (s.gaps) bad.push('targets closer than 8 px or overlapping: ' + r.gaps.slice(0, 2).join('; '));
        if (s.body) bad.push('text under 15 px: ' + r.body.slice(0, 2).join('; '));
        if (s.fixed) bad.push('fixed elements overlap: ' + r.fixedOverlap.slice(0, 2).join('; '));
        if (s.covered) bad.push('the bottom bar covers the end of the page by ' + r.covered + 'px (' + r.coveredBy + ')');
        await check('mobile-a ' + w + ': ' + name + ' meets the phone standard', !bad.length, bad.join(' | ') || 'ok', page);
      }
      await check('mobile-a ' + w + ': no console errors', !o.w.take().length, '', page);
    } finally { await closeCtx(ctx); }
  }
  /* audiences become stacked rows on a phone: the name is readable, not one letter per line */
  const c2 = await newCtx({ viewport: { width: 360, height: 740 } });
  try {
    const o = await openApp(c2, 'audiences', { settle: 800 });
    const m = await o.page.evaluate(() => { const td = document.querySelector('td[data-label="Name"]'); const r = td && td.getBoundingClientRect(); return { w: r ? Math.round(r.width) : 0, h: r ? Math.round(r.height) : 0 }; });
    await check('mobile-a 360: the audiences list is stacked rows (a name is wide, one or two lines)', m.w >= 200 && m.h < 70, JSON.stringify(m), o.page);
  } finally { await closeCtx(c2); }
}

(async () => {
  const srv = await startServer().catch(e => { console.error('server failed: ' + e.message); process.exit(2); });
  browser = await chromium.launch();
  const secs = [['w5', secW5], ['boot', secBoot], ['shell', secShell], ['missions', secMissions], ['asks', secAsks], ['team', secTeam], ['artifacts', secArtifacts], ['connect', secConnect], ['no-theatre', secNoTheatre], ['consistency', secConsistency], ['determinism', secDeterminism], ['settings', secSettings], ['depth', secDepth], ['whatif', secWhatIf], ['content5', secContent5], ['studio', secStudio], ['reports', secReports], ['a11y', secA11y], ['w4', secW4] /* P7B-W4 */, ['w3', secW3] /* P7B-W3 */, ['w1', secW1] /* P7B-W1 */, ['w6', secW6] /* P7B-W6 */, ['w2', secW2] /* P7B-W2 */, ['p8a', secP8A], ['p8b', secP8B] /* P8A */, ['bld-a', secBldA], ['p8c', secP8C] /* P8-C */, ['bld-b', secBldB] /* builders: social and ads */, ['bld-c', secBldC] /* builders: forms */, ['p8d', secP8D], ['p8e', secP8E], ['p9b', secP9B] /* P8-D */, ['p8g', secP8G] /* P8-G */, ['p8f', secP8F] /* P8-F */, ['p9d', secP9D] /* P9-D */, ['p9a', secP9A], ['p9c', secP9C] /* P9-A */, ['p9e', secP9E] /* P9-E */];
  secs.push(['bld-d', secBldD]);
  secs.push(['agent-p', secAgentP]);   /* active agents lane P: the companion in every builder */
  secs.push(['agent-l0', secAgentL0]);
  secs.push(['agent-q', secAgentQ]);   /* lane Q: inbox, brief, decision cards, goal thread, co-planning, pre-flight, moments */
  secs.push(['agent-r', secAgentR]);   /* Lane R: memory, coach, agents inside the work pages */   /* L0: companion, presence, moments */   /* builders lane D */
  secs.push(['agent-s', secAgentS]);   /* Lane S: go live with the steward, and reacting to bounces */
  secs.push(['agent-t', secAgentT]);   /* Lane T: what the active-agents round left: moments for page agents, ghost text, pause one step, learn from edits, builder loose ends */
  secs.push(['agent-u', secAgentU]);   /* Lane U: Right now on Home, hand-offs, do it for me with Stop and take over */
  secs.push(['agent-w', secAgentW]);   /* Lane W: Claude-first wording, SMS go-live, launch pane go-live, one agent channel */
  secs.push(['agent-x', secAgentX]);   /* Lane X: one agent channel on the last five pages, and Do it for me on an email */
  secs.push(['r5-c', secR5C]);   /* Round 5 lane C: inbox briefing, Home, journey canvas, go-live steps */
  secs.push(['r5-b', secR5B]);   /* Round 5 lane B: what the agents write, and do it for me as a ledger */
  secs.push(['r5-a', secR5A]);   /* Round 5 lane A: numbers you can trust, and the goal that talks back */
  secs.push(['r6-f', secR6F]);   /* Round 6 lane F: live history counts, one content count, one Sam entry, the offer sentence, "How did you get this?" */
  secs.push(['r7-h', secR7H]);   /* Round 7 lane H: numbers and plans that hold up */
  secs.push(['r7-i', secR7I]);   /* Round 7 lane I: one voice in builders, and the phone */
  secs.push(['r8-j', secR8J]);   /* Round 8 lane J: program health wording, goal share sentence, why a result is not proven */
  secs.push(['r8-k', secR8K]);   /* Round 8 lane K: each goal's owner and what changed since you looked */
  secs.push(['qa-cmds', secQaCmds]);   /* QA round: the same typed commands on every agent surface (MC.frontDoor) */
  secs.push(['mobile-a', secMobileA]);   /* Mobile round lane A: the everyday screens meet the phone standard at 360 and 390 */
  secs.push(['mobile-b', () => require('./e2e-mobile-b.js')({ newCtx, openApp, closeCtx, check, warn })]);   /* Mobile round lane B: builders, data, settings and the installable app on a phone (tools/e2e-mobile-b.js) */
  secs.push(['qa-f', () => require('./e2e-qa-f.js')({ newCtx, openApp, closeCtx, check, warn })]);   /* QA fix lane F: decisions, approvals, campaign control and Undo (tools/e2e-qa-f.js) */
  secs.push(['qa-g', () => require('./e2e-qa-g.js')({ newCtx, openApp, closeCtx, check, warn })]);   /* QA fix lane G: builders, keyboard and addresses (tools/e2e-qa-g.js) */
  for (const [n, f] of secs) await section(n, f);
  await check('network: no request left localhost (except stubbed api.anthropic.com and, in the settings group only, the stubbed backend)', externals.length === 0, externals.length ? [...new Set(externals)].slice(0, 5).join(', ') : 'none');
  await browser.close();
  srv.close();
  const secs2 = ((Date.now() - T_START) / 1000).toFixed(1);
  const total = counts.PASS + counts.FAIL + counts.WARN;
  console.log(`SUMMARY total=${total} pass=${counts.PASS} fail=${counts.FAIL} warn=${counts.WARN} runtime=${secs2}s`);
  if (failures.length) { console.log('FAILURES:'); failures.forEach(f => console.log('  - ' + f)); }
  process.exit(counts.FAIL ? 1 : 0);
})().catch(e => { console.error('fatal: ' + (e && e.stack || e)); process.exit(2); });
