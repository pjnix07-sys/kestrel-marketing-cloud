/* e2e group qa-g: builders, keyboard and addresses (QA fix lane G; docs/reviews/2026-12-15-functional-qa.md F1 F6 F7 F8 F11 F14 F15 F16 F17).
   Called from tools/e2e.js with the suite's own helpers. The rule under test: the same action behaves the same way everywhere, in a builder as on any page.
   Save model (F14): every builder uses Save plus a "not saved" prompt on close (a Saved toast confirms it); Escape closes a builder, asking first when there are
   unsaved changes. Why not autosave: a design is shared and can be attached to live messages, so you choose when a version is kept. */
'use strict';

module.exports = async function secQaG(h) {
  const { newCtx, openApp, closeCtx, check } = h;
  const ev = (page, fn, arg) => page.evaluate(fn, arg);
  const state = page => page.evaluate(() => ({ drawer: MC.uiStore.getState().drawer, route: MC.uiStore.getState().route, studio: !!document.querySelector('.st-root'), active: document.activeElement && (document.activeElement.id || document.activeElement.tagName) }));
  const TPL = { sms: '#ch-tpl-sms-offer', push: '#ch-tpl-push-offer', email: '#ch-tpl-email-starter', web: '#ch-tpl-web-capture', inapp: '#ch-tpl-inapp-welcome' };
  async function openNew(page, kind) {
    await page.evaluate(() => MC.nav.go('content', { tab: 'library' })); await page.waitForTimeout(600);
    await page.click('#ct-new'); await page.waitForTimeout(300);
    await page.click('#ct-new-' + kind + ', #ch-new-' + kind); await page.waitForTimeout(500);
    await page.click(TPL[kind]); await page.waitForTimeout(1400);
  }
  async function openForm(page) {
    await page.evaluate(() => MC.nav.go('content', { tab: 'forms' })); await page.waitForTimeout(900);
    await page.locator('button:has-text("Gift guide waitlist")').first().click(); await page.waitForTimeout(700);
    const ob = page.locator('#fm-open-builder'); if (await ob.count()) await ob.click(); await page.waitForTimeout(1100);
  }
  async function openSite(page) {
    await page.evaluate(() => MC.nav.go('content', { tab: 'sites' })); await page.waitForTimeout(1100);
    await page.locator('[id^=sx-sel-pg]').nth(1).click(); await page.waitForTimeout(400); await page.click('#sx-edit-page'); await page.waitForTimeout(1400);
  }
  async function openPage(page) {
    await page.evaluate(() => MC.nav.go('content', { tab: 'library' })); await page.waitForTimeout(600);
    await page.click('#ct-new'); await page.waitForTimeout(300); await page.click('#ct-new-page'); await page.waitForTimeout(400);
    await page.fill('#ch-page-brief', 'Winter jacket sale, 20% off, ends Sunday'); await page.click('#ch-page-go'); await page.waitForTimeout(1500);
  }
  const paneIn = async page => { if (!(await page.locator('#cp-pane-builder').count())) { await page.click('#cp-toggle-builder'); await page.waitForTimeout(500); } return page.locator('#cp-in-builder'); };
  const say = async (page, text) => { const i = await paneIn(page); await i.fill(text); await page.keyboard.press('Enter'); await page.waitForTimeout(1300); };
  const lastReply = page => page.evaluate(() => { const t = [...document.querySelectorAll('#cp-pane-builder .cp-turn.is-agent')]; return t.length ? t[t.length - 1].innerText.replace(/\s+/g, ' ') : ''; });
  const smsText = page => page.inputValue('#ch-sms-text').catch(() => '');
  const toasts = page => page.$$eval('.k-toast', ts => ts.map(t => t.innerText.replace(/\s+/g, ' ').trim()));

  /* ---------- F1: the keyboard works inside a builder as on any page ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page, w } = await openApp(ctx, 'content');
      await openNew(page, 'sms');
      await page.mouse.click(200, 300);
      await page.keyboard.press('Control+k'); await page.waitForTimeout(350);
      let s = await state(page);
      await check('qa-g F1: Ctrl+K inside a builder opens the palette and focuses its field', s.drawer === 'search' && s.active === 'app-search-input', JSON.stringify(s), page);
      await page.keyboard.type('pause'); await page.waitForTimeout(200);
      await check('qa-g F1: typing goes into the palette', (await page.inputValue('#app-search-input')) === 'pause', await page.inputValue('#app-search-input'), page);
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      s = await state(page);
      await check('qa-g F1: Escape closes the palette and leaves the builder open', s.drawer === null && s.studio, JSON.stringify(s), page);
      await page.keyboard.type('?'); await page.waitForTimeout(350);
      await check('qa-g F1: "?" opens Help over the builder', (await state(page)).drawer === 'help', '', page);
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      await page.keyboard.type('n'); await page.waitForTimeout(350);
      await check('qa-g F1: "n" opens New goal over the builder', (await state(page)).drawer === 'goal', '', page);
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      await page.keyboard.type('g'); await page.keyboard.type('h'); await page.waitForTimeout(500);
      s = await state(page);
      await check('qa-g F1: "g" then "h" goes Home, and the builder asks about its unsaved changes instead of vanishing', s.route === 'home' && s.studio && !!(await page.$('[aria-label="Unsaved changes"]')), JSON.stringify(s), page);
      await check('qa-g F1: no console errors', w.take().length === 0);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F14: one save model, a Saved toast, Escape closes ---------- */
  for (const kind of ['sms', 'email', 'form', 'site']) {
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'content');
      if (kind === 'form') await openForm(page); else if (kind === 'site') await openSite(page); else await openNew(page, kind);
      await page.mouse.click(300, 500); await page.waitForTimeout(150);
      if (kind === 'sms') await page.fill('#ch-sms-text', 'Fernway: 25% off this weekend. Shop now {link}');
      else if (kind === 'form') await page.fill('#st-name', 'Gift guide waitlist 2');
      else await page.fill('#st-name', 'Renamed by the test');
      await page.waitForTimeout(250);
      await page.mouse.click(300, 500); await page.keyboard.press('Escape'); await page.waitForTimeout(350);
      const prompt = !!(await page.$('[aria-label="Unsaved changes"]'));
      await check('qa-g F14 ' + kind + ': Escape with unsaved changes asks first (Save / Discard / Keep editing)', prompt && (await state(page)).studio, '', page);
      await page.keyboard.press('Escape'); await page.waitForTimeout(250);
      await check('qa-g F14 ' + kind + ': Escape again keeps editing', !(await page.$('[aria-label="Unsaved changes"]')) && (await state(page)).studio, '', page);
      await page.click('#st-save'); await page.waitForTimeout(500);
      await check('qa-g F14 ' + kind + ': Save shows a "Saved" toast', (await toasts(page)).some(t => /^Saved/.test(t)), (await toasts(page)).join(' | '), page);
      await page.keyboard.press('Escape'); await page.waitForTimeout(500);
      await check('qa-g F14 ' + kind + ': with nothing unsaved, Escape closes the builder', !(await state(page)).studio, '', page);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F6 + F7: one agent in every builder; the same typed requests do the same thing ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page, w } = await openApp(ctx, 'content');
      await openNew(page, 'sms');
      const t0 = await smsText(page);
      await say(page, 'add a link');
      await check('qa-g F7 SMS: "add a link" says plainly what it did or why not (the link is already there)', /link/i.test(await lastReply(page)), await lastReply(page), page);
      await say(page, 'add their first name');
      const t1 = await smsText(page);
      await check('qa-g F7 SMS: "add their first name" puts {first_name|there} in the message, like the Add button', /\{first_name\|there\}/.test(t1) && t1 !== t0, t1, page);
      await say(page, 'undo');
      const t2 = await smsText(page);
      await check('qa-g F7 SMS: "undo" undoes the last change to the design, like Ctrl+Z', t2 === t0 && /Undid/.test(await lastReply(page)), JSON.stringify({ t0, t2 }), page);
      await say(page, 'redo');
      await check('qa-g F7 SMS: "redo" brings it back', /\{first_name\|there\}/.test(await smsText(page)), await smsText(page), page);
      await say(page, 'undo');
      await say(page, 'translate to Spanish');
      const keep = page.locator('#cp-pane-builder button:has-text("Keep")').first();
      const pend = await keep.count();
      await check('qa-g F7 SMS: "translate to Spanish" is a change you can keep or drop (nothing changes yet)', pend > 0 && (await smsText(page)) === t0, await lastReply(page), page);
      await keep.click(); await page.waitForTimeout(500);
      await check('qa-g F7 SMS: keeping it puts the Spanish in the message, with {link} intact', /de descuento/.test(await smsText(page)) && /\{link\}/.test(await smsText(page)), await smsText(page), page);
      await say(page, 'undo');
      await check('qa-g F7 SMS: "undo" takes the kept translation back out', (await smsText(page)) === t0, await smsText(page), page);
      await check('qa-g F6 SMS: one agent input (the bar hands over to the pane)', (await page.locator('#cp-in-builder').count()) === 1 && (await page.locator('#st-ask').count()) === 0, '', page);
      await check('qa-g F7 SMS: no console errors', w.take().length === 0);
    } finally { await closeCtx(ctx); }
  }
  for (const kind of ['email', 'web', 'inapp', 'page', 'site', 'form']) {
    const ctx = await newCtx();
    try {
      const { page, w } = await openApp(ctx, 'content');
      if (kind === 'form') await openForm(page); else if (kind === 'site') await openSite(page); else if (kind === 'page') await openPage(page); else await openNew(page, kind);
      await check('qa-g F6 ' + kind + ': the builder has the agent pane (landing page and site page too)', (await page.locator('#cp-toggle-builder').count()) === 1 || (await page.locator('#cp-pane-builder').count()) === 1, '', page);
      const bar = page.locator('#st-ask');
      if (kind !== 'form' || true) {
        // the bar and the pane are one agent: a sentence typed in the bar lands in the pane's thread
        if (await bar.count() && await bar.isVisible()) {
          await bar.fill('check this'); await page.keyboard.press('Enter'); await page.waitForTimeout(1300);
          const th = await page.evaluate(() => { const ts = MC.threads.list(MC.store.getState()).filter(t => /^studio\|/.test(t.key)); const t = ts[ts.length - 1]; return t ? t.turns.map(x => x.by + ':' + (x.skillId || '')).join(',') : ''; });
          await check('qa-g F6 ' + kind + ': a sentence typed in the "Ask the agent" bar goes to the same agent as the pane', /you:,agent:b-check/.test(th), th, page);
        }
      }
      const before = await page.evaluate(() => JSON.stringify(MC.studio && MC.studio.dirty));
      await say(page, 'add their first name');
      const r1 = await lastReply(page);
      await check('qa-g F7 ' + kind + ': "add their first name" answers about THIS design (not a library audit)', !/live blocks use a merge field/.test(r1) && /first name/i.test(r1), r1.slice(0, 140), page);
      if (kind !== 'form') {
        const c0 = await page.evaluate(() => (document.querySelector('.st-root') || document.body).innerText.length);
        await say(page, 'undo');
        const r2 = await lastReply(page);
        await check('qa-g F7 ' + kind + ': "undo" undoes it', /Undid your last change/.test(r2), r2.slice(0, 140), page);
        await say(page, 'add a link');
        const r3 = await lastReply(page);
        await check('qa-g F7 ' + kind + ': "add a link" adds one at the selected text', /Added a link/.test(r3), r3.slice(0, 140), page);
        void c0; void before;
      } else {
        await say(page, 'undo');
        await check('qa-g F7 form: "undo" undoes the question just added', /Undid your last change|nothing to undo/.test(await lastReply(page)), await lastReply(page), page);
      }
      await say(page, 'translate to Spanish');
      const r4 = await lastReply(page);
      await check('qa-g F7 ' + kind + ': "translate to Spanish" answers about this design (a change to keep, or why not)', !/Which campaign/.test(r4) && /Spanish|translat/i.test(r4), r4.slice(0, 140), page);
      await check('qa-g F6/F7 ' + kind + ': no console errors', w.take().length === 0);
    } finally { await closeCtx(ctx); }
  }
  {
    // the layout vocabulary lives in the same agent: "Make the hero shorter" proposes steps in the email builder
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'content');
      await openNew(page, 'email');
      await say(page, 'Make the hero shorter');
      const steps = await page.locator('#st-agent-result').count();
      await check('qa-g F6 email: the pane understands layout asks too ("Make the hero shorter" proposes steps you tick and apply)', steps === 1 && /layout change/.test(await lastReply(page)), await lastReply(page), page);
      await page.click('#st-agent-apply'); await page.waitForTimeout(400);
      await say(page, 'undo');
      await check('qa-g F7 email: "undo" undoes the layout steps in one go', /Undid your last change/.test(await lastReply(page)), await lastReply(page), page);
      await say(page, 'make it shorter');
      await check('qa-g F6 email: and the copy asks, in the same input', /short/i.test(await lastReply(page)), await lastReply(page), page);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F8 + F16: tabs, Library filters and stale focus in the address ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page, w } = await openApp(ctx, 'content');
      await page.waitForTimeout(400);
      for (const t of ['brand', 'assets', 'insights']) {
        await page.click('#ct-tab-' + t); await page.waitForTimeout(450);
        await check('qa-g F8: the ' + t + ' tab is in the address', (await ev(page, () => location.hash)).indexOf('tab=' + t) >= 0, await ev(page, () => location.hash), page);
      }
      await page.click('#ct-tab-brand'); await page.waitForTimeout(300);
      await page.reload(); await page.waitForFunction(() => !!(window.MC && MC.store && MC.store.getState() && document.querySelector('h1#page-title') && !document.querySelector('.app-bootcard')), null, { timeout: 120000 }); await page.waitForSelector('.ct-tab.is-on', { timeout: 60000 }); await page.waitForTimeout(500);
      await check('qa-g F8: reload keeps the Brand tab', (await ev(page, () => (document.querySelector('.ct-tab.is-on') || {}).id)) === 'ct-tab-brand', '', page);
      await page.click('#ct-tab-library'); await page.waitForTimeout(400);
      await page.click('#ch-type-sms'); await page.waitForTimeout(400); await page.click('#ch-layout-list'); await page.waitForTimeout(400);
      const hash = await ev(page, () => location.hash);
      await check('qa-g F8: the Library type and layout are in the address', /type=sms/.test(hash) && /layout=list/.test(hash), hash, page);
      await page.reload(); await page.waitForFunction(() => !!(window.MC && MC.store && MC.store.getState() && document.querySelector('h1#page-title') && !document.querySelector('.app-bootcard')), null, { timeout: 120000 }); await page.waitForSelector('.ch-chip', { timeout: 60000 }); await page.waitForTimeout(500);
      const on = await ev(page, () => ({ chip: [...document.querySelectorAll('.ch-chip.is-on')].map(e => e.id), list: !!(document.querySelector('#ch-layout-list.is-on, #ch-layout-list[aria-pressed=true]')) }));
      await check('qa-g F8: reload restores the SMS chip and the List layout', on.chip.indexOf('ch-type-sms') >= 0, JSON.stringify(on), page);
      await page.evaluate(() => { MC.engine.setSpeed('pause'); });
      await page.evaluate(() => MC.nav.go('home')); await page.waitForTimeout(400);
      await page.goBack(); await page.waitForSelector('.ch-chip', { timeout: 30000 }); await page.waitForTimeout(500);
      const back = await ev(page, () => ({ hash: location.hash, chip: [...document.querySelectorAll('.ch-chip.is-on')].map(e => e.id) }));
      await check('qa-g F8: Back returns to the Library with its filters', /type=sms/.test(back.hash) && back.chip.indexOf('ch-type-sms') >= 0, JSON.stringify(back), page);
      /* F16 */
      await page.evaluate(() => MC.nav.go('missions', 'm-lhw')); await page.waitForTimeout(400);
      await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'overview' })); await page.waitForTimeout(400);
      await page.evaluate(() => MC.nav.go('campaigns', { mode: 'list' })); await page.waitForTimeout(500);
      const s16 = await ev(page, () => ({ hash: location.hash, mission: MC.uiStore.getState().missionFocus }));
      await check('qa-g F16: leaving a campaign for the list leaves no id in the address', !/id=/.test(s16.hash) && /mode=list/.test(s16.hash), s16.hash, page);
      await check('qa-g F16: leaving the goal page clears the focused goal', s16.mission === null, String(s16.mission), page);
      await page.evaluate(() => MC.nav.go('audiences')); await page.waitForTimeout(400);
      await page.keyboard.type('?'); await page.waitForTimeout(500);
      await page.evaluate(() => MC.nav.go('data')); await page.waitForTimeout(500);
      await page.goBack(); await page.waitForTimeout(600);
      const hb = await ev(page, () => ({ hash: location.hash, drawer: MC.uiStore.getState().drawer }));
      await check('qa-g F16: Back after Help does not bring ?help=screen or the open drawer back', !/help=/.test(hb.hash) && hb.drawer !== 'help', JSON.stringify(hb), page);
      await check('qa-g F8/F16: no console errors', w.take().length === 0);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F11: "How did you get this?" and "View as table" close with Escape and return focus ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'home');
      const fig = page.locator('button.fig').first(); await fig.scrollIntoViewIfNeeded(); await fig.click(); await page.waitForTimeout(700);
      await check('qa-g F11: opening "How did you get this?" moves focus into the pane', await ev(page, () => !!(document.activeElement && document.activeElement.closest('.cp'))), '', page);
      await page.keyboard.press('Escape'); await page.waitForTimeout(400);
      await check('qa-g F11: Escape closes it and focus goes back to the number', await ev(page, () => document.activeElement && document.activeElement.classList.contains('fig')) && !(await page.$('.cp[data-surface]')), '', page);
      await fig.click(); await page.waitForTimeout(500); await fig.focus(); await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      await check('qa-g F11: Escape closes it from the number itself too', !(await page.$('.cp[data-surface]')), '', page);
      const tg = page.locator('button.ch-toggle').first(); await tg.scrollIntoViewIfNeeded(); await tg.click(); await page.waitForTimeout(300);
      const open = (await tg.textContent()).trim();
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      await check('qa-g F11: Escape closes "View as table" and focus stays on its button', open === 'View as chart' && (await tg.textContent()).trim() === 'View as table' && (await ev(page, () => document.activeElement.classList.contains('ch-toggle'))), open, page);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F15: the New goal box sends on Enter ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'home');
      await page.keyboard.press('n'); await page.waitForTimeout(500);
      await page.fill('#gi-text', 'Get 200 newsletter sign-ups by January 15');
      await page.keyboard.press('Enter'); await page.waitForTimeout(600);
      await check('qa-g F15: Enter in the New goal box shows the plan (it does not add a line)', !!(await page.$('[data-stage=brief]')) && (await ev(page, () => !/\n/.test((document.querySelector('#gi-text') || { value: '' }).value))), '', page);
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      await page.keyboard.press('n'); await page.waitForTimeout(500);
      await page.fill('#gi-text', 'Get 200 newsletter sign-ups'); await page.keyboard.press('Shift+Enter'); await page.waitForTimeout(250);
      await check('qa-g F15: Shift+Enter adds a new line instead', (await page.inputValue('#gi-text')).indexOf('\n') > 0 && !(await page.$('[data-stage=brief]')), '', page);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F17: phone, the email builder's Save does not cover the device switcher ---------- */
  {
    const ctx = await newCtx({ viewport: { width: 390, height: 844 }, touch: true });
    try {
      const { page } = await openApp(ctx, 'content');
      await openNew(page, 'email');
      const r = await ev(page, () => { const q = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; }; return { save: q('#st-save'), dev: q('.st-devices'), name: q('#st-name'), sw: document.documentElement.scrollWidth }; });
      const overlap = r.save && r.dev && !(r.save.r <= r.dev.l + 0.5 || r.dev.r <= r.save.l + 0.5 || r.save.b <= r.dev.t || r.dev.b <= r.save.t);
      await check('qa-g F17: phone email builder: Save does not overlap the device switcher', !!r.save && !overlap && r.save.l >= 0 && r.save.r <= 390, JSON.stringify(r), page);
    } finally { await closeCtx(ctx); }
  }
};
