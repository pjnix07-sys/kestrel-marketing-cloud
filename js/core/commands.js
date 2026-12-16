/* Marketing Cloud - MC.commands: the command palette's brain, deep links, favourites, checklist, help and walkthrough data
   (Phase 7, lane N1: D13 palette that does things, D16 getting started, F24 search and navigation, F25 help).
   Everything in parse() and checklist() is a PURE function of the world passed in (never MC.store.getState()): the same world and the same
   words give the same candidates. A candidate carries a RUN DESCRIPTOR (plain data), not a closure: {dispatch:{type,payload}} goes through
   the logged catalog (so it is undoable and replays), {go:{route,focus}} navigates, {preview}, {goal}, {help}. run() executes a descriptor in
   the browser. New state is logged catalog actions: help/pin (favourites), help/setup (checklist dismissed or waived), help/walk (walkthrough
   progress); world.help = {pins:[{key,label,route,focus,by,tick}], setup:{dismissed,waived:{id:true}}, walk:{role:[stepId]}}.
   Recent items are a convenience kept in this browser (localStorage), like the theme: not workspace state, so not logged.
   Deep links: the focus of the open page is written to the address (#campaigns?mode=detail&id=c-3&tab=results) and restored on reload. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var K = MC.commands = MC.commands || {};
  var C = MC.catalog, assign = Object.assign;

  function G() { return MC.glossary; }
  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }
  function report(e) { if (window.console && console.error) console.error(e); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : b); }
  function low(s) { return String(s || '').toLowerCase(); }
  function words(s) { return low(s).replace(/[\u2019']/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean); }

  /* ======================= shortcuts: ONE list, shown in the palette beside each action and on Help's shortcuts page ======================= */
  K.GOTO = [
    { id: 'home', label: 'Home', route: 'home', key: 'h', words: 'home overview today' },
    { id: 'missions', label: 'Goals', route: 'missions', key: 'g', words: 'goals goal missions outcomes' },
    { id: 'plan', label: 'Goals: Budget and scenarios', route: 'plan', key: 'p', words: 'plan budget scenarios quarter envelope' },   /* P8-A: Plan is inside Goals */
    { id: 'approvals', label: 'Inbox', route: 'approvals', key: 'a', words: 'approvals asks decisions waiting inbox' },
    { id: 'data', label: 'Data', route: 'data', key: 'd', words: 'data model sources connections identity quality destinations governance fields' },   /* P8-A */
    { id: 'campaigns', label: 'Campaigns', route: 'campaigns', key: 'c', words: 'campaigns sends journeys programs offers' },
    { id: 'audiences', label: 'Audiences', route: 'audiences', key: 'u', words: 'audiences segments customers people profiles' },
    { id: 'content', label: 'Content', route: 'content', key: 'o', words: 'content messages blocks brand assets landing pages copy' },
    { id: 'analytics', label: 'Results', route: 'analytics', key: 'r', words: 'results analytics reports dashboards experiments explore numbers' },
    { id: 'agents', label: 'Agents', route: 'agents', key: 'e', words: 'agents team roster activity guardrails history' },
    { id: 'settings', label: 'Settings', route: 'settings', key: 's', words: 'settings preferences workspace appearance people access notifications' }
  ];
  K.SUB = [   // pages inside a page: [route, focus, label, words]
    ['analytics', { tab: 'reports' }, 'Results: Reports', 'reports report builder export'],
    ['analytics', { tab: 'dashboards' }, 'Results: Dashboards', 'dashboards dashboard tiles'],
    ['analytics', { tab: 'experiments' }, 'Results: Experiments', 'experiments tests ab holdout'],
    ['analytics', { tab: 'experiments' }, 'Results: Learnings', 'learnings learned lessons decisions tests'],   /* P8-G */
    ['analytics', { tab: 'explore' }, 'Results: Explore', 'explore funnels cohorts why'],
    ['analytics', { tab: 'funnels' }, 'Results: Funnels', 'funnels steps drop off conversion'],   /* P8-A */
    ['analytics', { tab: 'cohorts' }, 'Results: Cohorts', 'cohorts retention repeat'],
    ['analytics', { tab: 'alerts' }, 'Results: Alerts', 'alerts anomalies watch'],
    ['audiences', { tab: 'consent' }, 'Audiences: Consent and subscriptions', 'consent subscriptions suppressions preference topics unsubscribe'],
    ['campaigns', { mode: 'experiments' }, 'Campaigns: Experiments', 'experiments tests ab set up'],
    ['audiences', { tab: 'builder' }, 'Audiences: Builder', 'builder build audience segment rules'],
    ['audiences', { tab: 'profiles' }, 'Audiences: Customers', 'customers profiles people search'],
    ['audiences', { tab: 'overlap' }, 'Audiences: Overlap', 'overlap compare'],
    ['content', { tab: 'compose' }, 'Content: Compose', 'compose write message email sms push'],
    ['content', { tab: 'library' }, 'Content: Library', 'library blocks messages'],
    ['content', { tab: 'brand' }, 'Content: Brand book', 'brand book voice tone claims'],
    ['content', { tab: 'assets' }, 'Content: Images', 'assets images library'],
    ['content', { tab: 'landing' }, 'Content: Landing pages', 'landing pages web'],
    ['agents', { tab: 'guardrails' }, 'Agents: Guardrails', 'guardrails limits rules policy'],
    ['agents', { tab: 'history' }, 'Agents: History', 'history audit log changes'],
    ['agents', { tab: 'activity' }, 'Agents: Activity', 'activity feed what agents did'],
    ['settings', { section: 'people' }, 'Settings: People and access', 'people access roles permissions team'],
    ['settings', { section: 'notifications' }, 'Settings: Notifications', 'notifications alerts email digest'],
    ['settings', { section: 'appearance' }, 'Settings: Appearance and detail', 'appearance theme dark light detail simple'],
    ['settings', { section: 'measurement' }, 'Settings: Measurement', 'measurement attribution metrics definitions'],
    ['settings', { section: 'sending' }, 'Settings: Sending and domains', 'sending domains footer test send dsar']
  ];
  // [id, keys shown, what it does, where]. Chords: press the first key, then the second within a second and a half.
  K.SHORTCUTS = [
    { id: 'palette', keys: ['Ctrl K', '/'], text: 'Open the command palette: search anything and run actions', group: 'Everywhere' },
    { id: 'help', keys: ['?'], text: 'Help for this screen, shortcuts and the glossary', group: 'Everywhere' },
    { id: 'new-goal', keys: ['N'], text: 'Start a new goal', group: 'Everywhere' },
    { id: 'esc', keys: ['Esc'], text: 'Close a panel or the palette', group: 'Everywhere' },
    { id: 'goal-submit', keys: ['Ctrl Enter'], text: 'Review a goal from the goal box', group: 'Everywhere' }
  ].concat(K.GOTO.map(function (g) { return { id: 'go-' + g.id, keys: ['G then ' + g.key.toUpperCase()], text: 'Go to ' + g.label, group: 'Go to' }; })).concat([
    { id: 'pal-move', keys: ['Up', 'Down'], text: 'Move through palette results', group: 'In the palette' },
    { id: 'pal-run', keys: ['Enter'], text: 'Run the highlighted result', group: 'In the palette' },
    { id: 'pal-planner', keys: ['Shift Enter'], text: 'Give what you typed to the Planner as a goal or question', group: 'In the palette' },
    { id: 'pal-pin', keys: ['Alt P'], text: 'Pin or unpin the highlighted page or item as a favourite', group: 'In the palette' },
    { id: 'pal-clear', keys: ['Ctrl Backspace'], text: 'Clear what you typed', group: 'In the palette' }
  ]);
  K.shortcutFor = function (id) { for (var i = 0; i < K.SHORTCUTS.length; i++) if (K.SHORTCUTS[i].id === id) return K.SHORTCUTS[i].keys[0]; return ''; };
  K.gotoKey = function (letter) { for (var i = 0; i < K.GOTO.length; i++) if (K.GOTO[i].key === letter) return K.GOTO[i]; return null; };

  /* ======================= logged catalog actions (favourites, checklist, walkthrough progress) ======================= */
  function helpOf(w) { var h = w && w.help; return { pins: (h && h.pins) || [], setup: (h && h.setup) || { dismissed: false, waived: {} }, walk: (h && h.walk) || {} }; }
  K.helpOf = helpOf;
  function putHelp(world, patch) { world.help = assign({}, helpOf(world), patch); }
  var ROUTES_OK = ['home', 'missions', 'plan', 'approvals', 'campaigns', 'audiences', 'content', 'analytics', 'agents', 'settings', 'data'];   /* P8-A: + data */
  function cleanFocus(f) {
    var o = {};
    if (!isObj(f)) return o;
    Object.keys(f).sort().forEach(function (k) {
      var v = f[k];
      if (typeof v === 'string' && v.length <= 120) o[k] = v;
      else if (typeof v === 'number' && isFinite(v)) o[k] = v;
      else if (typeof v === 'boolean') o[k] = v;
    });
    return o;
  }
  if (C && C.define) {
    C.define('help/pin', {
      by: ['user'],
      label: 'Pin or unpin a favourite',
      entity: function () { return undefined; },
      validate: function (world, p, ctx) {
        if (!isObj(p) || typeof p.key !== 'string' || !p.key || p.key.length > 80) return 'Missing favourite.';
        if (typeof p.on !== 'boolean') return 'Say whether to pin or unpin.';
        var H = helpOf(world), who = ctx.by || null;
        var has = H.pins.some(function (x) { return x.key === p.key && (x.by || null) === who; });
        if (p.on) {
          if (typeof p.label !== 'string' || !p.label.trim() || p.label.length > 80) return 'Give the favourite a name.';
          if (ROUTES_OK.indexOf(p.route) < 0) return 'Unknown page.';
          if (has) return 'Already a favourite.';
          if (H.pins.filter(function (x) { return (x.by || null) === who; }).length >= 24) return 'Twenty-four favourites is the limit. Unpin one first.';
        } else if (!has) return 'That favourite is already gone.';
        return null;
      },
      reduce: function (world, p, ctx) {
        var H = helpOf(world), who = ctx.by || null;
        var rest = H.pins.filter(function (x) { return !(x.key === p.key && (x.by || null) === who); });
        if (p.on) rest = rest.concat([{ key: p.key, label: p.label.trim(), route: p.route, focus: cleanFocus(p.focus), kind: typeof p.kind === 'string' ? p.kind.slice(0, 20) : 'page', by: who, tick: ctx.tick }]);
        putHelp(world, { pins: rest });
      },
      inverse: function (world, p, ctx) {
        var H = helpOf(world), who = ctx.by || null;
        if (p.on) return [{ type: 'help/pin', payload: { key: p.key, on: false } }];
        var old = H.pins.filter(function (x) { return x.key === p.key && (x.by || null) === who; })[0];
        return old ? [{ type: 'help/pin', payload: { key: old.key, label: old.label, route: old.route, focus: old.focus, kind: old.kind, on: true } }] : [];
      },
      describe: function (world, p) { return p.on ? 'You pinned “' + p.label + '” as a favourite' : 'You unpinned a favourite'; }
    });
    C.define('help/setup', {
      by: ['user'],
      label: 'Getting started checklist',
      entity: function () { return undefined; },
      validate: function (world, p) {
        if (!isObj(p)) return 'Missing change.';
        if (p.dismissed !== undefined && typeof p.dismissed !== 'boolean') return 'Say whether to hide the checklist.';
        if (p.waive !== undefined) {
          if (!isObj(p.waive) || K.CHECK_IDS.indexOf(p.waive.id) < 0) return 'Unknown checklist item.';
          if (typeof p.waive.on !== 'boolean') return 'Say whether to skip or restore the item.';
        }
        if (p.dismissed === undefined && p.waive === undefined) return 'Nothing to change.';
        return null;
      },
      reduce: function (world, p) {
        var S = assign({ dismissed: false, waived: {} }, helpOf(world).setup), nw = assign({}, S.waived);
        if (p.waive) { if (p.waive.on) nw[p.waive.id] = true; else delete nw[p.waive.id]; }
        putHelp(world, { setup: { dismissed: p.dismissed !== undefined ? p.dismissed : !!S.dismissed, waived: nw } });
      },
      inverse: function (world, p) {
        var S = helpOf(world).setup, out = {};
        if (p.dismissed !== undefined) out.dismissed = !!S.dismissed;
        if (p.waive) out.waive = { id: p.waive.id, on: !!(S.waived && S.waived[p.waive.id]) };
        return [{ type: 'help/setup', payload: out }];
      },
      describe: function (world, p) { return p.waive ? 'You ' + (p.waive.on ? 'skipped' : 'restored') + ' a getting-started step' : 'You ' + (p.dismissed ? 'hid' : 'showed') + ' the getting-started checklist'; }
    });
    C.define('help/walk', {
      by: ['user'],
      label: 'Walkthrough progress',
      entity: function () { return undefined; },
      validate: function (world, p) {
        if (!isObj(p) || !K.WALKTHROUGHS[p.role]) return 'Unknown walkthrough.';
        if (p.reset === true) return null;
        var W = K.WALKTHROUGHS[p.role];
        if (!W.steps.some(function (s) { return s.id === p.step; })) return 'Unknown step.';
        return null;
      },
      reduce: function (world, p) {
        var walk = assign({}, helpOf(world).walk), cur = (walk[p.role] || []).slice();
        if (p.reset === true) cur = [];
        else if (cur.indexOf(p.step) < 0) cur.push(p.step);
        walk[p.role] = cur;
        putHelp(world, { walk: walk });
      },
      inverse: function (world, p) { return [{ type: 'help/walk', payload: { role: p.role, reset: true } }]; },
      describe: function (world, p) { return p.reset ? 'You restarted a walkthrough' : 'You finished a walkthrough step'; }
    });
  }

  /* ======================= getting-started checklist: complete when the data exists (UX standard rule 12) ======================= */
  K.CHECK_IDS = ['connect', 'import', 'brand', 'goal', 'launch'];
  // checklist(world, env?) -> {items:[{id,label,why,done,waived,go:{route,focus}}], done, total, dismissed}. env: {senders:n} (a connected sending address).
  K.checklist = function (w, env) {
    env = env || {};
    var H = helpOf(w), real = !!(w && w.meta && w.meta.real);
    var people = w && w.profiles ? w.profiles.n : 0;
    var camps = w && w.campaigns ? Object.keys(w.campaigns.byId).map(function (k) { return w.campaigns.byId[k]; }) : [];
    var missions = w && w.missions ? w.missions.order.length : 0;
    var launched = camps.some(function (c) { return c && (c.status === 'live' || c.status === 'completed'); });
    var rows = [
      { id: 'connect', label: 'Connect a source', why: 'Customers and orders come from your store or file. Messages go out from your sending address.', done: !real || people > 0 || (env.senders || 0) > 0, go: { route: 'settings', focus: { section: 'workspace' } } },
      { id: 'import', label: 'Import your customers', why: 'Audiences, results and the agents all start from real people.', done: people > 0, go: { route: 'audiences', focus: { tab: 'profiles' } } },
      { id: 'brand', label: 'Set your brand', why: 'Voice, claims and required wording keep every message on brand.', done: !!(w && w.brandBook), go: { route: 'content', focus: { tab: 'brand' } } },
      { id: 'goal', label: 'Set your first goal', why: 'One sentence is enough. The agents plan it and ask you before anything risky.', done: missions > 0, go: { route: 'missions', focus: null } },
      { id: 'launch', label: 'Launch your first campaign', why: 'The first send is the first real result.', done: launched, go: { route: 'campaigns', focus: { mode: 'board' } } }
    ];
    var done = 0;
    rows.forEach(function (r) { r.waived = !!(H.setup.waived && H.setup.waived[r.id]); if (r.done || r.waived) done++; });
    return { items: rows, done: done, total: rows.length, dismissed: !!H.setup.dismissed, complete: done === rows.length };
  };

  /* ======================= help for each screen: what it is for, and how to do its three main jobs ======================= */
  K.HELP = {
    home: { title: 'Home', purpose: 'What the agents are doing for you right now, and anything that needs your decision.', terms: ['goal', 'autonomy'],
      jobs: [{ text: 'See what the agents are working on and why', go: { route: 'home' } }, { text: 'Start a new goal in one sentence', act: 'new-goal' }, { text: 'Decide what is waiting for you', go: { route: 'approvals' } }] },
    missions: { title: 'Goals', purpose: 'Each goal is an outcome you handed the agents. You see the plan, the work and the decisions they need from you.', terms: ['goal', 'envelope', 'guardrail'],
      jobs: [{ text: 'Start a goal: describe the outcome, a deadline and any limits', act: 'new-goal' }, { text: 'Answer a question an agent asked you', go: { route: 'approvals' } }, { text: 'Steer or stop a goal from its page', go: { route: 'missions' } }] },
    plan: { title: 'Plan', purpose: 'Budget and timing for the quarter: what each goal may spend, and when campaigns run.', terms: ['envelope', 'pacing', 'scenario'],
      jobs: [{ text: 'Set the quarter budget and each goal\u2019s share', go: { route: 'plan' } }, { text: 'Try a what-if with a scenario before changing the plan', go: { route: 'plan', scroll: 'pl-scenarios' } }, { text: 'Move a campaign by dragging it, or focus it and press Enter then the arrow keys', go: { route: 'plan' } }] },
    approvals: { title: 'Inbox', purpose: 'Everything an agent wants to do that needs a person: what changes, for how many people, what it costs and whether it can be undone.', terms: ['reversible', 'autonomy', 'guardrail'],
      jobs: [{ text: 'Approve, edit or say not now to each request', go: { route: 'approvals' } }, { text: 'Undo something an agent already did', go: { route: 'agents', focus: { tab: 'history' } } }, { text: 'Choose what agents may do without asking', go: { route: 'settings', focus: { section: 'agents' } } }] },
    campaigns: { title: 'Campaigns', purpose: 'Every campaign the agents or you made: status, audience, messages, budget and results.', terms: ['journey', 'variant', 'cap', 'quiet-hours'],
      jobs: [{ text: 'Pause or resume a campaign: type \u201cpause\u201d and its name in the palette', act: 'palette:pause ' }, { text: 'Open a campaign to change its audience, messages or budget', go: { route: 'campaigns' } }, { text: 'Check that it is ready before it sends', go: { route: 'campaigns' } }] },
    audiences: { title: 'Audiences', purpose: 'Groups of customers. Describe who you mean in plain words and see how many people it is before you save.', terms: ['segment', 'static-list', 'suppression', 'consent'],
      jobs: [{ text: 'Make an audience from a sentence', act: 'palette:new audience of ' }, { text: 'Look up one customer and everything we know', go: { route: 'audiences', focus: { tab: 'profiles' } } }, { text: 'Compare how audiences overlap', go: { route: 'audiences', focus: { tab: 'overlap' } } }] },
    data: { title: 'Data', purpose: 'What you know about each customer, where it comes from, who may use it and where it goes. The Data Architect builds it and the Steward watches it.', terms: ['consent', 'segment'],   /* P8-D */
      jobs: [{ text: 'See what the model holds and add something to track', go: { route: 'data', focus: { tab: 'model' } } }, { text: 'Check each source: status, mapping and the last runs', go: { route: 'data', focus: { tab: 'sources' } } }, { text: 'Review fields that need a label before anything can use them', go: { route: 'data', focus: { tab: 'governance' } } }] },
    content: { title: 'Content', purpose: 'Messages and the blocks they are built from, your brand book, images and landing pages.', terms: ['variant', 'personalisation', 'ab-test'],
      jobs: [{ text: 'Write or ask for a message, then check it on a phone', act: 'palette:preview ' }, { text: 'Keep wording on brand with the brand book', go: { route: 'content', focus: { tab: 'brand' } } }, { text: 'Reuse a block across messages', go: { route: 'content', focus: { tab: 'library' } } }] },
    analytics: { title: 'Results', purpose: 'What happened and why, with every number linked to the people and sends behind it.', terms: ['lift', 'holdout', 'interval', 'attribution', 'significance'],
      jobs: [{ text: 'Read how goals and campaigns are doing', go: { route: 'analytics' } }, { text: 'Build a report or dashboard and share a link', go: { route: 'analytics', focus: { tab: 'reports' } } }, { text: 'Check whether a test has a clear winner', go: { route: 'analytics', focus: { tab: 'experiments' } } }] },
    agents: { title: 'Agents', purpose: 'The team: what each agent is for, what it did, its limits, and a history you can undo from.', terms: ['autonomy', 'guardrail', 'reversible'],
      jobs: [{ text: 'See what each agent did and why', go: { route: 'agents', focus: { tab: 'activity' } } }, { text: 'Change an agent\u2019s limits', go: { route: 'agents', focus: { tab: 'guardrails' } } }, { text: 'Undo a change from History', go: { route: 'agents', focus: { tab: 'history' } } }] },
    settings: { title: 'Settings', purpose: 'Your workspace, who can do what, how you are told about things, and how the product looks.', terms: ['autonomy', 'consent'],
      jobs: [{ text: 'Choose who can approve and change what', go: { route: 'settings', focus: { section: 'people' } } }, { text: 'Choose how and when you are told', go: { route: 'settings', focus: { section: 'notifications' } } }, { text: 'Pick a theme and how much detail to show', go: { route: 'settings', focus: { section: 'appearance' } } }] }
  };

  /* ======================= guided walkthroughs per role (steps open the real screen; progress is logged) ======================= */
  K.WALKTHROUGHS = {
    cmo: { id: 'cmo', role: 'Marketing lead', title: 'Run marketing by outcome', steps: [
      { id: 'goal', title: 'Hand over an outcome', text: 'Start with one sentence: what you want, by when, and any limits. The agents plan it and show you what they understood.', go: { route: 'missions' } },
      { id: 'plan', title: 'Set the budget', text: 'Plan shows what each goal may spend this quarter. Try a scenario before you change anything.', go: { route: 'plan' } },
      { id: 'decide', title: 'Make the real decisions', text: 'The inbox holds only what needs you: what changes, for how many people, the cost, and whether it can be undone.', go: { route: 'approvals' } },
      { id: 'results', title: 'Read the results', text: 'Results explains what moved and why. Every number links to the people and sends behind it.', go: { route: 'analytics' } },
      { id: 'limits', title: 'Set what agents may do alone', text: 'Pick, for each kind of action, whether agents ask first or act and tell you.', go: { route: 'settings', focus: { section: 'agents' } } }] },
    channel: { id: 'channel', role: 'Channel manager', title: 'Run campaigns', steps: [
      { id: 'board', title: 'See every campaign', text: 'The board shows status and what is next. Pause or resume from the palette by typing the name.', go: { route: 'campaigns', focus: { mode: 'board' } } },
      { id: 'audience', title: 'Choose who gets it', text: 'Describe the audience in plain words and check the count before you use it.', go: { route: 'audiences', focus: { tab: 'builder' } } },
      { id: 'ready', title: 'Check it is ready', text: 'Each campaign lists what is left before it can send, such as a test send and consent.', go: { route: 'campaigns' } },
      { id: 'cal', title: 'Place it in the calendar', text: 'Drag a campaign that has not started to move it, or use the keyboard.', go: { route: 'plan' } },
      { id: 'tests', title: 'Test and learn', text: 'Experiments tells you when a variant has a clear win, with the range it could be in.', go: { route: 'analytics', focus: { tab: 'experiments' } } }] },
    lifecycle: { id: 'lifecycle', role: 'Lifecycle marketer', title: 'Build lasting programs', steps: [
      { id: 'who', title: 'Define who enters', text: 'Audiences are groups that update as customers change. Save a fixed list when you need the same people every time.', go: { route: 'audiences' } },
      { id: 'journey', title: 'Build the journey', text: 'Open a campaign to see its steps, waits and branches, and what happens to people already in it.', go: { route: 'campaigns' } },
      { id: 'caps', title: 'Respect limits', text: 'Caps and quiet hours protect customers. A capped person is skipped and the skip is recorded.', go: { route: 'agents', focus: { tab: 'guardrails' } } },
      { id: 'customer', title: 'Look up a customer', text: 'One page shows everything we know about a person and why they got each message.', go: { route: 'audiences', focus: { tab: 'profiles' } } }] },
    content: { id: 'content', role: 'Content lead', title: 'Make messages that sound like you', steps: [
      { id: 'brand', title: 'Set the brand book', text: 'Voice, claims and required wording. Every draft is checked against it.', go: { route: 'content', focus: { tab: 'brand' } } },
      { id: 'compose', title: 'Write a message', text: 'Compose one message for every channel, or ask the copy agent for versions to compare.', go: { route: 'content', focus: { tab: 'compose' } } },
      { id: 'preview', title: 'See it as customers will', text: 'Preview on phone, tablet and desktop, light and dark, with a real customer filled in.', act: 'palette:preview ', go: { route: 'content', focus: { tab: 'compose' } } },
      { id: 'review', title: 'Send it for review', text: 'Reviewers approve or return it with comments. Changes keep a history you can go back to.', go: { route: 'approvals' } }] }
  };
  K.ROLE_OF_PERSONA = { admin: 'cmo', manager: 'channel', content: 'content', legal: 'content', reviewer: 'content', analyst: 'cmo' };
  K.walkProgress = function (w, role) {
    var W = K.WALKTHROUGHS[role], done = (helpOf(w).walk[role] || []).filter(function (id) { return W && W.steps.some(function (s) { return s.id === id; }); });
    return { done: done, total: W ? W.steps.length : 0, next: W ? W.steps.filter(function (s) { return done.indexOf(s.id) < 0; })[0] || null : null };
  };

  /* ======================= deep links: the focus of the open page <-> the address ======================= */
  var SKIP_KEYS = { n: 1, shareSpec: 1, schedule: 1, profileIdx: 1, dashId: 1, home: 1 };   /* P8: home = the rail's 'back to the area's start', never part of a link */   // transient, or already carried by the path
  var DEFAULT_FOCUS = null;
  function defaultFocus() {
    if (DEFAULT_FOCUS) return DEFAULT_FOCUS;
    try { DEFAULT_FOCUS = JSON.parse(JSON.stringify((MC.uiStore && MC.uiStore.getState().focus) || {})); } catch (e) { DEFAULT_FOCUS = {}; }
    return DEFAULT_FOCUS;
  }
  var NUMERIC = /^-?\d+(\.\d+)?$/;
  function encVal(v) {
    if (Array.isArray(v)) return 'a:' + v.map(function (x) { return encodeURIComponent(String(x)); }).join(',');
    if (typeof v === 'string' && (NUMERIC.test(v) || v === 'true' || v === 'false' || /^[ab]:/.test(v))) return 's:' + v;
    return String(v);
  }
  function decVal(s) {
    if (/^a:/.test(s)) return s.slice(2) ? s.slice(2).split(',').map(function (x) { var d = decodeURIComponent(x); return NUMERIC.test(d) ? +d : d; }) : [];
    if (/^s:/.test(s)) return s.slice(2);
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (NUMERIC.test(s)) return +s;
    return s;
  }
  // The query for a page's focus: only what differs from the default, only plain values, keys in a stable order.
  K.encodeFocus = function (route, focus) {
    var def = (defaultFocus()[route]) || {}, out = [];
    Object.keys(focus || {}).sort().forEach(function (k) {
      if (SKIP_KEYS[k]) return;
      if (k === 'tab' && focus[k] === 'overview') return;   /* P8-A: the Results default tab is not an address part */
      var v = focus[k], d = def[k], ok = false;
      if (typeof v === 'string') ok = v.length > 0 && v.length <= 120;
      else if (typeof v === 'number') ok = isFinite(v);
      else if (typeof v === 'boolean') ok = true;
      else if (Array.isArray(v)) ok = v.length > 0 && v.length <= 20 && v.every(function (x) { return (typeof x === 'string' && x.length <= 60) || (typeof x === 'number' && isFinite(x)); });
      if (!ok) return;
      if (JSON.stringify(v) === JSON.stringify(d)) return;
      if (v === null || v === undefined) return;
      out.push(encodeURIComponent(k) + '=' + encodeURIComponent(encVal(v)));
    });
    return out.join('&');
  };
  K.parseQuery = function (q) {
    var o = {};
    String(q || '').split('&').forEach(function (kv) {
      if (!kv) return;
      var i = kv.indexOf('='), k, v;
      try { k = decodeURIComponent(i < 0 ? kv : kv.slice(0, i)); v = i < 0 ? '' : decodeURIComponent(kv.slice(i + 1)); } catch (e) { return; }
      if (k && !SKIP_KEYS[k] && /^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(k)) o[k] = v;
    });
    return o;
  };
  // The focus patch an address query restores. Keys are checked against the shape of the page's default focus when it has one.
  K.decodeFocus = function (route, q) {
    var raw = K.parseQuery(q), def = defaultFocus()[route] || {}, out = {};
    Object.keys(raw).forEach(function (k) {
      if (k === 'help' || k === 'term') return;
      var v = decVal(raw[k]);
      if (k in def && def[k] !== null && def[k] !== undefined && typeof def[k] !== typeof v && !(Array.isArray(def[k]) && Array.isArray(v))) return;
      out[k] = v;
    });
    return out;
  };
  K.HASH_OF = { approvals: 'inbox', agents: 'agents', missions: 'goals', analytics: 'results' };   /* P8-A (NAV-2): the address says what the screen says; old words still resolve below */
  var OLD_HASH = { inbox: 'approvals', team: 'agents', goals: 'missions', results: 'analytics', plan: 'missions' };
  K.routeOfHash = function (seg) { return OLD_HASH[seg] || seg; };
  // Splits '#campaigns/x?mode=detail' -> {path:'campaigns/x', route:'campaigns', query:'mode=detail'}.
  K.splitHash = function (h) {
    h = String(h || '').replace(/^#/, '');
    var i = h.indexOf('?'), path = i < 0 ? h : h.slice(0, i), query = i < 0 ? '' : h.slice(i + 1);
    var seg = path.split('/')[0];
    return { path: path, route: K.routeOfHash(seg) || 'home', query: query };
  };
  // The full hash for the state shown: keeps the path the router wrote and adds the query.
  K.hashFor = function (route, path, focus, help) {
    var seg = K.HASH_OF[route] || route, p = path && path.split('/')[0] === seg ? path : seg;
    var q = K.encodeFocus(route, focus);
    if (help && help.open) q += (q ? '&' : '') + 'help=' + encodeURIComponent(help.tab || 'screen') + (help.term ? '&term=' + encodeURIComponent(help.term) : '');
    return '#' + p + (q ? '?' + q : '');
  };

  // Applies an address query to the open page's focus (and opens Help when the address says so). Called by the router on load and on hashchange.
  K.restore = function (hash) {
    var s = K.splitHash(hash);
    if (!s.query) return;
    var raw = K.parseQuery(s.query), patch = K.decodeFocus(s.route, s.query);
    if (Object.keys(patch).length && MC.uiStore) MC.uiStore.setFocus(s.route, patch);
    if (raw.help && MC.uiStore) MC.uiStore.set({ drawer: 'help', helpTab: raw.help, helpTerm: raw.term || null });
  };

  /* ======================= recents (this browser only) ======================= */
  var RKEY = 'mc.recents.v1';
  K.recents = function () {
    try { var raw = window.localStorage && window.localStorage.getItem(RKEY), a = raw ? JSON.parse(raw) : []; return Array.isArray(a) ? a.filter(function (x) { return isObj(x) && typeof x.key === 'string' && typeof x.label === 'string'; }).slice(0, 8) : []; } catch (e) { return []; }
  };
  K.pushRecent = function (r) {
    if (!r || !r.key) return;
    try {
      var list = K.recents().filter(function (x) { return x.key !== r.key; });
      list.unshift({ key: r.key, label: String(r.label || '').slice(0, 80), sub: String(r.sub || '').slice(0, 80), kind: r.kind || 'page', run: r.run || null, text: r.text || null });
      if (window.localStorage) window.localStorage.setItem(RKEY, JSON.stringify(list.slice(0, 8)));
    } catch (e) { /* storage unavailable: a convenience only */ }
  };
  K.clearRecents = function () { try { if (window.localStorage) window.localStorage.removeItem(RKEY); } catch (e) { /* ignore */ } };

  /* ======================= parse: words -> candidates with typed arguments ======================= */
  var STOP = { the: 1, a: 1, an: 1, my: 1, our: 1, campaign: 1, campaigns: 1, message: 1, email: 1, sms: 1, text: 1, push: 1, scenario: 1, audience: 1, of: 1, to: 1, goal: 1 };
  function significant(s) { return words(s).filter(function (x) { return !STOP[x]; }); }
  // Best-matching named things: every word you typed must appear in the name; shorter names and earlier matches rank higher.
  function matchNamed(list, text, nameOf) {
    var ws = significant(text);
    if (!ws.length) return [];
    return list.map(function (x) {
      var n = low(nameOf(x)), nw = words(nameOf(x)), s = 0, ok = true;
      ws.forEach(function (wd) {
        var at = nw.indexOf(wd);
        if (at >= 0) s += 20 - Math.min(at, 10);
        else if (nw.some(function (z) { return z.indexOf(wd) === 0; })) s += 10;
        else if (n.indexOf(wd) >= 0) s += 4;
        else ok = false;
      });
      return ok ? { x: x, s: s - Math.min(nw.length, 12) * 0.1 } : null;
    }).filter(Boolean).sort(function (a, b) { return b.s - a.s || (low(nameOf(a.x)) < low(nameOf(b.x)) ? -1 : 1); }).map(function (r) { return r.x; });
  }
  K.matchNamed = matchNamed;
  function campaignsOf(w) { return w && w.campaigns ? (w.campaigns.order || Object.keys(w.campaigns.byId)).map(function (id) { return w.campaigns.byId[id]; }).filter(Boolean) : []; }
  function peopleN(n) { return MC.fmt && MC.fmt.num ? MC.fmt.num(n) : String(n); }
  var DEVICE_WORDS = { phone: 'phone', mobile: 'phone', iphone: 'ios', android: 'android', ios: 'ios', tablet: 'tablet', ipad: 'tablet', desktop: 'desktop', laptop: 'desktop', computer: 'desktop' };
  var CH_WORDS = { email: 'email', sms: 'sms', text: 'sms', push: 'push', social: 'social', web: 'web' };
  function deviceFor(channel, word) {
    var d = DEVICE_WORDS[word] || 'phone';
    if (channel === 'sms' || channel === 'push') return d === 'android' ? 'android' : 'ios';
    if (d === 'ios' || d === 'android') return 'phone';
    return d;
  }
  function item(o) { return assign({ kind: 'action', group: 'Do', sub: '', shortcut: '', score: 50 }, o); }
  function scenarioLetter(i) { return String.fromCharCode(65 + i); }

  // "who didn't order" reads the way the audience builder's own vocabulary does ("haven't ordered": no order in a long while).
  function audienceWords(text) {
    return String(text || '').replace(/\b(?:didn['\u2019]?t|did not|never|haven['\u2019]?t|have not|hasn['\u2019]?t|has not|don['\u2019]?t|do not)\s+(?:order(?:ed)?|buy|bought|purchase[d]?)\b(?:\s+(?:anything|yet|recently))?/gi, 'haven\u2019t ordered');
  }
  var Q_START = /^(how|what|why|when|where|which|who|can|could|should|is|are|does|do|will|would)\b/i;
  K.isQuestion = function (t) { t = String(t || '').trim(); return /\?\s*$/.test(t) || Q_START.test(t); };

  K.parse = function (w, raw, ctx) {
    ctx = ctx || {};
    var text = String(raw || '').replace(/\s+/g, ' ').trim(), t = low(text), out = [], m;
    if (!text) return out;
    var S = MC.segments, frozen = !!(w && w.freeze && w.freeze.on);

    /* stop / resume everything */
    if ((m = /^(?:stop|pause|freeze|halt)\s+(?:everything|all|all sends|all campaigns|sending)\b/.exec(t))) {
      out.push(item({ id: 'freeze-on', title: 'Stop everything', score: 120, shortcut: '', keys: '',
        sub: frozen ? 'Everything is already stopped.' : 'Sends stop and agent changes are held. Resume puts them back; nothing missed is replayed.',
        reversible: true, disabled: frozen ? 'Everything is already stopped.' : null, run: { dispatch: { type: 'workspace/freeze', payload: { on: true, reason: 'Stopped from the palette' } }, then: { go: { route: 'home' } }, say: 'Everything is stopped.' } }));
    } else if ((m = /^(?:resume|restart|unfreeze|continue)\s+(?:everything|all|all sends|all campaigns|sending)\b/.exec(t))) {
      out.push(item({ id: 'freeze-off', title: 'Resume everything', score: 120, sub: frozen ? 'Sends and goal steps carry on from now. Held changes return to the inbox.' : 'Nothing is stopped.',
        reversible: true, disabled: frozen ? null : 'Nothing is stopped.', run: { dispatch: { type: 'workspace/freeze', payload: { on: false } }, say: 'Everything is running again.' } }));
    }
    /* pause / resume one campaign */
    else if ((m = /^(pause|stop|hold|resume|restart|unpause|continue|start)\s+(.+)$/.exec(t)) && !/^(everything|all)\b/.test(m[2])) {
      var verb = /^(pause|stop|hold)$/.test(m[1]) ? 'pause' : 'resume';
      var hits = matchNamed(campaignsOf(w), m[2], function (c) { return c.name; });
      hits.slice(0, 3).forEach(function (c, i) {
        var from = verb === 'pause' ? 'live' : 'paused', ok = c.status === from;
        var why = ok ? null : (verb === 'pause' ? (c.status === 'paused' ? c.name + ' is already paused.' : c.name + ' is ' + c.status + ', so there is nothing to pause.') : (c.status === 'live' ? c.name + ' is already live.' : c.name + ' is ' + c.status + ', so it can\u2019t be resumed.'));
        out.push(item({ id: verb + ':' + c.id, title: (verb === 'pause' ? 'Pause ' : 'Resume ') + c.name, score: 110 - i, subject: c.id,
          sub: why || (verb === 'pause' ? 'Live now. Sends stop at once and nobody is dropped. Resume restarts them.' : 'Paused now. Sends restart from now; missed sends are not replayed.'),
          reversible: true, undoWindow: 'Undo any time with ' + (verb === 'pause' ? 'Resume' : 'Pause'), disabled: why,
          run: { dispatch: { type: 'campaign/setStatus', payload: { id: c.id, status: verb === 'pause' ? 'paused' : 'live' } }, then: { go: { route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'overview' } } }, say: (verb === 'pause' ? 'Paused ' : 'Resumed ') + c.name + '.' } }));
      });
      if (!hits.length) out.push(item({ id: verb + ':none', title: (verb === 'pause' ? 'Pause ' : 'Resume ') + '\u201c' + m[2] + '\u201d', score: 90, disabled: 'No campaign matches \u201c' + m[2] + '\u201d.', sub: 'No campaign matches \u201c' + m[2] + '\u201d. Try part of its name.', run: null }));
    }

    /* AV2-A4: a bare verb offers the matching actions with the likely objects, ahead of the Planner fallback; archive and restore take a name too */
    if ((m = /^(pause|stop|hold|resume|restart|unpause|continue|archive|restore|preview)$/.exec(t))) {
      var bv = m[1], camps = campaignsOf(w), B = MC.bulk, isArch = function (c) { return !!(B && B.isArchived && B.isArchived(w, 'campaign', c.id)); };
      if (/^(pause|stop|hold)$/.test(bv)) {
        camps.filter(function (c) { return c.status === 'live' && !isArch(c); }).slice(0, 3).forEach(function (c, i) {
          out.push(item({ id: 'pause:' + c.id, title: 'Pause ' + c.name, score: 112 - i, subject: c.id, sub: 'Live now. Sends stop at once and nobody is dropped. Resume restarts them.', reversible: true, undoWindow: 'Undo any time with Resume',
            run: { dispatch: { type: 'campaign/setStatus', payload: { id: c.id, status: 'paused' } }, then: { go: { route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'overview' } } }, say: 'Paused ' + c.name + '.' } }));
        });
        out.push(item({ id: 'pause:pick', title: 'Pause a campaign\u2026', score: 100, sub: 'Type part of its name.', run: { palette: 'pause ' } }));
        if (bv === 'stop' && !frozen) out.push(item({ id: 'freeze-on', title: 'Stop everything', score: 98, sub: 'Sends stop and agent changes are held. Resume puts them back; nothing missed is replayed.', reversible: true, run: { dispatch: { type: 'workspace/freeze', payload: { on: true, reason: 'Stopped from the palette' } }, then: { go: { route: 'home' } }, say: 'Everything is stopped.' } }));
      } else if (/^(resume|restart|unpause|continue)$/.test(bv)) {
        if (frozen) out.push(item({ id: 'freeze-off', title: 'Resume everything', score: 114, sub: 'Sends and goal steps carry on from now. Held changes return to the inbox.', reversible: true, run: { dispatch: { type: 'workspace/freeze', payload: { on: false } }, say: 'Everything is running again.' } }));
        camps.filter(function (c) { return c.status === 'paused' && !isArch(c); }).slice(0, 3).forEach(function (c, i) {
          out.push(item({ id: 'resume:' + c.id, title: 'Resume ' + c.name, score: 112 - i, subject: c.id, sub: 'Paused now. Sends restart from now; missed sends are not replayed.', reversible: true, undoWindow: 'Undo any time with Pause',
            run: { dispatch: { type: 'campaign/setStatus', payload: { id: c.id, status: 'live' } }, then: { go: { route: 'campaigns', focus: { mode: 'detail', id: c.id, tab: 'overview' } } }, say: 'Resumed ' + c.name + '.' } }));
        });
        out.push(item({ id: 'resume:pick', title: 'Resume a campaign\u2026', score: 100, sub: 'Type part of its name.', run: { palette: 'resume ' } }));
      } else if (bv === 'archive' || bv === 'restore') {
        var want = bv === 'archive' ? function (c) { return !isArch(c) && c.status !== 'live'; } : isArch;
        camps.filter(want).slice(0, 3).forEach(function (c, i) {
          out.push(item({ id: bv + ':' + c.id, title: (bv === 'archive' ? 'Archive ' : 'Restore ') + c.name, score: 112 - i, subject: c.id, sub: bv === 'archive' ? 'Hidden from lists. Nothing is deleted; Show archived brings it back.' : 'Back in the lists.', reversible: true, undoWindow: 'Undo any time',
            run: { dispatch: { type: 'bulk/apply', payload: { kind: 'campaign', op: bv, ids: [c.id] } }, say: (bv === 'archive' ? 'Archived ' : 'Restored ') + c.name + '.' } }));
        });
        out.push(item({ id: bv + ':pick', title: (bv === 'archive' ? 'Archive' : 'Restore') + ' a campaign\u2026', score: 100, sub: 'Type part of its name.', run: { palette: bv + ' ' } }));
      } else if (bv === 'preview') {
        camps.filter(function (c) { return !isArch(c); }).slice(0, 3).forEach(function (c, i) {
          var pv = K.parse(w, 'preview ' + c.name + ' on phone', ctx).filter(function (x) { return /^preview:/.test(x.id) && !x.disabled; })[0];
          if (pv) { pv.score = 112 - i; out.push(pv); }
        });
        out.push(item({ id: 'preview:pick', title: 'Preview a message\u2026', score: 100, sub: 'Type part of its name; it opens on a phone unless you add a device.', run: { palette: 'preview ' } }));
      }
    } else if ((m = /^(archive|restore)\s+(.+)$/.exec(t))) {
      var av = m[1], B2 = MC.bulk, ah = matchNamed(campaignsOf(w), m[2], function (c) { return c.name; });
      ah.slice(0, 3).forEach(function (c, i) {
        var arch = !!(B2 && B2.isArchived && B2.isArchived(w, 'campaign', c.id)), why = av === 'archive' ? (arch ? c.name + ' is already archived.' : (c.status === 'live' ? c.name + ' is live. Pause it first.' : null)) : (arch ? null : c.name + ' is not archived.');
        out.push(item({ id: av + ':' + c.id, title: (av === 'archive' ? 'Archive ' : 'Restore ') + c.name, score: 110 - i, subject: c.id, disabled: why, sub: why || (av === 'archive' ? 'Hidden from lists. Nothing is deleted; Show archived brings it back.' : 'Back in the lists.'), reversible: true, undoWindow: 'Undo any time',
          run: { dispatch: { type: 'bulk/apply', payload: { kind: 'campaign', op: av, ids: [c.id] } }, say: (av === 'archive' ? 'Archived ' : 'Restored ') + c.name + '.' } }));
      });
      if (!ah.length) out.push(item({ id: av + ':none', title: (av === 'archive' ? 'Archive ' : 'Restore ') + '\u201c' + m[2] + '\u201d', score: 90, disabled: 'No campaign matches \u201c' + m[2] + '\u201d.', sub: 'No campaign matches \u201c' + m[2] + '\u201d. Try part of its name.', run: null }));
    }

    /* duplicate / clone / copy a campaign: opens the planner with its brief (the one meaning of Duplicate on every surface) */
    if ((m = /^(?:duplicate|clone|copy)\s+(.+)$/.exec(t)) && !/^(everything|all)\b/.test(m[1])) {
      var dh = matchNamed(campaignsOf(w), m[1], function (c) { return c.name; });
      dh.slice(0, 3).forEach(function (c, i) {
        out.push(item({ id: 'duplicate:' + c.id, title: 'Duplicate ' + c.name, score: 110 - i, subject: c.id, sub: 'Opens the planner with this brief. Nothing is created until you create it.', reversible: true, undoWindow: 'Nothing changes until you create it',
          run: { duplicate: c.id } }));
      });
    }

    /* AV2-A4: ask a role ("ask copy for three subject lines", "ask the analyst why Tuesday dropped") offers the Ask panel with the role chosen or routed */
    if ((m = /^ask\s+(?:the\s+)?(?:(lead|planner|lifecycle(?:\s+manager)?|audience(?:\s+strategist)?|copy(?:\s+drafter)?|designer|reviewer|experiment(?:s|\s+lead)?|pacer|budget\s+pacer|analyst|steward)\s+)?(?:for\s+|to\s+|about\s+)?(.*)$/.exec(t)) || (K.isQuestion(t) && t.length >= 8 && (m = [t, null, t]))) {
      var who = m[1] ? m[1].replace(/\s.*$/, '').replace(/^experiments?$/, 'experiments').replace(/^budget$/, 'pacer') : null, rest2 = (m[2] || '').trim();
      if (MC.ask && MC.ask.route && (rest2.length >= 3 || who)) {
        var rtq = MC.ask.route(w, rest2 || t, who ? { roleId: who === 'audience' ? 'audience' : who } : {});
        var rl = rtq.best ? rtq.best.roleId : (who || null);
        if (rl) out.push(item({ id: 'ask:' + rl + ':' + rest2, kind: 'ask', group: 'Ask', title: 'Ask ' + MC.ask.roleName(rl) + (rest2 ? ': ' + rest2 : ''), score: rtq.best ? 100 + Math.round(rtq.best.score * 10) : 96,
          sub: rtq.best ? String(rtq.best.skill.label).replace(/[?.\u2026]+$/, '') + '. You review the result before anything changes.' : 'Opens Ask so you can say what you want.', run: { ask: { text: rest2, roleId: rl } } }));
      }
    }

    /* new audience of <people described in words> */
    if ((m = /^(?:(?:new|create|make|build|add)\s+(?:an?\s+)?)?(?:audience|segment)s?\s*(?:of|for|with|who|that|:)?\s*(.*)$/i.exec(text)) && (/^(new|create|make|build|add)\b/.test(t) || /^(audience|segment)s?\s+(of|for|with|who|that|:)/.test(t))) {
      var desc = m[1].trim();
      if (desc.length >= 3 && S && S.parse) {
        var res = null; try { res = S.parse(audienceWords(desc), w); } catch (e) { res = null; }
        if (res && res.rule && res.rule.items.length && res.matched.length) {
          var cnt = 0; try { cnt = S.evaluate(w, res.rule).count; } catch (e2) { cnt = 0; }
          var nm = (S.nameFor && S.nameFor(res.rule, w)) || desc.slice(0, 40);
          nm = nm.slice(0, 60);
          var read = S.describe ? S.describe(res.rule, w) : desc;
          out.push(item({ id: 'audience:new', title: 'New audience: ' + nm, score: 112, count: cnt,
            sub: peopleN(cnt) + ' people now. Reads as: ' + read + '.' + (res.ignored.length ? ' Not understood and left out: ' + res.ignored.slice(0, 4).join(' ') + '.' : ''),
            reversible: true, undoWindow: 'Undo removes it',
            run: { dispatch: { type: 'segment/create', payload: { segment: { name: nm, rule: res.rule } } }, createdFocus: { route: 'audiences', key: 'segmentId', focus: { tab: 'segments' } }, say: 'Created the audience \u201c' + nm + '\u201d with ' + peopleN(cnt) + ' people.' } }));
        } else {
          out.push(item({ id: 'audience:none', title: 'New audience', score: 90, disabled: 'Say who is in it, for example \u201cnew audience of trail runners who didn\u2019t order\u201d.', sub: 'Say who is in it, for example \u201cnew audience of trail runners who didn\u2019t order\u201d.', run: null }));
        }
      } else {
        out.push(item({ id: 'audience:help', title: 'New audience', score: 85, sub: 'Add who is in it: \u201cnew audience of trail runners who didn\u2019t order\u201d.', run: { go: { route: 'audiences', focus: { tab: 'builder' } } } }));
      }
    }

    /* preview <message or campaign> on <device> */
    var tPrev = t;   /* AV2-A4: "preview welcome" without a device means the phone */
    if (/^preview\s+\S/.test(t) && !/\b(?:on|in|for)\s+(?:an?\s+|the\s+)?(?:phone|mobile|iphone|android|ios|tablet|ipad|desktop|laptop|computer)\b/.test(t)) tPrev = t + ' on phone';
    if ((m = /^(?:preview|show|see|view|check)\s+(.+?)\s+(?:on|in|for)\s+(?:an?\s+|the\s+)?(phone|mobile|iphone|android|ios|tablet|ipad|desktop|laptop|computer)\b/.exec(tPrev))) {
      var K2 = MC.content, msgs = K2 && w && w.content && w.content.messages ? K2.messages(w) : [];
      var chm = null, nameWords = m[1].split(' ').filter(function (x) { if (CH_WORDS[x]) { chm = CH_WORDS[x]; return false; } return true; }).join(' ');
      var devName = (m[2] === 'iphone' || m[2] === 'ipad') ? m[2] : (DEVICE_WORDS[m[2]] === 'ios' ? 'phone' : DEVICE_WORDS[m[2]] || m[2]);
      var cands = matchNamed(msgs, nameWords, function (x) { return x.name; }).slice(0, 3).map(function (x) { return { kind: 'message', id: x.id, name: x.name, ch: chm || 'email' }; });
      matchNamed(campaignsOf(w), nameWords, function (c) { return c.name; }).slice(0, 3).forEach(function (c) {
        var ch = chm && (c.channels || []).indexOf(chm) >= 0 ? chm : (chm ? null : ((c.channels || [])[0] || 'email'));
        if (ch) cands.push({ kind: 'campaign', id: c.id, name: c.name, ch: ch });
      });
      cands.slice(0, 4).forEach(function (x, i) {
        var dev = deviceFor(x.ch, m[2]), req = { channel: x.ch, device: dev };
        if (x.kind === 'message') req.messageId = x.id;
        else {
          var vs = Object.keys(w.variants.byId).sort().map(function (id) { return w.variants.byId[id]; }).filter(function (v) { return v.campaignId === x.id && v.channel === x.ch; });
          var v0 = vs.filter(function (v) { return v.status === 'live'; })[0] || vs[0];
          if (!v0) return;
          req.variantId = v0.id; req.campaignId = x.id;
        }
        out.push(item({ id: 'preview:' + x.kind + ':' + x.id, title: 'Preview ' + x.name + ' on ' + devName, score: 111 - i, reversible: true, undoWindow: 'Nothing changes',
          sub: (x.kind === 'campaign' ? 'Campaign, ' : 'Message, ') + (x.ch === 'sms' ? 'SMS' : x.ch) + ', filled in with a real customer. Nothing is sent.', run: { preview: req } }));
      });
      if (!out.some(function (o) { return /^preview:/.test(o.id); })) out.push(item({ id: 'preview:none', title: 'Preview a message', score: 90, disabled: 'No message or campaign matches \u201c' + nameWords + '\u201d.', sub: 'No message or campaign matches \u201c' + nameWords + '\u201d. Try part of its name.', run: null }));
    }

    /* open plan scenario B */
    if ((m = /^(?:open|show|go to|see|view)\s+(?:the\s+)?plan\s+scenario\s*(.*)$/.exec(t)) || (m = /^(?:open|show|go to|see|view)\s+(?:the\s+)?scenario\s+(.+)$/.exec(t))) {
      var scs = (w && w.plan && w.plan.scenarios) || [], key = m[1].trim(), sc = null, si = -1;
      if (key) {
        if (/^[a-f]$/.test(key)) { si = key.charCodeAt(0) - 97; sc = scs[si] || null; }
        else { var nm2 = matchNamed(scs, key, function (x) { return x.name; }); sc = nm2[0] || null; si = sc ? scs.indexOf(sc) : -1; }
      }
      if (sc) out.push(item({ id: 'scenario:' + sc.id, title: 'Open Plan scenario ' + scenarioLetter(si) + ': ' + sc.name, score: 112, reversible: true, undoWindow: 'Nothing changes',
        sub: 'Opens it in Plan, with its budgets next to the current plan. The plan itself does not change.', run: { go: { route: 'plan', focus: { scenario: sc.id }, scroll: 'pl-scenarios' } } }));
      else out.push(item({ id: 'scenario:none', title: 'Open Plan scenarios', score: 100, sub: key ? 'There is no scenario \u201c' + key + '\u201d yet. ' + (scs.length ? 'There ' + (scs.length === 1 ? 'is 1 scenario' : 'are ' + scs.length + ' scenarios') + ': A to ' + scenarioLetter(scs.length - 1) + '.' : 'Save one from Plan.') : 'Compare budgets without touching the plan.',
        run: { go: { route: 'plan', scroll: 'pl-scenarios' } } }));
    }

    /* P9-A (G-11): "new sms 20% off winter layers", "design an email ...", "new form", "publish site": a filled draft, shown before anything is saved */
    var cr = MC.create && MC.create.parse ? MC.create.parse(text) : null;
    if (!cr && /^publish\s+(?:the\s+|my\s+)?(?:site|website)\b/i.test(text)) cr = { type: 'site', brief: '' };
    if (cr) {
      var ct = MC.create.typeOf(cr.type);
      out.push(item({ id: 'create:' + cr.type, title: cr.brief ? 'Draft: ' + ct.label + ' ' + cr.brief : 'New ' + ct.label.toLowerCase(), score: 113, reversible: true, undoWindow: 'Nothing is saved until you save it',
        sub: cr.brief ? (ct.kind ? 'The Designer drafts it from your sentence and opens it in the studio. Nothing is saved or sent until you say so.' : 'Opens the ' + ct.label.toLowerCase() + ' creator with your sentence.') : ct.note + '. Add what it is for to get a filled draft.',
        run: { create: { type: cr.type, brief: cr.brief } } }));
    }

    /* new goal <words> */
    if ((m = /^(?:new goal|set a goal|start a goal|goal)(?:\s*:\s*|\s+|$)(.*)$/i.exec(text))) {
      var gt = m[1].trim();
      out.push(item({ id: 'goal:new', title: gt.length >= 8 ? 'New goal: ' + gt : 'New goal', score: 105, shortcut: K.shortcutFor('new-goal'),
        sub: gt.length >= 8 ? 'The Planner shows what it understood. Nothing runs until you press Start.' : 'Describe the outcome, a deadline and any limits in one sentence.', reversible: true, undoWindow: 'You can stop a goal at any time',
        run: { goal: gt.length >= 8 ? gt : '' } }));
    }

    /* help: what is X, shortcuts, help, how do I ... */
    var gl = G();
    if (gl) {
      var term = null;
      if ((m = /^(?:what(?:'s| is| are| does)|define|explain|meaning of|what do you mean by)\s+(?:an?\s+|the\s+)?(.+?)(?:\s+mean)?\??$/.exec(t))) {
        term = gl.resolve(m[1]) || (gl.scan(m[1], { strict: false })[0] ? gl.get(gl.scan(m[1], { strict: false })[0].id) : null);
      } else if (t.length >= 3 && !K.isQuestion(t)) {
        term = gl.resolve(t);
      }
      if (term) out.push(item({ id: 'term:' + term.id, kind: 'help', group: 'Help', title: term.term + ': ' + term.short, score: m ? 108 : 70, sub: 'Glossary. Enter opens the full entry.', run: { help: { tab: 'glossary', term: term.id } } }));
    }
    if (/^(help|\?|shortcuts?|keyboard|keys|how do i|how to)\b/.test(t) || /^keyboard shortcuts/.test(t)) {
      out.push(item({ id: 'help:shortcuts', kind: 'help', group: 'Help', title: 'Keyboard shortcuts', score: /^(shortcut|keyboard|keys)/.test(t) ? 106 : 60, shortcut: '?', sub: 'Every shortcut, the same list shown beside actions here.', run: { help: { tab: 'shortcuts' } } }));
      out.push(item({ id: 'help:screen', kind: 'help', group: 'Help', title: 'Help for ' + ((K.HELP[ctx.route] || {}).title || 'this screen'), score: 59, shortcut: '?', sub: 'What this screen is for and how to do its three main jobs.', run: { help: { tab: 'screen' } } }));
    }
    if (K.isQuestion(t)) {
      if (/(exclude|without|not include|leave out|remove).*(recent|latest|new).*(buyer|customer|purchas|order)/.test(t) || /(recent|latest).*(buyer|purchaser)s?.*(exclude|without)/.test(t)) {
        var rr = S && S.evaluate ? { rule: { op: 'all', items: [{ attr: 'lastOrderDays', cmp: 'gt', value: 30 }] } } : null;
        if (rr) {
          var c2 = 0; try { c2 = S.evaluate(w, rr.rule).count; } catch (e3) { c2 = 0; }
          out.push(item({ id: 'how:exclude-recent', kind: 'help', group: 'Help', title: 'Make an audience that leaves out recent buyers', score: 107, count: c2,
            sub: 'Customers whose last order was more than 30 days ago: ' + peopleN(c2) + ' people. It opens in the builder so you can change the window.', reversible: true, undoWindow: 'Undo removes it',
            run: { dispatch: { type: 'segment/create', payload: { segment: { name: 'No order in 30 days', rule: rr.rule } } }, createdFocus: { route: 'audiences', key: 'segmentId', focus: { tab: 'builder' } }, say: 'Made the audience \u201cNo order in 30 days\u201d.' } }));
        }
      }
      if (/(preview|see|look).*(phone|mobile)/.test(t)) out.push(item({ id: 'how:preview', kind: 'help', group: 'Help', title: 'Preview a message on a phone', score: 104, sub: 'Type \u201cpreview\u201d, a message name and \u201con phone\u201d, for example \u201cpreview welcome email on phone\u201d.', run: { palette: 'preview ' } }));
      if (/(pause|stop).*(everything|all|sends)/.test(t)) out.push(item({ id: 'how:stop', kind: 'help', group: 'Help', title: 'Stop everything', score: 104, sub: 'Sends stop and agent changes are held until you resume.', run: { palette: 'stop everything' } }));
    }

    /* P8-G: what finished tests taught (searchable by their question or reason) */
    if (MC.experiments && MC.experiments.learnings && w && t.length >= 3) {
      var lrn = []; try { lrn = MC.experiments.learnings(w); } catch (e4) { lrn = []; }
      matchNamed(lrn, text, function (l) { return l.question + ' ' + l.reason + ' ' + l.campaign; }).slice(0, 3).forEach(function (l, i) {
        out.push(item({ id: 'learning:' + l.id, kind: 'help', group: 'Learnings', title: 'What we learned: ' + l.question, score: 96 - i, sub: l.decisionWord + '. Effect ' + l.effectText + '.',
          run: { go: { route: 'analytics', focus: { tab: 'experiments' }, scroll: 'xp-learning-' + l.id } } }));
      });
    }

    /* pages: go to, open, show */
    var pq = t.replace(/^(?:go to|goto|open|show|see|view|take me to)\s+(?:the\s+)?/, '');
    var wsq = words(pq);
    if (wsq.length) {
      var pages = K.GOTO.map(function (g) { return { label: g.label, route: g.route, focus: null, g: g, words: g.words }; })
        .concat(K.SUB.map(function (s) { return { label: s[2], route: s[0], focus: s[1], words: s[3] }; }));
      pages.forEach(function (p) {
        var lw = words(p.label), hay = lw.concat(words(p.words)), sc = 0, ok = true;
        wsq.forEach(function (wd) {
          if (lw[0] === wd && !p.focus) sc += 40;
          else if (lw.indexOf(wd) >= 0) sc += 30;
          else if (lw.some(function (z) { return z.indexOf(wd) === 0; })) sc += 22;
          else if (hay.indexOf(wd) >= 0) sc += 12;
          else if (hay.some(function (z) { return z.indexOf(wd) === 0; })) sc += 8;
          else ok = false;
        });
        if (ok) out.push(item({ id: 'page:' + p.route + ':' + JSON.stringify(p.focus || {}), kind: 'page', group: 'Go to', title: p.label, score: sc + (p.focus ? 0 : 5), shortcut: p.g ? 'G then ' + p.g.key.toUpperCase() : '', sub: p.focus ? 'Opens this tab' : 'Page',
          pin: { key: 'page:' + p.route + ':' + JSON.stringify(p.focus || {}), label: p.label, route: p.route, focus: p.focus || {}, kind: 'page' }, run: { go: { route: p.route, focus: p.focus || null } } }));
      });
    }
    /* QA round: the commands every agent understands (undo, what needs me, approve all, theme, connect) are here too */
    if (MC.frontDoor && MC.frontDoor.paletteItems) { try { MC.frontDoor.paletteItems(w, text, ctx).forEach(function (x) { if (!out.some(function (o) { return o.id === x.id; })) out.push(item(x)); }); } catch (e) { report(e); } }
    out.sort(function (a, b) { return b.score - a.score || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0); });
    return out;
  };

  // What to show before anything is typed (after recents and favourites): the places and actions most people want.
  K.suggested = function (w, ctx) {
    ctx = ctx || {};
    var frozen = !!(w && w.freeze && w.freeze.on), out = [];
    K.GOTO.forEach(function (g) {
      out.push(item({ id: 'page:' + g.route + ':{}', kind: 'page', group: 'Go to', title: g.label, shortcut: 'G then ' + g.key.toUpperCase(), sub: 'Page', score: 10,
        pin: { key: 'page:' + g.route + ':{}', label: g.label, route: g.route, focus: {}, kind: 'page' }, run: { go: { route: g.route, focus: null } } }));
    });
    var acts = [
      item({ id: 'goal:new', title: 'New goal', shortcut: K.shortcutFor('new-goal'), sub: 'Describe the outcome in one sentence', score: 90, run: { goal: '' } }),
      item({ id: frozen ? 'freeze-off' : 'freeze-on', title: frozen ? 'Resume everything' : 'Stop everything', sub: frozen ? 'Sends and goal steps carry on' : 'Sends stop and agent changes are held', score: 80,
        run: { dispatch: { type: 'workspace/freeze', payload: frozen ? { on: false } : { on: true, reason: 'Stopped from the palette' } }, say: frozen ? 'Everything is running again.' : 'Everything is stopped.' } }),
      item({ id: 'help:screen', kind: 'help', group: 'Help', title: 'Help for ' + ((K.HELP[ctx.route] || {}).title || 'this screen'), shortcut: '?', sub: 'What it is for and how to do its three main jobs', score: 70, run: { help: { tab: 'screen' } } }),
      item({ id: 'help:shortcuts', kind: 'help', group: 'Help', title: 'Keyboard shortcuts', shortcut: '?', sub: 'The full list', score: 60, run: { help: { tab: 'shortcuts' } } }),
      item({ id: 'help:start', kind: 'help', group: 'Help', title: 'Getting started checklist', sub: 'Connect, import, brand, first goal, first launch', score: 50, run: { help: { tab: 'start' } } }),
      item({ id: 'link:copy', title: 'Copy link to this view', sub: 'Opens exactly what you see now, filters and tabs included', score: 40, reversible: true, undoWindow: 'Nothing changes', run: { copyLink: true } })
    ];
    return { actions: acts, pages: out };
  };

  /* ======================= P8-G (NAV-1): verbs on objects. Enter opens; Tab on an object row cycles its verbs. Every verb is a logged, undoable action
     recorded as done by you from the palette (the note is kept in the audit log). ======================= */
  var NOTE = 'From the palette';
  K.verbs = function (w, kind, id) {
    var out = [];
    function v(o) { out.push(assign({ kind: 'action', group: 'Verb', reversible: true, score: 50 }, o)); }
    if (!w) return out;
    var role = null;
    if (kind === 'campaign') {
      var c = w.campaigns && w.campaigns.byId[id]; role = 'planner';
      if (c && c.status === 'live') v({ id: 'pause', title: 'Pause', sub: 'Sends stop at once; nobody is dropped.', run: { dispatch: { type: 'campaign/setStatus', payload: { id: id, status: 'paused', note: NOTE } }, say: 'Paused ' + c.name + '.' } });
      else if (c && c.status === 'paused') v({ id: 'resume', title: 'Resume', sub: 'Sends restart from now.', run: { dispatch: { type: 'campaign/setStatus', payload: { id: id, status: 'live', note: NOTE } }, say: 'Resumed ' + c.name + '.' } });
    } else if (kind === 'mission') {
      var m = w.missions && w.missions.byId[id]; role = 'lead';
      if (m && (m.status === 'running' || m.status === 'waiting')) v({ id: 'pause', title: 'Pause', sub: 'Agents stop working on this goal until you resume it.', run: { dispatch: { type: 'mission/setStatus', payload: { id: id, status: 'paused' } }, undoWith: [{ type: 'mission/setStatus', payload: { id: id, status: m.status === 'waiting' ? 'running' : m.status } }], say: MC.missions.statusSay(m, 'paused') } });
      else if (m && m.status === 'paused') v({ id: 'resume', title: 'Resume', sub: 'Agents carry on from here.', run: { dispatch: { type: 'mission/setStatus', payload: { id: id, status: 'running' } }, undoWith: [{ type: 'mission/setStatus', payload: { id: id, status: 'paused' } }], say: MC.missions.statusSay(m, 'running') } });
    } else if (kind === 'agent') {
      var a = w.agents && w.agents.byId[id]; role = MC.team && MC.team.roleOf ? MC.team.roleOf(id) : null;
      if (a && id !== 'lead') v({ id: a.status === 'paused' ? 'resume' : 'pause', title: a.status === 'paused' ? 'Resume' : 'Pause', sub: a.status === 'paused' ? 'It runs on its schedule again.' : 'It stops running until you resume it.',
        run: { dispatch: { type: 'agent/setStatus', payload: { id: id, status: a.status === 'paused' ? 'active' : 'paused' } }, say: (a.status === 'paused' ? 'Resumed ' : 'Paused ') + (MC.team ? MC.team.name(id) : id) + '.' } });
    } else if (kind === 'segment') role = 'audience';
    else if (kind === 'message' || kind === 'block') role = 'copy';
    else if (kind === 'person') role = 'lifecycle';
    if (role && MC.ask && MC.ask.roleName) v({ id: 'ask', title: 'Ask ' + MC.ask.roleName(role) + ' about this', sub: 'Opens Ask. You review the result before anything changes.', reversible: false, run: { ask: { text: '', roleId: role } } });
    return out;
  };

  /* ======================= run: execute a descriptor in the browser ======================= */
  // env: {go(route, focus), openGoal(text), openHelp(patch), preview(req), toast(t), setQuery(text), copy(text)} supplied by the palette.
  K.run = function (desc, env) {
    env = env || {};
    var res = { ok: true, message: '' };
    if (!desc) return { ok: false, message: 'Nothing to run.' };
    if (desc.dispatch) {
      var w = MC.store.getState(), act = desc.dispatch, inv = [];
      try { inv = desc.undoWith ? desc.undoWith : (MC.catalog.inverse(w, act) || []); } catch (e) { inv = []; }   /* P8-G: undoWith for actions with no catalog inverse */
      var r = MC.store.dispatch(act);
      if (!r || !r.ok) { var em = (r && r.error) || 'That didn\u2019t work.'; if (env.toast) env.toast({ text: em, tone: 'crit', actions: [] }); return { ok: false, message: em }; }
      var undo = MC.catalog.substituteCreated(inv, r.created || []);
      // a batch action (archive, restore, tag ...) is put back with its own batch Undo, the same one the lists use
      if (r.info && r.info.batchId) undo = [{ type: 'bulk/undo', payload: { batchId: r.info.batchId } }];
      res.created = r.created || []; res.undo = undo;
      var createdId = res.created[0];
      if (desc.createdFocus && createdId) { var f = {}; f[desc.createdFocus.key] = createdId; env.go && env.go(desc.createdFocus.route, assign({}, desc.createdFocus.focus || {}, f)); }
      else if (desc.then && desc.then.go) env.go && env.go(desc.then.go.route, desc.then.go.focus || null, desc.then.go.scroll);
      res.message = desc.say || 'Done.';
      if (env.toast) env.toast({ text: res.message, tone: 'good', actions: undo.length ? [{ label: 'Undo', kind: 'run', run: function () { return K.undo(undo, env); } }] : [] });
      return res;
    }
    if (desc.duplicate) {   // Duplicate means one thing everywhere: open the planner with this campaign's brief, dates moved ahead. Nothing is created until you create it.
      var okd = MC.campaignsUi && MC.campaignsUi.duplicate ? MC.campaignsUi.duplicate(desc.duplicate) : false;
      if (okd && env.go) env.go('campaigns', { mode: 'planner', id: null });
      return okd ? res : { ok: false, message: 'That campaign is no longer here.' };
    }
    if (desc.create) { env.create ? env.create(desc.create) : (MC.create && MC.create.open(desc.create.type, desc.create.brief)); return res; }   /* P9-A */
    if (desc.go) { env.go && env.go(desc.go.route, desc.go.focus || null, desc.go.scroll); return res; }
    if (desc.goal !== undefined) { env.openGoal && env.openGoal(desc.goal || ''); return res; }
    if (desc.help) { env.openHelp && env.openHelp(desc.help); return res; }
    if (desc.preview) { env.preview && env.preview(desc.preview); return res; }
    if (desc.palette !== undefined) { env.setQuery && env.setQuery(desc.palette); return assign(res, { stay: true }); }
    if (desc.copyLink) { env.copyLink && env.copyLink(); return res; }
    if (desc.ask) { env.openAsk && env.openAsk(desc.ask); return res; }   /* AV2-A4 */
    /* QA round: commands typed to any agent (MC.frontDoor) that act on this browser only */
    if (desc.theme) { try { MC.uiStore.set({ theme: desc.theme }); } catch (e) { report(e); } return assign(res, { message: 'Switched to ' + desc.theme + ' mode.' }); }
    if (desc.approveAll) { try { MC.uiStore.set({ inboxApproveAll: true, drawer: null }); } catch (e) { report(e); } if (MC.nav && MC.nav.go) MC.nav.go('approvals'); else if (env.go) env.go('approvals'); return res; }
    if (desc.undoLast) {
      var did = MC.ui && MC.ui.undoLast ? MC.ui.undoLast() : null;
      if (!did && env.toast) env.toast({ text: 'There is nothing of yours to undo right now. The team\u2019s recent changes each have their own Undo.', tone: 'neutral', actions: [] });
      return assign(res, { ok: !!did });
    }
    return { ok: false, message: 'Unknown command.' };
  };
  // Undo = run the catalog's own inverse, as logged actions.
  K.undo = function (actions, env) {
    var ok = true, err = '';
    (actions || []).forEach(function (a) { var r = MC.store.dispatch(a); if (!r || !r.ok) { ok = false; err = (r && r.error) || 'It no longer applies.'; } });
    if (env && env.toast) env.toast(ok ? { text: 'Undone.', tone: 'neutral', actions: [] } : { text: 'Couldn\u2019t undo: ' + err, tone: 'crit', actions: [] });
    return ok;
  };

  /* ======================= one way to pause, resume, archive, restore, move back to draft or end a campaign =======================
     Every surface (campaign page, board card menu, palette, list) runs it through here, so the sentence and the Undo are the same. A change that
     can be put back offers Undo; ending a campaign says it can't be reopened and offers none. */
  K.campaignDesc = function (op, c) {
    var n = c.name, id = c.id;
    if (op === 'pause') return { dispatch: { type: 'campaign/setStatus', payload: { id: id, status: 'paused' } }, say: 'Paused ' + n + '.' };
    if (op === 'resume') return { dispatch: { type: 'campaign/setStatus', payload: { id: id, status: 'live' } }, say: 'Resumed ' + n + '.' };
    if (op === 'unschedule') return { dispatch: { type: 'campaign/setStatus', payload: { id: id, status: 'draft' } }, say: 'Moved ' + n + ' back to draft.' };
    if (op === 'end') return { dispatch: { type: 'campaign/setStatus', payload: { id: id, status: 'completed' } }, undoWith: [], say: 'Ended ' + n + '. It can\u2019t be reopened.' };
    if (op === 'archive' || op === 'restore') return { dispatch: { type: 'bulk/apply', payload: { kind: 'campaign', op: op, ids: [id] } }, say: (op === 'archive' ? 'Archived ' : 'Restored ') + n + '.' };
    return null;
  };
  K.campaignControl = function (op, id, env) {
    var w = MC.store.getState(), c = w && w.campaigns && w.campaigns.byId[id], d = c ? K.campaignDesc(op, c) : null;
    env = assign({ toast: function (t) { try { MC.uiStore.addToast(t); } catch (e) { /* shell not ready */ } } }, env || {});
    if (!d) return { ok: false, message: 'That campaign no longer exists.' };
    return K.run(d, env);
  };
  // The same for a goal: Paused: <goal>. / Resumed: <goal>. with Undo (MC.missions.setStatusAndTell).

  /* ======================= favourites (logged) ======================= */
  K.pinsOf = function (w, who) { return helpOf(w).pins.filter(function (p) { return (p.by || null) === (who || null); }); };
  K.isPinned = function (w, key, who) { return K.pinsOf(w, who).some(function (p) { return p.key === key; }); };
  K.togglePin = function (pin, on) {
    return MC.store.dispatch({ type: 'help/pin', payload: { key: pin.key, label: pin.label, route: pin.route, focus: pin.focus || {}, kind: pin.kind || 'page', on: !!on } });
  };
})();
