// One front door (QA round, Dec 15): the same typed command does the same thing on every agent surface, and the palette offers it too.
// Usage: node tools/fd-test.js
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/src="(js\/[^"?]+)(?:\?v=[^"]*)?"/g)].map(m => m[1]).filter(s => s.startsWith('js/core/') || s.startsWith('js/agents/') || s.startsWith('js/ai/'));
let fails = 0, passes = 0;
const check = (n, ok, d) => { if (ok) passes++; else { fails++; console.log('FAIL', n, d === undefined ? '' : d); } };
setTimeout(() => { console.log('FAIL timeout'); process.exit(2); }, 120000).unref();
(async () => {
  const ctx = { console, setTimeout, clearTimeout, performance: { now: () => Date.now() }, Math, Date, JSON, Float64Array, Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Map, Set, Promise };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const s of srcs) vm.runInContext(fs.readFileSync(path.join(root, s), 'utf8'), ctx, { filename: s });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/create.js'), 'utf8'), ctx, { filename: 'create.js' });   /* MC.create.parse: the palette's "new ..." words (pure) */
  const MC = ctx.MC;
  await MC.engine.boot({ seed: 'fernway', speed: 'pause', catchUp: true });
  const W = () => MC.store.getState(), T = MC.threads, K = MC.commands;
  const goal = MC.missions.list(W())[0];
  // the context each typing surface hands the router (captured from the app)
  const S = {
    home: { route: 'home', label: 'Home' },
    goals: { route: 'missions', part: 'lead', label: 'your goals', roleId: 'lead' },
    inbox: { route: 'approvals', part: 'lead', label: 'your Inbox', roleId: 'lead' },
    campaigns: { route: 'campaigns', part: 'lead', label: 'your campaigns', roleId: 'lead' },
    settings: { route: 'settings', part: 'lead', label: 'your settings', roleId: 'lead' },
    data: { route: 'data', part: 'data', label: 'your data', roleId: 'steward' },
    audiences: { route: 'audiences', part: 'draft', label: 'your audiences', roleId: 'audience' },
    content: { route: 'content', part: 'library', label: 'your library', roleId: 'copy' },
    results: { route: 'analytics', part: 'chart', label: 'your results', roleId: 'analyst' },
    goal: { route: 'goal', object: { kind: 'goal', id: goal.id }, label: goal.title, roleId: 'lead' }
  };
  const reply = (s, text) => T.reply(W(), { id: 'x', turns: [] }, text, T.cleanCtx(S[s]));
  const everywhere = (text, want, except) => {
    const got = Object.keys(S).filter(s => !(except || []).includes(s)).map(s => [s, reply(s, text).skillId]);
    const bad = got.filter(([, id]) => id !== want);
    check('"' + text + '" is ' + want + ' on every surface', !bad.length, JSON.stringify(bad));
  };
  everywhere('go to audiences', 'fd-go');
  everywhere('open the inbox', 'fd-go');
  everywhere('undo', 'fd-undo');
  everywhere('undo that', 'fd-undo');
  everywhere('help', 'fd-help');
  everywhere('what can you do', 'fd-help');
  everywhere('what needs my attention', 'fd-attention');
  everywhere('show me the decisions waiting', 'fd-attention');
  everywhere('approve all low-risk suggestions', 'fd-approve-all');
  everywhere('switch to dark mode', 'fd-theme');
  everywhere('connect sendgrid', 'fd-connect');
  everywhere('create a goal to get 200 newsletter sign-ups by January', 'fd-goal-new');
  everywhere('pause the win-back goal', 'fd-goal-pause');
  everywhere('resume the goal', 'fd-goal-resume');
  everywhere('what is a segment', 'fd-term');
  everywhere('explain the forecast', 'fd-explain');
  everywhere('how many people are in lapsed hikers', 'fd-count');
  everywhere('write an sms about free shipping this weekend', 'fd-create');
  everywhere('new campaign for a winter boots sale, 20% off, ends Sunday', 'fd-create');
  everywhere('how is the goal doing', 'fd-goals', ['goal']);
  check('a goal’s own thread answers how it is doing', reply('goal', 'how is the goal doing').skillId === 'goal-thread');

  // the commands carry what they do, the same descriptor the palette runs
  const cmdOf = (s, t) => (reply(s, t).result.parts.find(p => p.type === 'commands') || { items: [] }).items[0] || null;
  check('go to: navigates, at once', (c => c && c.auto && c.run.go && c.run.go.route === 'audiences')(cmdOf('data', 'go to audiences')));
  check('pause a goal: waits for a press and can be undone', (c => c && !c.auto && c.run.dispatch.type === 'mission/setStatus' && c.run.undoWith[0].payload.status === 'running')(cmdOf('results', 'pause the win-back goal')));
  check('undo: runs your newest Undo', (c => c && c.auto && c.run.undoLast)(cmdOf('home', 'undo')));
  check('approve all: opens the sheet, approves nothing', (c => c && c.run.approveAll && !c.run.dispatch)(cmdOf('content', 'approve all')));

  // page agents no longer answer anything with their one stock answer
  check('Audiences does not turn "pause" into an audience', reply('audiences', 'pause the win-back goal').skillId !== 'seg-converse');
  check('Results hands a question about audiences to the team', reply('results', 'how many people are in lapsed hikers').skillId !== 'chart-why');
  check('Data does not answer unrelated words with the field change', reply('data', 'trail runners who have not ordered in 60 days').skillId !== 'data-help');
  check('"why did revenue drop last week" gets the same answer on Home and Results', reply('home', 'why did revenue drop last week').result.text === reply('results', 'why did revenue drop last week').result.text);
  check('page skills still answer their own topic', reply('audiences', 'trail runners who have not ordered in 60 days').skillId === 'seg-converse' && reply('results', 'why did this move').skillId === 'chart-why' && reply('data', 'what changed in my data').skillId === 'data-help');
  check('a goal thread still steers the goal', /^goal-/.test(reply('goal', 'keep the discount under 10%').skillId || ''));
  { const nf = Object.keys(S).filter(s => !['goal', 'audiences', 'content'].includes(s)).map(s => [s, reply(s, 'asdf qwerty').result.text.slice(0, 40)]).filter(([, t]) => !/^I did not follow that\./.test(t)); check('not understood: the same honest reply on every surface', !nf.length, JSON.stringify(nf)); }
  check('a role you picked does not hand off', MC.ask.route(W(), 'three subject lines', { roleId: 'planner', route: 'home', pinned: true }).best === null);

  // builders keep their own words
  const b = T.cleanCtx({ route: 'content', builder: 'sms', label: 'SMS', fields: { body: 'Fernway: 20% off this weekend.' } });
  check('in a builder "undo" and "write an sms" stay with the builder', !/^fd-/.test(T.reply(W(), { id: 'x', turns: [] }, 'undo', b).skillId || '') && !/^fd-/.test(T.reply(W(), { id: 'x', turns: [] }, 'write an sms about boots', b).skillId || ''));
  check('in a builder "go to audiences" still goes', T.reply(W(), { id: 'x', turns: [] }, 'go to audiences', b).skillId === 'fd-go');

  // the palette offers the same commands
  const pal = t => K.parse(W(), t, { route: 'home' });
  check('palette: undo', pal('undo').some(x => x.run && x.run.undoLast));
  check('palette: approve all', pal('approve all low-risk').some(x => x.run && x.run.approveAll));
  check('palette: dark mode', pal('dark mode').some(x => x.run && x.run.theme === 'dark'));
  check('palette: what needs me', pal('what needs my attention').some(x => x.run && x.run.go && x.run.go.route === 'approvals'));
  check('palette: resume the goal finds the goal', pal('resume the goal').some(x => x.run && x.run.dispatch && x.run.dispatch.type === 'mission/setStatus'));

  // a command reply is pure: the same world and words give the same reply
  check('replies are deterministic', JSON.stringify(reply('home', 'what needs my attention')) === JSON.stringify(reply('home', 'what needs my attention')));
  console.log('fd-test: ' + (fails ? fails + ' failed, ' : '') + passes + ' checks passed');
  process.exit(fails ? 1 : 0);
})();
