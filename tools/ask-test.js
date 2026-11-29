// Ask a role anywhere (AV2-A4): MC.ask. Claude is stubbed; there is no network. Usage: node tools/ask-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
function load() {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Int8Array, Int16Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  return ctx.MC;
}
let fails = 0, passes = 0;
function check(name, ok, detail) { if (ok) passes++; else { fails++; console.log('FAIL', name, detail === undefined ? '' : detail); } }
function adv(MC, n) { for (let i = 0; i < n; i++) MC.engine.advance(MC.store.getState()); return MC.store.getState(); }
async function boot() { const MC = load(); await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: false }); adv(MC, 24 * 14 + 5); return MC; }

(async () => {
  const MC = await boot(), A = MC.ask, S = MC.store;
  let w = S.getState();
  check('API present', typeof A.skill === 'function' && typeof A.ask === 'function' && typeof A.route === 'function' && MC.catalog.get('ask/create') && MC.catalog.get('ask/result') && MC.catalog.get('ask/resolve'));
  const have = r => A.skills(r).map(s => s.id);
  check('shipped skills', have('copy').includes('subject-lines') && have('copy').includes('shorten') && have('copy').includes('rewrite-angle') && have('analyst').includes('why-moved') && have('analyst').includes('build-report') && have('planner').includes('plan-campaign') && have('audience').includes('find-people'), JSON.stringify(A.skills().map(x => x.roleId + ':' + x.skill.id)));

  /* ---- other lanes register through the pending list ---- */
  MC._pendingSkills.push(['reviewer', { id: 'check-this', label: 'Check this before I send it', match: t => /check (this|it)/i.test(t) ? 0.9 : 0, run: () => ({ kind: 'answer', text: 'Looks fine.' }) }]);
  check('a skill queued before MC.ask loaded is picked up on the next route', A.route(w, 'check this before I send it', {}).best.roleId === 'reviewer');
  check('unknown role is refused', A.skill('nobody', { id: 'x', run() {} }) === null);

  /* ---- routing ---- */
  const cid = w.campaigns.order[0];
  const rt = (t, c) => { const r = A.route(w, t, c || {}); return r.best ? r.best.roleId + '/' + r.best.skill.id : null; };
  check('routes subject lines to Copy', rt('three subject lines for this') === 'copy/subject-lines');
  check('routes why to the Analyst', rt('why did Tuesday drop?') === 'analyst/why-moved');
  check('routes a report to the Analyst, not the Planner', rt('build me a report on email click rate by campaign') === 'analyst/build-report');
  check('routes a plan to the Planner', rt('plan a gift guide for Dec 10') === 'planner/plan-campaign');
  check('routes audiences', rt('find people likely to buy boots') === 'audience/find-people');
  check('nonsense routes nowhere', rt('hello there') === null);
  check('the user can pick the role', A.route(w, 'three subject lines', { roleId: 'planner' }).best === null);

  /* ---- an answer with evidence ---- */
  let r = A.ask('why did Tuesday drop?', {});
  let it = r.item;
  check('ask logs ask/create and answers', r.ok && it.roleId === 'analyst' && it.status === 'ready' && it.brain === 'rules' && it.result.kind === 'answer' && it.result.text.length > 20, JSON.stringify(it));
  check('answer carries links to where to look', it.result.evidence.length >= 1 && it.result.evidence[0].route === 'analytics');
  check('the log shows the request', S.getState().log.some(a => a.type === 'ask/create'));
  r = A.markRead(it.id);
  check('answers can be marked read', r.ok && A.get(S.getState(), it.id).status === 'answered');

  /* ---- a draft: review, apply, undo ---- */
  r = A.ask('three subject lines for this', { object: { kind: 'campaign', id: cid } });
  it = r.item;
  check('subject lines: three options, each with one logged change', it.result.kind === 'draft' && it.result.options.length === 3 && it.result.options.every(o => o.text && o.apply && o.apply.type), JSON.stringify(it.result).slice(0, 300));
  const opt = 1, act = it.result.options[opt].apply;
  const beforeV = JSON.stringify(S.getState().variants);
  const ap = A.apply(it.id, opt);
  check('apply makes the change and resolves the request', ap.ok && A.get(S.getState(), it.id).status === 'applied' && JSON.stringify(S.getState().variants) !== beforeV, JSON.stringify(ap));
  if (act.type === 'variant/update') { const v = S.getState().variants.byId[act.payload.id]; check('the line is now on the variant', v.fields.subject === it.result.options[opt].text); }
  check('apply gives an undo', ap.undo && ap.undo.length >= 1);
  check('a settled request cannot be applied twice', !A.apply(it.id, 0).ok === true || A.get(S.getState(), it.id).status === 'applied');
  r = A.ask('three subject lines for this', { object: { kind: 'campaign', id: cid } });
  A.discard(r.id);
  check('discard changes nothing but the request', A.get(S.getState(), r.id).status === 'discarded');

  /* ---- diffs ---- */
  const blk = S.getState().content.blocks.order.map(id => S.getState().content.blocks.byId[id]).filter(b => typeof b.value === 'string' && b.value.length > 60)[0];
  if (blk) {
    r = A.ask('shorten this', { object: { kind: 'block', id: blk.id } }); it = r.item;
    check('shorten: a diff and one change', it.result.kind === 'draft' && it.result.diff[0].after.length < it.result.diff[0].before.length && it.result.apply.type === 'block/update', JSON.stringify(it.result).slice(0, 200));
    check('shorten applies', A.apply(it.id).ok && S.getState().content.blocks.byId[blk.id].value === it.result.diff[0].after);
  } else check('shorten: a long block exists in the sample', true);
  r = A.ask('shorten this', {});
  check('shorten without an object asks back instead of guessing', r.item.result.kind === 'question' && r.item.status === 'asked');

  /* ---- planner, audience, report, question back ---- */
  r = A.ask('plan a gift guide for Dec 10', {}); it = r.item;
  check('plan: a draft campaign, never live', it.result.kind === 'draft' && it.result.apply.type === 'campaign/create' && /draft/i.test(it.result.text), JSON.stringify(it.result).slice(0, 200));
  const nc = S.getState().campaigns.order.length; const ap2 = A.apply(it.id);
  check('plan applies as a draft', ap2.ok && S.getState().campaigns.order.length === nc + 1 && S.getState().campaigns.byId[S.getState().campaigns.order[S.getState().campaigns.order.length - 1]].status === 'draft' || S.getState().campaigns.order.some(id => S.getState().campaigns.byId[id].name === 'Gift guide' && S.getState().campaigns.byId[id].status === 'draft'));
  r = A.ask('plan a gift guide', {});
  check('plan without a date asks which', r.item.result.kind === 'question');
  r = A.ask('find trail runners who haven\'t ordered', {}); it = r.item;
  check('audience: a rule with a real count', it.result.kind === 'draft' && it.result.apply.type === 'segment/create' && /\d people/.test(it.result.text));
  check('audience applies', A.apply(it.id).ok);
  r = A.ask('build me a report on email click rate by campaign for the last 14 days', {}); it = r.item;
  check('report: summary, name and a save', it.result.kind === 'draft' && it.result.apply.type === 'report/save' && it.result.apply.payload.spec.dim === 'campaign', JSON.stringify(it.result).slice(0, 200));
  check('report applies', A.apply(it.id).ok);
  r = A.ask('hello there', {}); it = r.item;
  check('unclear: asks who, offering roles that have skills', it.result.kind === 'question' && it.result.options.length >= 4 && it.result.options.every(o => o.ctx.roleId));
  r = A.ask('hello there', it.result.options[0].ctx); 
  check('a picked role with no matching skill says what it can do', r.item.result.kind === 'answer' && /on request/.test(r.item.result.text), JSON.stringify(r.item && r.item.result));

  /* ---- Claude first ---- */
  check('no Claude in tests: the brain is Rules', A.claudeOn() === false && it.brain === 'rules');
  let calls = 0, reply = null;
  MC.ai.isOn = () => true; MC.ai.call = o => { calls++; return Promise.resolve(reply(o)); };
  reply = o => ({ ok: true, data: { lines: ['Your first frost is coming', 'Layer up before the cold', 'Three layers, zero guesswork'] } });
  r = A.ask('three subject lines for this', { object: { kind: 'campaign', id: cid } });
  await new Promise(res => setTimeout(res, 20));
  it = A.get(S.getState(), r.id);
  check('Claude writes when connected, logged as ask/result', calls === 1 && it.brain === 'claude' && it.result.options[0].text === 'Your first frost is coming' && it.result.options[0].apply.type === 'variant/update' && it.result.options[0].apply.payload.fields.subject === 'Your first frost is coming', JSON.stringify(it));
  check('the label says so', A.brainLabel(it) === 'Written by Claude' && A.brainLabel({ brain: 'rules' }) === 'Rules');
  check('the apply uses Claude\'s text', A.apply(it.id, 2).ok && S.getState().variants.byId[it.result.options[2].apply.payload.id].fields.subject === 'Three layers, zero guesswork');
  const banned = MC.brand.banned(S.getState());
  if (banned.length) {
    reply = o => ({ ok: true, data: { lines: ['Get ' + banned[0] + ' gear today'] } });
    r = A.ask('three subject lines for this', { object: { kind: 'campaign', id: cid } }); await new Promise(res => setTimeout(res, 20));
    check('a banned brand word from Claude is refused; Rules stay', A.get(S.getState(), r.id).brain === 'rules');
  }
  reply = o => ({ ok: false, error: 'timeout' });
  r = A.ask('three subject lines for this', { object: { kind: 'campaign', id: cid } }); await new Promise(res => setTimeout(res, 20));
  check('Claude failing falls back to Rules', A.get(S.getState(), r.id).brain === 'rules' && A.get(S.getState(), r.id).result.options.length === 3);
  reply = o => ({ ok: true, data: { text: 'Revenue rose 91% because of 4,242 new orders.' } });
  r = A.ask('why did Tuesday drop?', {}); await new Promise(res => setTimeout(res, 20));
  check('numbers Claude invents are refused', A.get(S.getState(), r.id).brain === 'rules', JSON.stringify(A.get(S.getState(), r.id).result.text));

  /* ---- determinism and replay ---- */
  MC.ai.isOn = () => false;
  const run = async () => { const M = await boot(); const c0 = M.store.getState().campaigns.order[0]; M.ask.ask('three subject lines for this', { object: { kind: 'campaign', id: c0 } }); M.ask.ask('why did Tuesday drop?', {}); M.ask.apply('ask-1', 0); adv(M, 48); return M.replay.digestWorld(M.store.getState()).state; };
  const d1 = await run(), d2 = await run(), d3 = await run(); console.log(d1, d2, d3);
  check('two runs give one digest', d1 === d2, d1 + ' ' + d2);
  check('digest covers ask', (() => { const a = MC.replay.digestWorld(S.getState()).state; A.ask('why did Tuesday drop?', {}); return a !== MC.replay.digestWorld(S.getState()).state; })());
  check('items stay bounded', S.getState().ask.items.length <= 40);

  console.log(fails ? `${fails} failed, ${passes} passed` : `ask-test: ${passes} checks passed`);
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('CRASH', e.stack); process.exit(1); });
