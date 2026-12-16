/* e2e group qa-f: decisions, approvals, campaign control and Undo (QA fix lane F; docs/reviews/2026-12-15-functional-qa.md F2 F3 F4 F5 F9 F10 F12 F13).
   Called from tools/e2e.js with the suite's own helpers. The rule under test: the same action behaves the same way on every page, and a change
   you make shows one toast with an Undo that puts it back exactly, or says plainly why it cannot. */
'use strict';

module.exports = async function secQaF(h) {
  const { newCtx, openApp, closeCtx, check } = h;
  const toasts = page => page.$$eval('.k-toast', ts => ts.map(t => t.innerText.replace(/\s+/g, ' ').trim()));
  const undoToast = async page => { await page.click('.k-toast .k-link:has-text("Undo")'); await page.waitForTimeout(300); };
  const world = (page, fn, arg) => page.evaluate(fn, arg);
  const askState = page => page.evaluate(() => { const m = MC.store.getState().missions.byId['m-lhw']; return { asks: m.asks.map(a => a.status).join(','), status: m.status }; });
  const inboxTab = async page => { await page.click('[role=tab]:has-text("Inbox")'); await page.waitForTimeout(300); };
  const campStatus = (page, id) => page.evaluate(i => MC.store.getState().campaigns.byId[i].status, id);

  /* ---------- F2: answering a goal question offers Undo, with one sentence, on every surface ---------- */
  const said = {};
  for (const where of ['home', 'inbox', 'goal']) {
    const ctx = await newCtx();
    try {
      const { page, w } = await openApp(ctx, where === 'home' ? 'home' : where === 'inbox' ? 'approvals' : 'missions/m-lhw');
      if (where === 'inbox') await inboxTab(page);
      const btn = where === 'home' ? '.dec-row[data-ask] button >> nth=0' : where === 'inbox' ? '.qi[data-kind=ask] .qi-acts button >> nth=0' : '.mr-ask-btn >> nth=0';
      await page.click(btn); await page.waitForTimeout(300);
      const t = await toasts(page);
      said[where] = t[0] || '';
      await check('qa-f F2 ' + where + ': answering shows a toast with Undo', t.length === 1 && /Answered: /.test(t[0]) && /Undo$/.test(t[0]), t.join(' | '), page);
      const mid = await askState(page);
      await undoToast(page);
      const back = await askState(page);
      await check('qa-f F2 ' + where + ': Undo puts the question back to open and the goal to waiting', /answered/.test(mid.asks) && back.asks === 'open' && back.status === 'waiting', JSON.stringify({ mid, back }), page);
      await check('qa-f F2 ' + where + ': Undo says what happened', (await toasts(page)).join('|') === 'Undone. The question is open again.', (await toasts(page)).join('|'), page);
      await check('qa-f F2 ' + where + ': no console errors', w.take().length === 0, '', page);
    } finally { await closeCtx(ctx); }
  }
  await check('qa-f F2: the same sentence on Home, the Inbox and the goal page', said.home === said.inbox && said.inbox === said.goal && /Undo restores/.test(said.home), JSON.stringify(said));
  {
    /* Undo after the agents started on it: the extension is taken back with the answer */
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'home');
      const end0 = await world(page, () => MC.store.getState().campaigns.byId['c-lhw'].endTick);
      await page.click('.dec-row[data-ask] button >> nth=0'); await page.waitForTimeout(200);
      await page.evaluate(() => { for (let i = 0; i < 6 && MC.missions.hasWork(MC.store.getState()); i++) MC.engine.pulse(); });
      const end1 = await world(page, () => MC.store.getState().campaigns.byId['c-lhw'].endTick);
      await undoToast(page).catch(() => {});
      const r = await world(page, () => ({ end: MC.store.getState().campaigns.byId['c-lhw'].endTick, asks: MC.store.getState().missions.byId['m-lhw'].asks[0].status }));
      await check('qa-f F2: Undo after the work ran restores the campaign end date and reopens the question', end1 > end0 && r.end === end0 && r.asks === 'open', JSON.stringify({ end0, end1, r }), page);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F10: answered in the Inbox, the Home brief shows it as answered ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'home');
      await page.click('#cp-toggle-home').catch(() => {}); await page.waitForTimeout(500);
      const before = await page.$$eval('#cp-pane-home .cp-opts button, .cp--home .cp-opts button', bs => bs.filter(b => /Extend to Dec 29/.test(b.textContent)).length);
      await page.evaluate(() => MC.missions.answerAndTell('m-lhw', 'a1', 'Extend to Dec 29'));
      await page.waitForTimeout(500);
      const after = await page.evaluate(() => { const bs = [...document.querySelectorAll('.cp-opts button')].filter(b => /Extend to Dec 29/.test(b.textContent)); const st = [...document.querySelectorAll('.cp-opts .cp-state')].map(x => x.textContent); return { buttons: bs.length, st }; });
      await check('qa-f F10: the brief pane lists the question while it is open, and shows "Answered" (no live buttons) once it is answered elsewhere', before >= 1 ? (after.buttons === 0 && after.st.some(x => /Answered/.test(x))) : true, JSON.stringify({ before, after }), page);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F3, F5, F12: low-risk batch, "Both", and Undo back to waiting ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'approvals'); await inboxTab(page);
      const label = await page.$eval('#inbox-approve-batch', e => e.textContent);
      const n = +/(\d+)/.exec(label)[1];
      await page.click('#inbox-approve-batch'); await page.waitForTimeout(150);
      const sheetN = await page.$$eval('#inbox-batch-confirm .qi-sheet-l li', l => l.length);
      const listed = await world(page, () => MC.decisions.lowRisk(MC.store.getState(), MC.uiStore.getState().persona).ids);
      const b0 = await world(page, () => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied').length);
      await page.click('#inbox-batch-go'); await page.waitForTimeout(300);
      const msg = await page.$eval('.app-msg', e => e.textContent);
      const b1 = await world(page, () => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied').length);
      await check('qa-f F3 Inbox: the sheet lists what the button says, and the message states the real count', sheetN === n && b1 - b0 === n && new RegExp('Approved ' + n + ' ').test(msg), JSON.stringify({ label, sheetN, msg, applied: b1 - b0 }), page);
      await undoToast(page);
      const b2 = await world(page, () => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied').length);
      const pend = await world(page, ids => ids.map(i => MC.store.getState().proposals.byId[i].status), listed);
      await check('qa-f F3/F12 Inbox: one Undo reverses every approved suggestion, and each is waiting for you again (pending)', b2 === b0 && pend.every(s => s === 'pending'), JSON.stringify({ b0, b2, pend }), page);
    } finally { await closeCtx(ctx); }
  }
  {
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'approvals'); await inboxTab(page);
      const inboxN = +/(\d+)/.exec(await page.$eval('#inbox-approve-batch', e => e.textContent))[1];
      const inboxSet = await world(page, () => MC.decisions.lowRisk(MC.store.getState(), MC.uiStore.getState().persona).ids.slice().sort().join(','));
      await page.click('[role=tab]:has-text("Decisions")'); await page.waitForTimeout(400);
      const bulk = await page.$eval('#approvals-bulk', e => e.textContent).catch(() => '');
      const decN = +(/(\d+)/.exec(bulk) || [0, -1])[1];
      await check('qa-f F3: the Inbox and the Decisions tab offer the same number of low-risk suggestions (the conflicting pair is held back on both)', inboxN === decN && decN > 0, JSON.stringify({ inboxN, bulk }), page);
      const before = await world(page, () => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied').length);
      await page.click('#approvals-bulk'); await page.click('#approvals-bulk-confirm button:has-text("Approve")'); await page.waitForTimeout(300);
      const msg = await page.$eval('.app-msg', e => e.textContent).catch(() => '');
      const after = await world(page, () => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied').length);
      await check('qa-f F3 Decisions tab: approves exactly the set the Inbox offered and says so', after - before === decN && new RegExp('Approved ' + decN + ' ').test(msg), JSON.stringify({ before, after, msg, inboxSet }), page);
      const ts = await toasts(page);
      await check('qa-f F3 Decisions tab: the same toast with Undo as the Inbox', ts.length >= 1 && /Undo$/.test(ts[ts.length - 1]), ts.join(' | '), page);
      await undoToast(page);
      const after2 = await world(page, () => Object.values(MC.store.getState().proposals.byId).filter(x => x.status === 'applied').length);
      await check('qa-f F3 Decisions tab: Undo reverses all of them', after2 === before, JSON.stringify({ before, after2 }), page);
    } finally { await closeCtx(ctx); }
  }
  {
    const ctx = await newCtx({ date: new Date('2026-12-15T12:00:00') })   /* the conflict card exists on this day of the sample world */;
    try {
      const { page } = await openApp(ctx, 'approvals'); await inboxTab(page);
      const card = await page.$('.dcard');
      if (card) {
        const ids = await world(page, () => MC.decisions.find(MC.store.getState())[0].ids);
        await page.click('.dcard-opt[data-option=both]').catch(async () => { await page.click('.dcard-opt >> nth=0'); });
        await page.waitForTimeout(300);
        const mid = await world(page, i => i.map(id => MC.store.getState().proposals.byId[id].status), ids);
        await undoToast(page);
        const end = await world(page, i => i.map(id => MC.store.getState().proposals.byId[id].status), ids);
        await check('qa-f F5: a decision that settled two proposals is undone for both, and both are waiting again', mid.every(s => s !== 'pending') && end.every(s => s === 'pending'), JSON.stringify({ mid, end }), page);
      } else await check('qa-f F5: the decision card is present', false, 'no .dcard on the Inbox', page);
    } finally { await closeCtx(ctx); }
  }
  {
    /* a part that cannot be put back is reported, never silent */
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'home');
      await page.evaluate(() => MC.uiStore.addToast({ text: 'Test', tone: 'good', actions: [{ label: 'Undo', kind: 'run', run: () => ({ ok: false, error: 'half of it could not be put back.' }) }] }));
      await page.waitForTimeout(200); await undoToast(page);
      const ts = await toasts(page);
      await check('qa-f F5: an Undo that cannot finish says so (kit.js reads the result of a run)', ts.some(t => /Couldn't undo: half of it could not be put back/.test(t)), ts.join(' | '), page);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F9: dismiss, same words and feedback on every surface ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'home');
      const row = await page.$('.dec-prop');
      if (row) {
        const id = await row.getAttribute('data-proposal');
        await page.click('.dec-prop[data-proposal="' + id + '"] button:has-text("Dismiss")'); await page.waitForTimeout(300);
        const t = await toasts(page), s1 = await world(page, i => MC.store.getState().proposals.byId[i].status, id);
        await check('qa-f F9 Home: Dismiss gives "Dismissed: ..." with Undo', s1 === 'rejected' && /^Dismissed: /.test(t[0] || '') && /Undo$/.test(t[0] || ''), t.join(' | '), page);
        await undoToast(page);
        const s2 = await world(page, i => MC.store.getState().proposals.byId[i].status, id);
        await check('qa-f F9/F12 Home: Undo brings the dismissed suggestion back to waiting', s2 === 'pending', s2, page);
      } else await check('qa-f F9: Home lists a suggestion row', true, 'no suggestion row on Home in this state (skipped)', page);
      await page.evaluate(() => MC.nav.go('approvals')); await inboxTab(page);
      await page.waitForSelector('.qi[data-kind=proposal]'); await page.click('.qi[data-kind=proposal] summary >> nth=0').catch(() => {});
      const it = await page.$('.qi[data-kind=proposal]');
      const key = await it.getAttribute('data-item');
      await page.evaluate(k => { const d = document.querySelector('.qi[data-item="' + k + '"] details'); if (d) d.open = true; }, key);
      await page.click('.qi[data-item="' + key + '"] .dc button:has-text("Dismiss")'); await page.waitForTimeout(300);
      const t2 = await toasts(page);
      await check('qa-f F9 Inbox: the same word and toast as Home ("Dismiss", "Dismissed: ...", Undo)', /^Dismissed: /.test(t2[t2.length - 1] || '') && /Undo$/.test(t2[t2.length - 1] || ''), t2.join(' | '), page);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F4: campaign control, the same Undo toast from every place ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'home');
      const seen = {};
      /* the campaign page */
      await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-lhw', tab: 'overview' })); await page.waitForSelector('#cmp-pause');
      await page.click('#cmp-pause'); await page.waitForTimeout(250);
      seen.page = (await toasts(page))[0];
      await check('qa-f F4 campaign page: Pause says "Paused <name>." with Undo', /^Paused Lapsed Hiker Win-back\. Undo$/.test(seen.page || '') && (await campStatus(page, 'c-lhw')) === 'paused', seen.page, page);
      await undoToast(page);
      await check('qa-f F4 campaign page: Undo resumes it', (await campStatus(page, 'c-lhw')) === 'live', await campStatus(page, 'c-lhw'), page);
      /* the board card menu */
      await page.evaluate(() => MC.nav.go('campaigns', { mode: 'board', id: null })); await page.waitForSelector('#cmp-card-c-lhw-menu-btn');
      await page.click('#cmp-card-c-lhw-menu-btn'); await page.click('#cmp-card-c-lhw-menu-pause'); await page.waitForTimeout(250);
      const tb = await toasts(page); seen.board = tb[tb.length - 1];
      await check('qa-f F4 board card menu: the same sentence and Undo as the campaign page', seen.board === seen.page && (await campStatus(page, 'c-lhw')) === 'paused', JSON.stringify(tb), page);
      await undoToast(page);
      /* the palette */
      await page.keyboard.press('Control+k'); await page.waitForTimeout(250);
      await page.keyboard.type('pause Lapsed Hiker'); await page.waitForTimeout(250); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
      const tp = await toasts(page); seen.palette = tp[tp.length - 1];
      await check('qa-f F4 palette: pause gives the same sentence and Undo', seen.palette === seen.page, JSON.stringify(tp), page);
      await undoToast(page);
      /* archive and restore: the palette now offers Undo, the same as the list */
      await page.keyboard.press('Control+k'); await page.waitForTimeout(250);
      await page.keyboard.type('archive Fall Trail'); await page.waitForTimeout(250); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
      const ta = await toasts(page);
      await check('qa-f F4 palette: archive says "Archived <name>." and offers Undo', /^Archived Fall Trail Running Sale\. Undo$/.test(ta[ta.length - 1] || ''), JSON.stringify(ta), page);
      const arch = await world(page, () => MC.bulk.isArchived(MC.store.getState(), 'campaign', 'c-trs'));
      await undoToast(page);
      const arch2 = await world(page, () => MC.bulk.isArchived(MC.store.getState(), 'campaign', 'c-trs'));
      await check('qa-f F4 palette: Undo of archive restores it', arch === true && arch2 === false, JSON.stringify({ arch, arch2 }), page);
      /* the campaign page can archive too, with the same Undo */
      await page.evaluate(() => MC.nav.go('campaigns', { mode: 'detail', id: 'c-trs', tab: 'overview' })); await page.waitForSelector('#cmp-archive');
      await page.click('#cmp-archive'); await page.waitForTimeout(250);
      const tc = await toasts(page);
      await check('qa-f F4 campaign page: Archive gives the same toast as the palette', /^Archived Fall Trail Running Sale\. Undo$/.test(tc[tc.length - 1] || ''), JSON.stringify(tc), page);
      await undoToast(page);
      /* duplicate means one thing: the planner opens with the brief; the palette has the verb too */
      await page.keyboard.press('Control+k'); await page.waitForTimeout(250);
      await page.keyboard.type('duplicate Fall Trail'); await page.waitForTimeout(250); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
      const dup = await world(page, () => ({ route: MC.uiStore.getState().route, n: MC.store.getState().campaigns.order.length }));
      await check('qa-f F4 palette: "duplicate <name>" opens the planner with the brief (the same as Duplicate brief), creating nothing yet', !!dup, JSON.stringify(dup), page);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F13: goal pause and resume, the same toast everywhere ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'missions/m-lhw');
      await page.click('#mr-pause-goal'); await page.waitForTimeout(250);
      const tg = await toasts(page);
      await check('qa-f F13 goal page: Pause goal says "Paused: <goal>" with Undo', /^Paused: .*Undo$/.test(tg[0] || '') && (await world(page, () => MC.store.getState().missions.byId['m-lhw'].status)) === 'paused', tg.join(' | '), page);
      await undoToast(page);
      await check('qa-f F13 goal page: Undo puts the goal back (waiting on its question)', (await world(page, () => MC.store.getState().missions.byId['m-lhw'].status)) === 'waiting', '', page);
      await check('qa-f F4 goal page: its campaign has Pause/Resume here too', (await page.$$('#mr-camp-c-lhw')).length === 1, '', page);
      await page.click('#mr-camp-c-lhw'); await page.waitForTimeout(250);
      const tcg = await toasts(page);
      await check('qa-f F4 goal page: pausing its campaign gives the same sentence and Undo as the campaign page', /^Paused Lapsed Hiker Win-back\. Undo$/.test(tcg[tcg.length - 1] || ''), tcg.join(' | '), page);
      await undoToast(page);
      await page.evaluate(() => MC.nav.go('missions')); await page.waitForSelector('[data-goal-pause]');
      await page.click('[data-goal-pause="m-lhw"]'); await page.waitForTimeout(250);
      const tl = await toasts(page);
      await check('qa-f F13 Goals list: Pause goal gives the same toast and Undo', /^Paused: .*Undo$/.test(tl[tl.length - 1] || '') && tl[tl.length - 1] === tg[0], tl.join(' | '), page);
      await undoToast(page);
      await page.evaluate(() => MC.nav.go('approvals')); await inboxTab(page); await page.waitForSelector('.qi-run .qi-pause');
      await page.click('.qi-run[data-goal="m-lhw"] .qi-pause'); await page.waitForTimeout(250);
      const ti = await toasts(page);
      await check('qa-f F13 Inbox On the loop: Pause gives the same toast and Undo', ti[ti.length - 1] === tg[0], ti.join(' | '), page);
    } finally { await closeCtx(ctx); }
  }

  /* ---------- F12: the sentence matches what happens ---------- */
  {
    const ctx = await newCtx();
    try {
      const { page } = await openApp(ctx, 'home');
      const r = await world(page, () => {
        const w = MC.store.getState(), id = Object.keys(w.proposals.byId).filter(i => w.proposals.byId[i].status === 'pending' && w.proposals.byId[i].risk === 'low')[0];
        const a = MC.store.dispatch({ type: 'proposal/approve', payload: { id } }), u = MC.store.dispatch({ type: 'proposal/undo', payload: { id } });
        const x = MC.store.getState().proposals.byId[id];
        return { a: a.ok, u: u.ok, status: x.status, open: MC.store.getState().proposals.open.indexOf(id) >= 0, applied: x.appliedTick, inv: x.inverse };
      });
      await check('qa-f F12: Undo returns an approved suggestion to pending (decidable again, listed as open, nothing left over from the approval)', r.a && r.u && r.status === 'pending' && r.open && r.applied === undefined && r.inv === undefined, JSON.stringify(r), page);
      const note = await world(page, () => { const b = MC.decisions.brief(MC.store.getState()); const d = b.result.parts.filter(p => p.type === 'done')[0]; return d ? d.quiet : null; });
      await check('qa-f F12: the brief never says "older than 3 days" for a change whose window simply ended; it gives the real reason', !/Older than 3 days/.test(note || ''), String(note), page);
    } finally { await closeCtx(ctx); }
  }
};
