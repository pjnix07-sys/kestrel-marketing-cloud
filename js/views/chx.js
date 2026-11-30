/* Marketing Cloud - channels and lifecycle depth screens (Phase 8 wave 2, lane P8F). Mounted by js/views/campaigns.js, audiences.js and offers.js:
   MC.views.CampaignChannels {campaign}   the "Channels and limits" part of a campaign's Budget tab: what kind of send, the channel items (in-app, web push,
                                          MMS, social posts, paid campaigns), staged rollout, quiet hours and the order checks run in
   MC.views.AudienceChannels {segmentId}  reach per channel and the sync to Google and Meta, for one audience
   MC.views.chxStepFields {step, campaign, patch, readOnly}   the settings of a goal, best-channel, engagement, ad-audience or webhook step
   MC.views.OfferPreview {offer}          the sentence, the worked example with a price and the margin, for any offer type
   Reads MC.chx / MC.offers; every change is a logged catalog action with Undo (a toast). In a real workspace anything not connected says so and shows no numbers. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var R = function () { return window.React; };
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function X() { return MC.chx; }
  function num(n) { return MC.fmt.num(Math.round(n)); }
  function money(n, o) { return MC.fmt.money(n, o); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function world() { return MC.store.getState(); }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  function Field(p) { var F = ui('Field'); return h`<${F} id=${p.id} label=${p.label} hint=${p.hint} error=${p.error}>${p.children}<//>`; }
  function sub(sel) { return MC.hooks.useSelect(sel); }
  function toast(text, tone, actions) { try { MC.uiStore.addToast({ text: text, tone: tone || 'good', actions: actions || [] }); } catch (e) { /* shell not ready */ } }
  function act(type, payload, text) {
    var C = MC.catalog, inv = [];
    try { inv = C.inverse(world(), { type: type, payload: payload }) || []; } catch (e) { inv = []; }
    var r = MC.store.dispatch({ type: type, payload: payload });
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'That did not work.' };
    var back = inv.length ? C.substituteCreated(inv, r.created || [])[0] : null;
    if (text) toast(text, 'good', back ? [{ label: 'Undo', kind: 'dispatch', action: back }] : []);
    return r;
  }
  function Msg(p) { return p.msg ? h`<p className=${cx('chx-msg', 'is-' + (p.msg.tone || 'good'))} role=${p.msg.tone === 'crit' ? 'alert' : 'status'} id=${p.id}>${p.msg.text}</p>` : null; }
  function Sec(p) { return h`<section className="chx-sec" aria-labelledby=${p.id + '-t'} id=${p.id}><h3 className="chx-h3" id=${p.id + '-t'}>${p.title}</h3>${p.lede ? h`<p className="chx-note">${p.lede}</p>` : null}${p.children}</section>`; }
  function Details(p) { var D = MC.ui.Details; return D ? h`<${D} id=${p.id} summary=${p.summary}>${p.children}<//>` : h`<div>${p.children}</div>`; }
  function isReal() { return !!(world().meta && world().meta.real); }
  function when(tick) { try { return MC.fmt.stamp ? MC.fmt.stamp(tick) : 'tick ' + tick; } catch (e) { return String(tick); } }

  /* ======================= the kind of send (CMP-1) ======================= */
  function SendKind(p) {
    var c = p.campaign, kind = X().sendKindOf(c), editable = c.status === 'draft' || c.status === 'scheduled', ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var Seg = ui('Segmented'), cur = X().SEND_KINDS.filter(function (k) { return k.id === kind; })[0];
    function pick(id) {
      if (id === kind) return;
      var r = act('chx/setSendKind', { id: c.id, kind: id }, 'Set as ' + X().SEND_KINDS.filter(function (k) { return k.id === id; })[0].label.toLowerCase() + '.');
      setMsg(r.ok ? null : { tone: 'crit', text: r.error });
    }
    var shows = X().sendKindShows(kind);
    return h`<${Sec} id="chx-kind" title="What kind of send is this?" lede=${cur.sentence}>
      <${Seg} id="chx-kind-seg" label="Kind of send" value=${kind} disabled=${!editable} options=${X().SEND_KINDS.map(function (k) { return { value: k.id, label: k.label }; })} onChange=${pick} />
      <p className="chx-note" id="chx-kind-shows">${kind === 'transactional' ? 'Audience size and offers are hidden: an order or shipping message goes to the person it is about. Caps do not hold it back, and it never carries promotional content.' : kind === 'event' ? 'It sends to each person when they do the event, so there is no send date. Set the trigger in the journey.' : 'It has a send date' + (shows.holdout ? ' and a holdout, so what it added can be measured.' : '.')}</p>
      ${!editable ? h`<p className="chx-note">The kind of send is set before a campaign starts.</p>` : null}
      <${Msg} msg=${msg} />
    <//>`;
  }

  /* ======================= staged rollout and ramp (CMP-3) ======================= */
  var RAMPS = [['off', 'Everyone at once'], ['10-50', '10%, then 50%, then everyone'], ['5-25-50', '5%, 25%, 50%, then everyone'], ['25', '25%, then everyone']];
  var HOURS = [[4, '4 hours'], [24, '24 hours'], [48, '2 days'], [72, '3 days']];
  function Rollout(p) {
    var c = p.campaign, ro = c.rollout, L = MC.launch, ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var st = R().useState({ ramp: ro && ro.ramp ? ro.ramp.join('-') : (ro ? String(ro.pct) : 'off'), hours: ro ? ro.hours : 24, ask: ro ? !!ro.ask : true, stop: ro && ro.stop ? ro.stop.unsubPct : 1 }), d = st[0], setD = st[1];
    var Select = ui('Select'), NI = ui('NumberInput'), Check = ui('Checkbox');
    var editable = (c.status === 'draft' || c.status === 'scheduled') && !c.program && (c.channels || []).some(function (x) { return MC.CH.OWNED.indexOf(x) >= 0; });
    function set(k, v) { var x = Object.assign({}, d); x[k] = v; setD(x); setMsg(null); }
    function save() {
      var payload;
      if (d.ramp === 'off') payload = { id: c.id, off: true };
      else {
        var steps = d.ramp.split('-').map(Number), single = steps.length === 1;
        payload = single ? { id: c.id, pct: steps[0], hours: +d.hours } : { id: c.id, ramp: steps, hours: +d.hours };
        if (d.ask) payload.ask = true;
        payload.stop = { unsubPct: +d.stop };
      }
      var r = act('campaign/setRollout', payload, d.ramp === 'off' ? 'Everyone will be sent at once.' : 'Staged rollout set.');
      setMsg(r.ok ? { tone: 'good', text: 'Saved.' } : { tone: 'crit', text: r.error });
    }
    function decide(state) { var r = act('campaign/setRollout', { id: c.id, state: state }, state === 'advance' ? 'Moved to the next stage.' : 'The rest is going out.'); setMsg(r.ok ? null : { tone: 'crit', text: r.error }); }
    var readAt = ro && ro.state === 'stage' && c.status === 'live' ? (ro.liveTick !== undefined && ro.liveTick !== null ? ro.liveTick : c.startTick) + ro.hours : null;
    var more = ro && ro.ramp && (ro.stageIdx || 0) < ro.ramp.length - 1;
    return h`<${Sec} id="chx-rollout" title="Staged rollout" lede=${ro ? L.rolloutText(ro) : 'Send to a small share first, read how it did, then release the rest. Off means everyone at once.'}>
      ${readAt !== null ? h`<p className="chx-note" id="chx-read-at">Read available at ${when(readAt)}.</p>` : null}
      ${ro && ro.state === 'held' ? h`<div className="chx-decision" role="status"><p>${ro.result ? (ro.result.stopped ? 'Stopped: ' : 'Held: ') + ro.result.text : 'Held for your decision.'}</p>
        <div className="chx-row">${more ? h`<${Btn} kind="primary" id="chx-ro-advance" onClick=${function () { decide('advance'); }}>Move to ${ro.ramp[(ro.stageIdx || 0) + 1]}%<//>` : null}<${Btn} kind=${more ? 'secondary' : 'primary'} id="chx-ro-release" onClick=${function () { decide('released'); }}>Send the rest now<//></div></div>` : null}
      ${editable ? h`<div className="chx-grid">
        <${Field} id="chx-ro-ramp" label="Send in stages"><${Select} id="chx-ro-ramp" value=${d.ramp} options=${RAMPS.map(function (r) { return { value: r[0], label: r[1] }; })} onChange=${function (v) { set('ramp', v); }} /><//>
        ${d.ramp !== 'off' ? h`<${Field} id="chx-ro-hours" label="Read the result after"><${Select} id="chx-ro-hours" value=${String(d.hours)} options=${HOURS.map(function (r) { return { value: String(r[0]), label: r[1] }; })} onChange=${function (v) { set('hours', +v); }} /><//>
          <${Field} id="chx-ro-stop" label="Stop if more than this share unsubscribe (%)"><${NI} id="chx-ro-stop" value=${d.stop} min=${0.1} max=${5} step=${0.1} onChange=${function (v) { set('stop', v == null ? 1 : v); }} /><//>
          <${Check} id="chx-ro-ask" label="Ask me before each release" checked=${d.ask} onChange=${function (v) { set('ask', v); }} />` : null}
        </div>
        <div className="chx-row"><${Btn} kind="secondary" size="sm" id="chx-ro-save" onClick=${save}>Save rollout<//></div>` : (!ro ? h`<p className="chx-note">Staged rollout is set before a campaign starts, for email, SMS and push.</p>` : null)}
      <${Msg} msg=${msg} />
    <//>`;
  }

  /* ======================= quiet hours, order of checks, caps ======================= */
  function Limits(p) {
    var c = p.campaign, w = world(), q = (sub(function (x) { return x.chx; }), X().quietSettings(world())), ms = R().useState(null), msg = ms[0], setMsg = ms[1], Check = ui('Checkbox');
    var hold = c.holdoutPct, exempt = c.cap && c.cap.exempt;
    function set(patch, text) { var r = act('chx/setQuiet', patch, text); setMsg(r.ok ? null : { tone: 'crit', text: r.error }); }
    return h`<${Details} id="chx-limits" summary="Limits, quiet hours and the order checks run in">
      <p className="chx-note" id="chx-quiet-sentence">${X().quietSentence(w)}</p>
      <${Check} id="chx-quiet-regional" label="Follow stricter state rules (Texas, Florida, Oklahoma)" hint="Off by default. Only the federal window is confirmed; the state windows come from SMS vendors, so check them with counsel." checked=${q.regional} onChange=${function (v) { set({ regional: v }, v ? 'State quiet-hours rules are on.' : 'State quiet-hours rules are off.'); }} />
      <${Check} id="chx-quiet-email" label="Email steps after a text step keep the same hours" checked=${q.emailFollowsSms} onChange=${function (v) { set({ emailFollowsSms: v }, 'Saved.'); }} />
      <p className="chx-note" id="chx-order">Each send is checked in this order: ${X().SEND_ORDER.join(', then ')}. A person held by quiet hours is held to the next allowed hour, and shows as “held (quiet hours)”.</p>
      <dl className="chx-dl">
        <dt>Holdout</dt><dd>${hold === 0 ? 'None. Reason: ' + (c.holdoutReason || 'not recorded') : (typeof hold === 'number' ? hold + '%' : 'The workspace default')}</dd>
        <dt>Daily cap</dt><dd>${exempt ? 'Exempt. Reason: ' + ((c.cap && c.cap.reason) || 'not recorded') : (c.cap && c.cap.transactional ? 'Not applied: order or shipping message' : 'Caps apply')}</dd>
        <dt>Delivery speed</dt><dd>Set per channel under Set-up, Sending plan.</dd>
      </dl>
      <${Msg} msg=${msg} />
    <//>`;
  }

  /* ======================= channel items ======================= */
  var SPECS = {
    inapp: [['format', 'Shown as', 'select', Object.keys({ slideup: 1, modal: 1, full: 1, card: 1 }).map(function (k) { return [k, { slideup: 'Slide-up', modal: 'Modal', full: 'Full screen', card: 'Content card (stays in the feed)' }[k]]; })],
      ['trigger', 'When the person…', 'select', [['session_start', 'Opens the app'], ['push_click', 'Taps a push'], ['purchase', 'Places an order'], ['cart_add', 'Adds to cart']]],
      ['title', 'Title', 'text'], ['body', 'Message', 'text'], ['priority', 'Priority (1 is first)', 'number', null, 1, 9], ['cooldownSec', 'Wait between showings (seconds)', 'number', null, 0, 86400], ['expiryDay', 'Cards expire on day', 'number', null, 0, 4000]],
    webpush: [['title', 'Title', 'text'], ['body', 'Message', 'text'], ['link', 'Link (https)', 'text']],
    mms: [['text', 'Text', 'area'], ['media', 'Has a picture or video', 'check'], ['audienceId', 'Send to', 'audience'], ['inHours', 'Send in (hours)', 'number', null, 1, 336]],
    post: [['network', 'Network', 'select', [['instagram', 'Instagram'], ['linkedin', 'LinkedIn'], ['x', 'X'], ['facebook', 'Facebook']]], ['text', 'Post', 'area'], ['inHours', 'Post in (hours)', 'number', null, 1, 720]]
  };
  var NEW_LABEL = { inapp: 'In-app message or card', webpush: 'Web push', mms: 'MMS', post: 'Social post', paid: 'Paid campaign' };
  function blank(kind, c) {
    var cid = c.id;
    if (kind === 'inapp') return { kind: kind, campaignId: cid, format: 'modal', trigger: 'session_start', title: '', body: '', priority: 5, cooldownSec: 30, state: 'live' };
    if (kind === 'webpush') return { kind: kind, campaignId: cid, title: '', body: '', link: 'https://', state: 'live' };
    if (kind === 'mms') return { kind: kind, campaignId: cid, text: '', media: false, audienceId: c.segmentId || '', inHours: 24, state: 'scheduled' };
    if (kind === 'post') return { kind: kind, campaignId: cid, network: 'instagram', text: '', inHours: 24, status: 'draft' };
    return { kind: 'paid', campaignId: cid, name: '', platform: 'meta', format: 'social', objective: 'sales', budgetMode: 'daily', budget: 100, state: 'draft', ratios: [], keywords: '', negatives: '',
      groups: [{ id: 'g1', name: 'Ad set 1', audienceId: c.segmentId || '', budget: 100, placements: 'auto' }] };
  }
  function FieldsForm(p) {
    var spec = SPECS[p.kind], d = p.d, set = p.set, TI = ui('TextInput'), NI = ui('NumberInput'), Select = ui('Select'), TA = ui('TextArea'), Check = ui('Checkbox'), w = world();
    var segs = (w.segments.order || []).map(function (id) { return w.segments.byId[id]; }).filter(Boolean);
    return h`<div className="chx-grid">${spec.map(function (f) {
      var id = 'chx-f-' + p.kind + '-' + f[0];
      if (f[0] === 'expiryDay' && d.format !== 'card') return null;
      if (f[0] === 'trigger' && d.format === 'card') return null;
      var el;
      if (f[2] === 'text') el = h`<${TI} id=${id} value=${d[f[0]] || ''} onChange=${function (v) { set(f[0], v); }} />`;
      else if (f[2] === 'area') el = h`<${TA} id=${id} rows=${3} value=${d[f[0]] || ''} onChange=${function (v) { set(f[0], v); }} />`;
      else if (f[2] === 'number') el = h`<${NI} id=${id} value=${d[f[0]]} min=${f[4]} max=${f[5]} onChange=${function (v) { set(f[0], v == null ? f[4] : v); }} />`;
      else if (f[2] === 'select') el = h`<${Select} id=${id} value=${d[f[0]]} options=${f[3].map(function (o) { return { value: o[0], label: o[1] }; })} onChange=${function (v) { set(f[0], v); }} />`;
      else if (f[2] === 'audience') el = h`<${Select} id=${id} value=${d[f[0]] || ''} options=${[{ value: '', label: 'Pick an audience' }].concat(segs.map(function (s) { return { value: s.id, label: s.name }; }))} onChange=${function (v) { set(f[0], v); }} />`;
      else el = h`<${Check} id=${id} label=${f[1]} checked=${!!d[f[0]]} onChange=${function (v) { set(f[0], v); }} />`;
      return f[2] === 'check' ? h`<div key=${f[0]}>${el}</div>` : h`<${Field} key=${f[0]} id=${id} label=${f[1]}>${el}<//>`;
    })}</div>`;
  }
  function PaidForm(p) {
    var d = p.d, set = p.set, TI = ui('TextInput'), NI = ui('NumberInput'), Select = ui('Select'), TA = ui('TextArea'), Check = ui('Checkbox'), w = world();
    var segs = (w.segments.order || []).map(function (id) { return w.segments.byId[id]; }).filter(Boolean), search = d.format === 'search';
    var kinds = [['meta|social', 'Meta feed and stories (paid social)'], ['google|search', 'Google Search'], ['google|display', 'Google Display and video']];
    var need = d.format === 'social' ? ['4:5', '9:16'] : (d.format === 'display' ? ['1.91:1', '1:1'] : []);
    function setG(i, k, v) { var gs = d.groups.map(function (g, j) { return j === i ? Object.assign({}, g, (function () { var o = {}; o[k] = v; return o; })()) : g; }); set('groups', gs); }
    return h`<div className="chx-paid">
      <div className="chx-grid">
        <${Field} id="chx-p-name" label="Name"><${TI} id="chx-p-name" value=${d.name} onChange=${function (v) { set('name', v); }} /><//>
        <${Field} id="chx-p-kind" label="Where it runs"><${Select} id="chx-p-kind" value=${d.platform + '|' + d.format} options=${kinds.map(function (k) { return { value: k[0], label: k[1] }; })} onChange=${function (v) { var a = v.split('|'); set('platform', a[0]); set('format', a[1]); }} /><//>
        <${Field} id="chx-p-obj" label="Objective"><${Select} id="chx-p-obj" value=${d.objective} options=${Object.keys(X().OBJECTIVES).map(function (k) { return { value: k, label: X().OBJECTIVES[k] }; })} onChange=${function (v) { set('objective', v); }} /><//>
        <${Field} id="chx-p-mode" label="Budget" hint="A daily budget is an average: the platform may spend up to twice it on one day."><${Select} id="chx-p-mode" value=${d.budgetMode} options=${[{ value: 'daily', label: 'Daily average' }, { value: 'lifetime', label: 'Lifetime total' }]} onChange=${function (v) { set('budgetMode', v); }} /><//>
        <${Field} id="chx-p-budget" label=${d.budgetMode === 'daily' ? 'Budget per day ($)' : 'Budget for the whole run ($)'}><${NI} id="chx-p-budget" value=${d.budget} min=${1} onChange=${function (v) { set('budget', v == null ? 1 : v); }} /><//>
      </div>
      <p className="chx-label">${search ? 'Ad groups' : 'Ad sets'}</p>
      ${d.groups.map(function (g, i) { return h`<div key=${g.id} className="chx-grid chx-group">
        <${Field} id=${'chx-g-n' + i} label="Name"><${TI} id=${'chx-g-n' + i} value=${g.name} onChange=${function (v) { setG(i, 'name', v); }} /><//>
        ${search ? null : h`<${Field} id=${'chx-g-a' + i} label="Audience"><${Select} id=${'chx-g-a' + i} value=${g.audienceId || ''} options=${[{ value: '', label: 'Pick an audience' }].concat(segs.map(function (s) { return { value: s.id, label: s.name }; }))} onChange=${function (v) { setG(i, 'audienceId', v); }} /><//>`}
        <${Field} id=${'chx-g-b' + i} label="Budget ($)"><${NI} id=${'chx-g-b' + i} value=${g.budget} min=${1} onChange=${function (v) { setG(i, 'budget', v == null ? 1 : v); }} /><//>
        ${search ? h`<${Field} id=${'chx-g-k' + i} label="Keywords, one a line (use [exact] or “phrase”)"><${TA} id=${'chx-g-k' + i} rows=${3} value=${(g.keywords || []).join('\n')} onChange=${function (v) { setG(i, 'keywords', v.split('\n').map(function (x) { return x.trim(); }).filter(Boolean)); }} /><//>` : null}
        ${d.groups.length > 1 ? h`<${Btn} kind="ghost" size="sm" onClick=${function () { set('groups', d.groups.filter(function (_, j) { return j !== i; })); }}>Remove<//>` : null}
      </div>`; })}
      ${d.groups.length < 12 ? h`<${Btn} kind="secondary" size="sm" id="chx-g-add" onClick=${function () { set('groups', d.groups.concat([{ id: 'g' + (d.groups.length + 1) + '-' + d.groups.length, name: (search ? 'Ad group ' : 'Ad set ') + (d.groups.length + 1), audienceId: '', budget: 50, placements: 'auto' }])); }}>Add ${search ? 'an ad group' : 'an ad set'}<//>` : null}
      ${search ? h`<${Field} id="chx-p-neg" label="Negative keywords, one a line (shared by every group)"><${TA} id="chx-p-neg" rows=${2} value=${(d.negatives || []).join ? (d.negatives || []).join('\n') : d.negatives} onChange=${function (v) { set('negatives', v.split('\n').map(function (x) { return x.trim(); }).filter(Boolean)); }} /><//>
        <${Field} id="chx-p-hl" label="Headlines, one a line (30 characters each)"><${TA} id="chx-p-hl" rows=${3} value=${(d.headlines || []).join('\n')} onChange=${function (v) { set('headlines', v.split('\n').map(function (x) { return x.trim(); }).filter(Boolean)); }} /><//>
        <${Field} id="chx-p-ds" label="Descriptions, one a line (90 characters each)"><${TA} id="chx-p-ds" rows=${2} value=${(d.descriptions || []).join('\n')} onChange=${function (v) { set('descriptions', v.split('\n').map(function (x) { return x.trim(); }).filter(Boolean)); }} /><//>`
        : h`<fieldset className="chx-fs"><legend className="chx-label">Creative sizes you have</legend>${need.map(function (r) { return h`<${Check} key=${r} id=${'chx-p-r' + r.replace(/\W/g, '')} label=${r + (r === '9:16' ? ' (stories and reels)' : '')} checked=${(d.ratios || []).indexOf(r) >= 0} onChange=${function (v) { set('ratios', v ? (d.ratios || []).concat([r]) : (d.ratios || []).filter(function (x) { return x !== r; })); }} />`; })}</fieldset>`}
    </div>`;
  }
  function NewItem(p) {
    var c = p.campaign, ks = R().useState(null), kind = ks[0], setKind = ks[1], st = R().useState(null), d = st[0], setD = st[1], ms = R().useState(null), msg = ms[0], setMsg = ms[1], Select = ui('Select');
    function start(k) { setKind(k || null); setD(k ? blank(k, c) : null); setMsg(null); }
    function set(k, v) { var x = Object.assign({}, d); x[k] = v; setD(x); setMsg(null); }
    function save() {
      var o = Object.assign({}, d), now = world().meta.tick;
      if (o.kind === 'mms' || o.kind === 'post') { var at = now + Math.max(1, +o.inHours || 24); if (o.kind === 'mms') o.scheduledTick = at; else { o.scheduledTick = at; } delete o.inHours; }
      if (o.kind === 'post') o.status = 'draft';
      if (o.kind === 'paid' && o.format === 'search') { o.groups = o.groups.map(function (g) { return Object.assign({}, g, { keywords: g.keywords || [] }); }); }
      var r = act('chx/put', { obj: o }, 'Saved.');
      if (!r.ok) { setMsg({ tone: 'crit', text: r.error }); return; }
      start(null);
    }
    return h`<div className="chx-new">
      <${Field} id="chx-new-kind" label="Add to this campaign"><${Select} id="chx-new-kind" value=${kind || ''} placeholder="Choose…" allowEmpty=${true} options=${Object.keys(NEW_LABEL).map(function (k) { return { value: k, label: NEW_LABEL[k] }; })} onChange=${start} /><//>
      ${kind ? h`<div className="chx-form" id="chx-form">${X().status(world(), kind === 'post' ? 'organic' : kind === 'paid' ? (d.format === 'search' ? 'search' : (d.format === 'display' ? 'web' : 'social')) : kind === 'inapp' ? 'inapp' : kind).state === 'not-connected' ? h`<p className="chx-note">${X().status(world(), kind === 'post' ? 'organic' : kind === 'paid' ? 'social' : kind).text} You can still draft it.</p>` : null}
        ${kind === 'paid' ? h`<${PaidForm} d=${d} set=${set} />` : h`<${FieldsForm} kind=${kind} d=${d} set=${set} />`}
        <div className="chx-row"><${Btn} kind="primary" size="sm" id="chx-new-save" onClick=${save}>Save<//><${Btn} kind="ghost" size="sm" onClick=${function () { start(null); }}>Cancel<//></div>
        <${Msg} msg=${msg} /></div>` : null}
    </div>`;
  }

  function Bar(p) { var pc = Math.max(0, Math.min(100, p.value / p.max * 100)); return h`<span className="chx-bar" role="img" aria-label=${p.label}><span style=${{ width: pc + '%' }}></span></span>`; }
  function ItemCard(p) {
    var o = p.o, w = world(), real = isReal(), ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var chId = o.kind === 'post' ? 'organic' : o.kind === 'paid' ? (o.format === 'search' ? 'search' : o.format === 'display' ? 'web' : 'social') : (o.kind === 'inapp' && o.format === 'card' ? 'inbox' : o.kind);
    var stat = X().status(w, chId), title = o.title || o.name || (o.text || '').slice(0, 50), state = o.kind === 'post' ? o.status : o.state;
    var rd = X().readiness(w, o), bad = rd.filter(function (r) { return !r.pass; });
    function setState(s, extra) { var r = act('chx/setState', Object.assign({ id: o.id, state: s }, extra || {}), 'Saved.'); setMsg(r.ok ? null : { tone: 'crit', text: r.error }); }
    function remove() { var r = act('chx/remove', { id: o.id }, 'Removed.'); if (!r.ok) setMsg({ tone: 'crit', text: r.error }); }
    var facts = [];
    if (!real && o.stats) {
      if (o.kind === 'post') facts.push(num(o.stats.impressions) + ' seen, ' + num(o.stats.engagements) + ' engaged');
      else if (o.kind === 'mms') facts.push(num(o.stats.sent) + ' sent, ' + num(o.stats.delivered) + ' delivered, ' + money(o.stats.cost) + ' billed at three text parts each');
      else facts.push(num(o.stats.sent) + ' shown or sent, ' + num(o.stats.clicks) + ' clicks');
    }
    var pace = o.kind === 'paid' ? X().paceInfo(o) : null;
    return h`<li className="chx-item" data-kind=${o.kind} id=${'chx-item-' + o.id}>
      <div className="chx-item-head"><span className="chx-k">${X().KINDS[o.kind]}${o.kind === 'paid' ? ' · ' + X().PLATFORMS[o.platform] + ' ' + o.format : o.kind === 'post' ? ' · ' + X().NETWORKS[o.network] : o.kind === 'inapp' ? ' · ' + X().INAPP_FORMATS[o.format] : ''}</span>
        <strong>${title}</strong> <span className=${cx('chx-state', 'is-' + state)}>${X().STATE_WORD[state] || state}</span></div>
      ${stat.state === 'not-connected' ? h`<p className="chx-note">${stat.text}</p>` : (stat.state === 'sample' ? h`<p className="chx-note chx-sample">${stat.text}</p>` : null)}
      ${facts.length ? h`<p className="chx-facts num">${facts.join('. ')}.</p>` : null}
      ${o.kind === 'post' && o.status === 'scheduled' ? h`<p className="chx-facts">Goes out at ${when(o.scheduledTick)}${real ? ', but nothing is published until a social account is connected' : ''}.</p>` : null}
      ${o.kind === 'inapp' && o.format !== 'card' && o.state === 'live' ? h`<p className="chx-facts" id=${'chx-win-' + o.id}>${X().inappWinner(w, o.trigger, w.meta.tick).sentence}</p>` : null}
      ${o.kind === 'inapp' && o.format === 'card' ? h`<p className="chx-facts">Expires on day ${o.expiryDay}. Stays in the feed until then or until dismissed.</p>` : null}
      ${o.kind === 'paid' ? h`<table className="chx-table" aria-label=${'Ad sets of ' + title}><thead><tr><th scope="col">${o.format === 'search' ? 'Ad group' : 'Ad set'}</th><th scope="col">Budget</th><th scope="col">Learning</th></tr></thead><tbody>${o.groups.map(function (g) {
          var L = g.learning || { events: 0, needed: 50, state: 'learning' };
          return h`<tr key=${g.id}><th scope="row">${g.name}</th><td className="num">${money(g.budget)}</td><td>${o.state === 'active' && !real ? h`<${Bar} value=${L.events} max=${L.needed} label=${L.events + ' of ' + L.needed + ' results'} /> <span className="num">${Math.min(L.events, L.needed)} of ${L.needed}</span> ${X().STATE_WORD[L.state]}` : 'Not started'}</td></tr>`; })}</tbody></table>
        <p className="chx-note">${o.budgetMode === 'daily' ? 'A daily budget is an average: the platform may spend up to twice it on one day, and pacing reads real spend. ' : 'A lifetime budget is spent over the whole run. '}${X().LEARN.note} A budget change over ${X().LEARN.editPct}% on an ad set that is learning restarts it, and asks you why.</p>
        ${pace && pace.sentence ? h`<p className="chx-note" id=${'chx-pace-' + o.id}>${pace.sentence}</p>` : null}` : null}
      ${bad.length && state !== 'published' && state !== 'sent' ? h`<ul className="chx-bad">${bad.map(function (r) { return h`<li key=${r.id}>${r.label}: ${r.detail}</li>`; })}</ul>` : null}
      <div className="chx-row">
        ${o.kind === 'paid' && o.state !== 'active' ? h`<${Btn} kind="primary" size="sm" disabled=${!!bad.length} onClick=${function () { setState('active'); }}>Start<//>` : null}
        ${o.kind === 'paid' && o.state === 'active' ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { setState('paused'); }}>Pause<//>` : null}
        ${o.kind === 'post' && o.status === 'draft' ? h`<${Btn} kind="primary" size="sm" id=${'chx-sched-' + o.id} onClick=${function () { setState('scheduled', { approve: true, scheduledTick: o.scheduledTick > w.meta.tick ? o.scheduledTick : w.meta.tick + 24 }); }}>Approve and schedule<//>` : null}
        ${o.kind === 'post' && o.status === 'scheduled' ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { setState('draft'); }}>Back to draft<//>` : null}
        ${(o.kind === 'inapp' || o.kind === 'webpush') && o.state === 'live' ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { setState('paused'); }}>Pause<//>` : null}
        ${(o.kind === 'inapp' || o.kind === 'webpush') && o.state !== 'live' ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { setState('live'); }}>Make live<//>` : null}
        ${state !== 'published' && state !== 'sent' ? h`<${Btn} kind="ghost" size="sm" onClick=${remove}>Remove<//>` : null}
      </div>
      <${Msg} msg=${msg} />
    </li>`;
  }
  function WebPushHealth() {
    var w = world(), hl = X().permissionHealth(w);
    return h`<${Details} id="chx-webpush-health" summary="Web push: who has said yes, by browser">
      <p className="chx-note">${hl.real ? 'Not connected: these numbers come from the web push script on your site, which is not installed.' : 'Illustrative in the sample workspace (based on push consent). A real workspace reports each browser’s own opt-in rate.'}</p>
      ${hl.real ? null : h`<table className="chx-table" aria-label="Web push opt-in by browser"><tbody>${hl.rows.map(function (r) { return h`<tr key=${r.browser}><th scope="row">${r.browser}</th><td className="num">${Math.round(r.pct * 100)}%</td></tr>`; })}</tbody></table>`}
      <p className="chx-note">Ask with a soft prompt first, so a “not now” does not block you in the browser for good. Ask the Copy Drafter: “write the soft prompt for web push”.</p>
    <//>`;
  }
  function Channels(p) {
    var c = p.campaign, s = sub(function (x) { return x.chx; }), items = X().list(world(), null, c.id);
    return h`<${Sec} id="chx-items" title="Channels" lede=${items.length ? plural(items.length, 'item') + ' on this campaign beyond email, text and push.' : 'In-app, web push, MMS, social posts and paid campaigns are made here. Email, text and push are in the journey.'}>
      <ul className="chx-list">${items.map(function (o) { return h`<${ItemCard} key=${o.id + ':' + (o.tick || 0)} o=${o} />`; })}</ul>
      <${NewItem} campaign=${c} />
      ${items.some(function (o) { return o.kind === 'webpush'; }) ? h`<${WebPushHealth} />` : null}
      <${Details} id="chx-checklists" summary="What each channel needs before it can go out"><ul className="chx-list">${(c.channels || []).concat(['inapp', 'webpush', 'mms', 'organic', 'search']).filter(function (x, i, a) { return a.indexOf(x) === i && X().channel(x); }).map(function (id) {
        var ch = X().channel(id), st = X().status(world(), id);
        return h`<li key=${id} className="chx-check"><strong>${ch.label}</strong> <span className="chx-note">${X().CONSENT_TYPES[ch.consent]} consent. ${ch.limits}</span><br /><span className="chx-note">Needs: ${ch.checklist.join('; ')}.${st.state === 'not-connected' ? ' ' + st.text : ''}</span></li>`; })}</ul><//>
      ${s ? null : null}
    <//>`;
  }
  function CampaignChannels(p) {
    var c = p.campaign;
    return h`<div className="chx-wrap" id="chx-wrap">
      <${SendKind} campaign=${c} />
      <${Channels} campaign=${c} />
      <${Rollout} key=${c.id + (c.rollout ? c.rollout.state + (c.rollout.stageIdx || 0) : '')} campaign=${c} />
      <${Limits} campaign=${c} />
    </div>`;
  }
  MC.views.CampaignChannels = CampaignChannels;

  /* ======================= an audience: reach per channel and ad platform sync ======================= */
  function SyncRow(p) {
    var s = p.seg, plat = p.platform, w = world(), rec = X().syncOf(w, s.id, plat), ks = R().useState(rec ? rec.keys : ['email']), keys = ks[0], setKeys = ks[1], ms = R().useState(null), msg = ms[0], setMsg = ms[1], Check = ui('Checkbox');
    var pl = X().syncPlan(w, s.id, plat, keys);
    function toggle(k, on) { var n = on ? keys.concat([k]) : keys.filter(function (x) { return x !== k; }); setKeys(n.length ? n : keys); }
    function run() { var r = act('chx/syncAudience', { audienceId: s.id, platform: plat, keys: keys }, 'Sync recorded.'); setMsg(r.ok ? null : { tone: 'crit', text: r.error }); }
    return h`<div className="chx-sync" data-platform=${plat}>
      <p><strong>${X().PLATFORMS[plat]}</strong> ${plat === 'google' ? 'Customer Match' : 'Custom Audiences'}</p>
      <div className="chx-row"><${Check} id=${'chx-key-e-' + plat} label="Email" checked=${keys.indexOf('email') >= 0} onChange=${function (v) { toggle('email', v); }} /><${Check} id=${'chx-key-p-' + plat} label="Phone" checked=${keys.indexOf('phone') >= 0} onChange=${function (v) { toggle('phone', v); }} /></div>
      <p className=${cx('chx-note', pl.tooSmall && 'is-warn')} id=${'chx-plan-' + plat}>${pl.text}</p>
      ${rec ? (rec.state === 'synced' ? h`<p className="chx-facts num" id=${'chx-last-' + plat}>Last sync ${when(rec.lastTick)}: ${num(rec.active)} active, match rate ${Math.round(rec.matchRate * 100)}%, ${num(rec.added)} added, ${num(rec.removed)} removed.</p>`
        : h`<p className="chx-bad" role="alert" id=${'chx-err-' + plat}>${rec.error}</p>`) : h`<p className="chx-note">Not synced yet.</p>`}
      <div className="chx-row"><${Btn} kind=${rec && rec.state === 'error' ? 'primary' : 'secondary'} size="sm" id=${'chx-sync-' + plat} onClick=${run}>${rec && rec.state === 'error' ? 'Retry' : (rec ? 'Sync again' : 'Sync')}<//></div>
      <${Msg} msg=${msg} />
    </div>`;
  }
  function AudienceChannels(p) {
    var w = world(), s = w.segments.byId[p.segmentId];
    sub(function (x) { return x.chx; });
    if (!s) return null;
    var r = X().reach(w, s.id);
    return h`<${Details} id=${'chx-aud-' + s.id} summary="Reach by channel and ad platforms">
      <p className="chx-note">Of ${plural(r.total, 'person', 'people')}, who each channel can reach today. Consent is checked per channel: text consent is never taken from email consent.</p>
      <table className="chx-table" aria-label="Reach by channel"><thead><tr><th scope="col">Channel</th><th scope="col">People</th><th scope="col">Share</th><th scope="col">Why not the rest</th></tr></thead><tbody>${r.rows.map(function (x) {
        return h`<tr key=${x.ch}><th scope="row">${x.label}</th><td className="num">${num(x.n)}</td><td className="num">${Math.round(x.pct * 100)}%</td><td>${x.reason}</td></tr>`; })}</tbody></table>
      ${isReal() ? h`<p className="chx-note">Ad platforms are not connected in this workspace. Connect Google or Meta under Data, Sources; until then a sync is refused and nothing is sent.</p>` : null}
      <div className="chx-syncs"><${SyncRow} seg=${s} platform="google" /><${SyncRow} seg=${s} platform="meta" /></div>
    <//>`;
  }
  MC.views.AudienceChannels = AudienceChannels;

  /* ======================= journey step settings ======================= */
  var CH_NAME = { email: 'Email', sms: 'SMS', push: 'Push', inapp: 'In-app' };
  function chxStepFields(p) {
    var s = p.step, J = MC.journey, ro = p.readOnly, Select = ui('Select'), TI = ui('TextInput'), Check = ui('Checkbox'), w = world();
    var out = [];
    if (s.type === 'goal') {
      out.push(h`<${Field} key="ev" id="cmp-step-goal" label="They have…" hint="People who have already done this leave the journey here, counted as reaching the goal. Everyone else carries on."><${Select} id="cmp-step-goal" value=${s.event} disabled=${ro} options=${Object.keys(J.EVENT_DID).map(function (k) { return { value: k, label: J.EVENT_DID[k][0].toUpperCase() + J.EVENT_DID[k].slice(1) }; })} onChange=${function (v) { p.patch({ event: v }); }} /><//>`);
    } else if (s.type === 'best') {
      var order = s.order || [];
      out.push(h`<fieldset key="order" className="chx-fs"><legend className="chx-label">Channels to try, in order</legend>${J.BEST_CHANNELS.map(function (ch) {
        var on = order.indexOf(ch) >= 0;
        return h`<div key=${ch} className="chx-row"><${Check} id=${'cmp-best-' + ch} label=${CH_NAME[ch]} checked=${on} disabled=${ro} onChange=${function (v) { var n = v ? order.concat([ch]) : order.filter(function (x) { return x !== ch; }); p.patch({ order: n }); }} />
          ${on && order.indexOf(ch) > 0 && !ro ? h`<${Btn} kind="ghost" size="sm" aria-label=${'Try ' + CH_NAME[ch] + ' earlier'} onClick=${function () { var n = order.slice(), i = n.indexOf(ch); n.splice(i - 1, 0, n.splice(i, 1)[0]); p.patch({ order: n }); }}>Earlier<//>` : null}</div>`; })}</fieldset>`);
      out.push(h`<${Field} key="rule" id="cmp-best-rule" label="Choose by" hint="No hidden model: this is the rule, stated."><${Select} id="cmp-best-rule" value=${s.rule || 'recent'} disabled=${ro} options=${[{ value: 'recent', label: 'The channel they engage with most, then the order above' }, { value: 'first', label: 'The order above' }]} onChange=${function (v) { p.patch({ rule: v }); }} /><//>`);
      var ex = []; for (var i = 0; i < w.profiles.n && ex.length < 3; i += Math.max(1, Math.floor(w.profiles.n / 7))) ex.push(i);
      out.push(h`<div key="pv" id="cmp-best-preview"><p className="chx-label">Preview for three people</p><ul className="chx-list">${ex.map(function (i) { var r = X().bestChannel(w, i, s, p.campaign); return h`<li key=${i}>${w.profiles.name && w.profiles.name[i] ? w.profiles.name[i] + ': ' : 'Person ' + (i + 1) + ': '}${r.reason}</li>`; })}</ul></div>`);
    } else if (s.type === 'engage') {
      var ec = X().engagementCounts(w, null);
      out.push(h`<div key="eg" id="cmp-engage-counts"><p className="chx-note">From opens and clicks over the messages each person was sent. Today: ${J.ENGAGE.map(function (k) { return num(ec[k]) + ' ' + J.ENGAGE_LABEL[k].toLowerCase(); }).join(', ')}. The paths below always add up to everyone who enters.</p></div>`);
    } else if (s.type === 'sync') {
      var segs = (w.segments.order || []).map(function (id) { return w.segments.byId[id]; }).filter(Boolean), pl = s.audienceId ? X().syncPlan(w, s.audienceId, s.platform, ['email', 'phone']) : null;
      out.push(h`<${Field} key="pl" id="cmp-sync-plat" label="Platform"><${Select} id="cmp-sync-plat" value=${s.platform} disabled=${ro} options=${Object.keys(J.SYNC_PLATFORMS).map(function (k) { return { value: k, label: J.SYNC_PLATFORMS[k] }; })} onChange=${function (v) { p.patch({ platform: v }); }} /><//>`);
      out.push(h`<${Field} key="op" id="cmp-sync-op" label="What to do"><${Select} id="cmp-sync-op" value=${s.op} disabled=${ro} options=${[{ value: 'add', label: 'Add people to the audience' }, { value: 'remove', label: 'Remove people from it' }]} onChange=${function (v) { p.patch({ op: v }); }} /><//>`);
      out.push(h`<${Field} key="au" id="cmp-sync-aud" label="Ad audience (one of yours)"><${Select} id="cmp-sync-aud" value=${s.audienceId || ''} disabled=${ro} options=${[{ value: '', label: 'Pick an audience' }].concat(segs.map(function (x) { return { value: x.id, label: x.name }; }))} onChange=${function (v) { p.patch({ audienceId: v }); }} /><//>`);
      out.push(h`<p key="pn" className=${cx('chx-note', pl && pl.tooSmall && 'is-warn')}>${pl ? pl.text : 'Pick an audience to see how many would match.'}${isReal() ? ' Ad platforms are not connected here, so nothing is sent.' : ''}</p>`);
    } else if (s.type === 'webhook') {
      out.push(h`<${Field} key="url" id="cmp-hook-url" label="Address (https)" hint="Called once per person who reaches this step. If it fails, the person carries on and the call waits in the retry queue."><${TI} id="cmp-hook-url" value=${s.url || ''} disabled=${ro} onChange=${function (v) { p.patch({ url: v }); }} /><//>`);
      out.push(h`<div key="pay" id="cmp-hook-payload"><p className="chx-label">What is sent (dry run)</p><pre className="chx-pre">${JSON.stringify({ person_id: 'p-0001', campaign_id: p.campaign.id, step_id: s.id, reached_at: 'ISO time', consent: { email: true } }, null, 2)}</pre><p className="chx-note">These fields only. No name, email address or order is sent.${isReal() ? ' Nothing is called from here until a destination is connected.' : ''}</p></div>`);
    }
    if (s.type === 'webhook' || s.type === 'sync') {
      var q = X().hookQueue(w, p.campaign.id).filter(function (x) { return x.stepId === s.id; })[0];
      if (q) out.push(h`<div key="q" className="chx-bad" role="status" id="cmp-hook-queue"><p>${plural(q.left, 'call')} failed. ${q.error}</p><${Btn} kind="secondary" size="sm" id="cmp-hook-retry" onClick=${function () { act('chx/retryHook', { campaignId: p.campaign.id, stepId: s.id }, 'Retried.'); }}>Retry<//></div>`);
    }
    return h`<div className="chx-step">${out}</div>`;
  }
  MC.views.chxStepFields = chxStepFields;

  /* ======================= an offer: the sentence, a worked example, the margin ======================= */
  function OfferPreview(p) {
    var o = p.offer, w = world();
    if (!o) return null;
    var wk = MC.offers.worked(w, MC.offers.norm(o)), exact = MC.offers.exact(o);
    return h`<div className="chx-offer" id="chx-offer-preview">
      <p className="chx-sentence" id="chx-offer-sentence">${MC.offers.sentence(MC.offers.norm(o))}</p>
      <p className=${cx('chx-note', !wk.floorOk && 'is-warn')} id="chx-offer-worked">${wk.text}</p>
      ${exact ? null : h`<p className="chx-note" id="chx-offer-modelled">${MC.offers.TIER_NOTE}</p>`}
    </div>`;
  }
  MC.views.OfferPreview = OfferPreview;
})();
