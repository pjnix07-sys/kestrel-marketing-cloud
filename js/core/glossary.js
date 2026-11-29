/* Marketing Cloud - MC.glossary: plain-language meanings for every term of art the product uses (Phase 7, lane N1, D16, F25).
   Each entry: {id, term, short (one plain sentence, shown in the popover), more (optional second sentence or two), aka:[other spellings
   and plurals the page may use], see:[ids]}. Pure data and pure functions: no world, no clock, no DOM. The popover and the page-level
   linking live in js/views/help.js (MC.ui.Term, MC.help.autoLink); the copy lint is tools/n1-test.js (every jargon word a view prints
   resolves here). Add a term here before using it in screen copy. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var G = MC.glossary = MC.glossary || {};

  function t(id, term, short, more, aka, see) { return { id: id, term: term, short: short, more: more || '', aka: aka || [], see: see || [] }; }

  var LIST = [
    t('lift', 'Lift', 'How much better the group that got the message did than a similar group that did not.', 'A lift of 10% means 10% more orders than you would expect without the message. It is only as good as the comparison group.', ['incremental', 'incrementality', 'uplift'], ['holdout']),
    t('holdout', 'Holdout', 'A small group kept back on purpose so you can see what would have happened without the message.', 'People in the holdout get nothing from the campaign. Their results are the baseline that lift is measured against.', ['holdouts', 'hold-out', 'control group', 'control'], ['lift']),
    t('interval', 'Interval', 'The range the true number most likely sits in, not a single guess.', 'A narrow interval means the data pins the number down. A wide one means wait, or collect more people, before you decide.', ['intervals', 'confidence interval', 'range of outcomes', 'credible interval'], ['significance']),
    t('significance', 'Significance', 'Whether a difference is big enough, for the number of people involved, that it is unlikely to be luck.', 'Agents call a result clear only when its interval no longer includes zero difference.', ['significant', 'statistical significance', 'p-value'], ['interval']),
    t('segment', 'Segment', 'A group of customers who share something, such as lapsed buyers in the Northeast.', 'The product calls these audiences. Membership updates as customers change, unless you save a fixed list.', ['segments', 'audience', 'audiences'], ['static-list']),
    t('static-list', 'Fixed list', 'An audience frozen at one moment: the same people stay in it however they change later.', '', ['saved list', 'static list', 'static segment'], ['segment']),
    t('variant', 'Variant', 'One version of a message, such as a different subject line, that can be tested against the others.', '', ['variants', 'version', 'versions'], ['ab-test']),
    t('ab-test', 'A/B test', 'Sending two versions to similar groups to see which one does better.', 'The product watches the result and moves more people to the winner once the data is clear.', ['a/b test', 'a/b', 'split test', 'experiment', 'experiments', 'test cell'], ['variant', 'significance']),
    t('cap', 'Cap', 'A limit on how many messages one person can get in a period, or how much a campaign can spend.', 'A capped person is skipped for that message and the skip is recorded.', ['caps', 'frequency cap', 'frequency caps', 'send cap'], ['quiet-hours']),
    t('quiet-hours', 'Quiet hours', 'The hours of the day, in the customer\u2019s own time zone, when nothing is sent to them.', 'Messages that fall inside quiet hours wait until they end.', ['quiet hour'], ['cap']),
    t('attribution', 'Attribution', 'The rule for deciding which message gets credit for an order when a customer saw several.', 'Different rules give different credit to the same orders, so the product shows which rule a number uses.', ['attributed', 'attribution model', 'attribution window'], ['lift']),
    t('srm', 'Sample ratio mismatch', 'A warning that a test split people unevenly from what you planned, which usually means something is wrong with the test.', 'Do not trust the result of a test with this warning until the cause is found.', ['srm', 'sample-ratio mismatch'], ['ab-test']),
    t('mde', 'Smallest effect worth detecting', 'The smallest improvement a test is sized to notice.', 'Smaller effects need many more people. If you only care about big wins, a smaller test is enough.', ['mde', 'minimum detectable effect', 'power', 'sample size'], ['significance']),
    t('conversion', 'Conversion', 'A customer doing the thing you wanted, usually placing an order.', '', ['conversions', 'converted', 'conversion rate'], []),
    t('open-rate', 'Open rate', 'The share of delivered emails that were opened.', 'Privacy features on phones open some emails automatically, so treat open rate as a rough signal and trust clicks and orders more.', ['opens', 'open rates', 'opened'], ['click-rate']),
    t('click-rate', 'Click rate', 'The share of delivered messages where someone clicked a link.', '', ['clicks', 'click rates', 'clicked', 'click-through'], ['open-rate']),
    t('roas', 'Return on ad spend', 'Revenue earned for each dollar spent on a campaign.', '', ['roas', 'return on spend'], ['cac']),
    t('cac', 'Cost to win a customer', 'What you spend, on average, to get one new customer.', '', ['cac', 'acquisition cost'], ['roas']),
    t('ltv', 'Lifetime value', 'A forecast of the total a customer will spend with you over the years.', 'It is an estimate. The product shows it as a range, not a promise.', ['ltv', 'clv', 'customer lifetime value'], []),
    t('churn', 'Churn', 'Customers who stopped buying or engaging.', '', ['churned', 'lapsed', 'lapse', 'at risk of churn'], []),
    t('propensity', 'Propensity', 'A model\u2019s estimate of how likely a customer is to do something, such as order this month.', 'It is a likelihood from past behaviour, not a certainty about any one person.', ['likelihood to order', 'propensity score', 'propensity model'], ['lookalike']),
    t('lookalike', 'Lookalike audience', 'People who resemble a group you already know is valuable, found by comparing their behaviour.', 'The more similar you ask for, the fewer people you reach. The quality of the starting group matters most.', ['lookalikes', 'similar audience', 'seed group'], ['propensity']),
    t('suppression', 'Suppression', 'Keeping specific people out of sends, for example people who recently complained.', '', ['suppressed', 'suppress', 'suppression list', 'exclude'], ['consent']),
    t('consent', 'Consent', 'A customer\u2019s recorded permission to be contacted on a channel for a purpose.', 'The record keeps where and when they agreed, so you can show proof.', ['opt-in', 'opted in', 'opt in', 'permission', 'opt-out', 'opted out', 'opt out', 'unsubscribe', 'unsubscribed'], ['suppression']),
    t('deliverability', 'Deliverability', 'Whether your messages reach the inbox rather than spam or nowhere.', '', ['inbox placement', 'sender reputation'], ['complaint-rate', 'warm-up']),
    t('bounce', 'Bounce', 'A message that could not be delivered, for example because the address does not exist.', '', ['bounces', 'bounced', 'hard bounce', 'soft bounce'], ['deliverability']),
    t('complaint-rate', 'Complaint rate', 'The share of recipients who marked a message as spam.', 'Keep it under 0.1%. At 0.3% mailbox providers start filtering you.', ['complaints', 'complaint', 'spam complaints'], ['deliverability']),
    t('warm-up', 'Warm-up', 'Raising send volume slowly on a new sending address so mailbox providers learn to trust it.', '', ['warm up', 'warming', 'ramp-up'], ['deliverability']),
    t('throttle', 'Throttle', 'Slowing sends down so they go out over more time.', '', ['throttling', 'throttled'], ['warm-up']),
    t('journey', 'Journey', 'A set of steps a customer moves through over time, such as a welcome series.', 'People enter when they match the trigger and leave when they finish or stop matching.', ['journeys', 'flow', 'program', 'programs'], ['trigger']),
    t('trigger', 'Trigger', 'The event that starts something, such as a first order or leaving a basket.', '', ['triggers', 'triggered', 'entry condition'], ['journey']),
    t('goal', 'Goal', 'An outcome you hand to the agents in one sentence. They plan it, do the work and ask you only for real decisions.', '', ['goals', 'mission', 'missions'], ['envelope']),
    t('envelope', 'Budget envelope', 'The most a goal is allowed to spend.', 'Agents plan inside it and ask before going over.', ['envelopes', 'budget envelope'], ['pacing']),
    t('pacing', 'Pacing', 'Whether spend is on track to use the budget evenly by the end date.', '', ['paced', 'pacing alert'], ['envelope']),
    t('scenario', 'Scenario', 'A what-if copy of the plan you can change and compare without touching the real plan.', '', ['scenarios', 'what-if', 'what if'], ['envelope']),
    t('autonomy', 'Autonomy', 'How much agents may do without asking you first, set for each kind of action.', '', ['autopilot', 'autonomy level'], ['reversible']),
    t('reversible', 'Reversible', 'A change you can take back. The product says how long the undo is available.', '', ['undo window', 'undoable', 'irreversible'], ['autonomy']),
    t('utm', 'Link tags', 'Short codes added to links so your analytics can tell which message a visit came from.', '', ['utm', 'utms', 'utm tags', 'tracking tags'], ['attribution']),
    t('cohort', 'Cohort', 'A group of customers who started in the same period, followed over time.', '', ['cohorts'], ['retention']),
    t('retention', 'Retention', 'The share of customers who come back after a period.', '', ['retained', 'repeat rate'], ['cohort']),
    t('funnel', 'Funnel', 'The steps people go through to reach an outcome, and how many drop out at each one.', '', ['funnels'], ['conversion']),
    t('personalisation', 'Personalisation', 'Changing a message\u2019s content for each person using what you know about them.', '', ['personalization', 'merge token', 'merge tokens', 'dynamic content', 'token', 'tokens'], []),
    t('send-time', 'Send time', 'The hour a message goes out. The send-time agent learns the best hour for each person.', '', ['send time', 'send hour', 'best time'], []),
    t('transactional', 'Transactional message', 'A message a customer needs, such as a receipt or password reset, rather than marketing.', 'These can bypass caps and quiet hours, and each bypass is logged.', ['transactional', 'service message', 'receipt'], ['cap']),
    t('preference-centre', 'Preference centre', 'The page where a customer chooses which topics they hear about and how often.', '', ['preference center', 'preferences page', 'preference page'], ['consent']),
    t('dry-run', 'Dry run', 'Working out exactly what a change would do, to whom, without doing it.', '', ['dry-run', 'preview run', 'simulate'], []),
    t('guardrail', 'Guardrail', 'A rule agents cannot break, such as the biggest discount or the most messages a week.', '', ['guardrails', 'limit', 'limits'], ['autonomy'])
  ];

  var BY = {}, ALIAS = {};
  function norm(s) { return String(s || '').toLowerCase().replace(/[\u2019']/g, '').replace(/\s+/g, ' ').trim(); }
  LIST.forEach(function (e) {
    BY[e.id] = e;
    [e.id, e.term].concat(e.aka).forEach(function (a) { ALIAS[norm(a)] = e.id; });
  });
  G.norm = norm;
  G.list = function () { return LIST.slice(); };
  G.get = function (id) { return BY[id] || null; };
  // A word or phrase as the page prints it -> its entry (null if it is not in the glossary).
  G.resolve = function (word) { var id = ALIAS[norm(word)]; return id ? BY[id] : null; };
  G.has = function (word) { return !!G.resolve(word); };

  /* Terms of art that appear in screen copy and therefore must resolve (the copy lint walks this list over every view). */
  G.WATCH = ['lift', 'holdout', 'interval', 'segment', 'variant', 'cap', 'quiet hours', 'attribution', 'SRM', 'significance', 'propensity', 'lookalike',
    'suppression', 'consent', 'deliverability', 'warm-up', 'throttle', 'journey', 'trigger', 'envelope', 'pacing', 'scenario', 'autonomy', 'guardrail',
    'cohort', 'funnel', 'churn', 'ROAS', 'LTV', 'CAC', 'UTM', 'bounce', 'complaint rate', 'preference centre', 'dry run'];

  // One regex over every phrase, longest first, for scanning text. Word boundaries on both sides; case-insensitive.
  var rx = null, phrases = null;
  function build() {
    if (rx) return;
    phrases = Object.keys(ALIAS).filter(function (p) { return p.length >= 3; }).sort(function (a, b) { return b.length - a.length || (a < b ? -1 : 1); });
    var parts = phrases.map(function (p) { return p.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&').replace(/ /g, '\\s+'); });
    rx = new RegExp('(^|[^A-Za-z0-9\\u2019\'-])(' + parts.join('|') + ')(?![A-Za-z0-9-])', 'gi');
  }
  // Terms found in a piece of text: [{id, text, index}] in reading order (index is where the matched phrase starts).
  // Words that are everyday English on their own ("goal", "limit", "range", "control", "token") only count when `strict` is false.
  var COMMON = { goal: 1, goals: 1, limit: 1, limits: 1, control: 1, token: 1, tokens: 1, version: 1, versions: 1, clicks: 1, clicked: 1, opens: 1, opened: 1, exclude: 1, permission: 1, receipt: 1,
    simulate: 1, flow: 1, power: 1, experiment: 1, experiments: 1, complaint: 1, complaints: 1, converted: 1, retained: 1, 'what if': 1, mission: 1, missions: 1, program: 1, programs: 1, audience: 1, audiences: 1, unsubscribe: 1, unsubscribed: 1, suppress: 1, suppressed: 1, throttling: 1, throttled: 1, trigger: 1, triggers: 1, triggered: 1, bounces: 1, bounced: 1, token: 1 };
  G.scan = function (text, opts) {
    build();
    var strict = !opts || opts.strict !== false, out = [], m;
    rx.lastIndex = 0;
    var s = String(text || '');
    while ((m = rx.exec(s))) {
      var phrase = m[2], key = norm(phrase);
      if (strict && COMMON[key]) continue;
      var id = ALIAS[key];
      if (id) out.push({ id: id, text: phrase, index: m.index + m[1].length });
    }
    return out;
  };
  G.isCommon = function (word) { return !!COMMON[norm(word)]; };
})();
