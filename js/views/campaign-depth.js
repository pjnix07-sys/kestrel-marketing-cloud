/* Marketing Cloud - Campaign depth screens (Phase 7 wave 2, lane W2). Mounted by js/views/campaigns.js:
   MC.views.CampaignSetup {campaign}      the "Set-up" tab of a campaign: sending plan, languages, test, holdout, return, clone
   MC.views.CampaignBulkEdit {ids,onDone}  under the list: dates, budget and tags for the selected campaigns, with a preview and one undo
   MC.views.CampaignRules                  the "Templates and rules" tab: naming convention, templates, test addresses
   MC.views.CampaignCalendar               the calendar: week, month or quarter, swimlanes, conflicts shown before a move
   Everything reads MC.cdepth / MC.offers and changes things only through logged catalog actions, each with Undo. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var R = function () { return window.React; };
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function num(n) { return MC.fmt.num(Math.round(n)); }
  function money(n, o) { return MC.fmt.money(n, o); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : (b || a + 's')); }
  function world() { return MC.store.getState(); }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  function Field(p) { var F = ui('Field'); return h`<${F} id=${p.id} label=${p.label} hint=${p.hint} error=${p.error}>${p.children}<//>`; }
  function sub(sel) { return MC.hooks.useSelect(sel); }
  function toast(text, tone, actions) { try { MC.uiStore.addToast({ text: text, tone: tone || 'good', actions: actions || [] }); } catch (e) { /* shell not ready */ } }
  // Dispatch one logged action; a toast carries Undo (the action's own inverse) unless you pass your own.
  function act(type, payload, text, undo) {
    var C = MC.catalog, inv = [];
    try { inv = C.inverse(world(), { type: type, payload: payload }) || []; } catch (e) { inv = []; }
    var r = MC.store.dispatch({ type: type, payload: payload });
    if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'That did not work.' };
    var back = undo || (inv.length ? C.substituteCreated(inv, r.created || [])[0] : null);
    if (text) toast(text, 'good', back ? [{ label: 'Undo', kind: 'dispatch', action: back }] : []);
    return r;
  }
  function Msg(p) { return p.msg ? h`<p className=${cx('cpd-msg', 'is-' + (p.msg.tone || 'good'))} role=${p.msg.tone === 'crit' ? 'alert' : 'status'} id=${p.id}>${p.msg.text}</p>` : null; }
  function dayShort(d) { return MC.time.dayLabel(d, { style: 'short' }); }
  function dateTick(s) { var d = MC.time.dayOfYmd(s); return d === null || d === undefined ? null : d * 24; }
  function chLabel(c) { return MC.CH.LABEL[c] || c; }
  function openCampaign(id, tab) { try { MC.uiStore.setFocus('campaigns', { mode: 'detail', id: id, tab: tab || 'overview' }); } catch (e) { /* noop */ } }
  function Sec(p) { return h`<section className="cpd-sec" aria-labelledby=${p.id + '-t'} id=${p.id}><h3 className="cpd-h3" id=${p.id + '-t'}>${p.title}</h3>${p.lede ? h`<p className="cpd-note">${p.lede}</p>` : null}${p.children}</section>`; }

  /* ================================================================ sending plan: hour, throttle, batches per channel */
  function ChannelPlan(p) {
    var c = p.campaign, ch = p.channel, w = world(), sc = MC.cdepth.schedule(w, c.id)[ch];
    var st = R().useState({ hour: String(sc.hour), perHour: sc.perHour === null ? '' : sc.perHour, batches: sc.batches, gap: sc.gapHours }), d = st[0], setD = st[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1], Select = ui('Select'), NumberInput = ui('NumberInput');
    function set(k, v) { var x = Object.assign({}, d); x[k] = v; setD(x); setMsg(null); }
    var hours = [{ value: 'adaptive', label: 'Each person’s best hour' }];
    for (var i = 0; i < 24; i++) hours.push({ value: String(i), label: MC.fmt.hour(i) });
    var live = c.status === 'completed';
    var plan = MC.cdepth.batchPlan(w, c.id, ch);
    function save() {
      var hr = d.hour === 'adaptive' ? 'adaptive' : +d.hour, patch = {};
      if (+d.batches !== sc.batches) patch.batches = +d.batches;
      if (+d.gap !== sc.gapHours) patch.gapHours = +d.gap;
      var ph = d.perHour === '' || d.perHour == null ? null : +d.perHour;
      if (ph !== sc.perHour) patch.perHour = ph;
      var did = [];
      if (hr !== sc.hour) { var r1 = act('campaign/setSendHour', { id: c.id, channel: ch, hour: hr }, null); if (!r1.ok) { setMsg({ tone: 'crit', text: r1.error }); return; } did.push('time'); }
      if (Object.keys(patch).length) { var r2 = act('cdepth/setSchedule', { id: c.id, channel: ch, patch: patch }, null); if (!r2.ok) { setMsg({ tone: 'crit', text: r2.error }); return; } did.push('plan'); }
      if (!did.length) { setMsg({ tone: 'good', text: 'Nothing changed.' }); return; }
      setMsg({ tone: 'good', text: 'Saved the ' + chLabel(ch).toLowerCase() + ' sending plan.' });
    }
    return h`<div className="cpd-chan" id=${'cpd-plan-' + ch}>
      <h4 className="cpd-h4">${chLabel(ch)}</h4>
      <div className="cpd-grid">
        <${Field} id=${'cpd-hr-' + ch} label="Send at"><${Select} id=${'cpd-hr-' + ch} value=${d.hour} options=${hours} disabled=${live} onChange=${function (v) { set('hour', v); }} /><//>
        <${Field} id=${'cpd-ph-' + ch} label="At most per hour" hint="Empty for no limit."><${NumberInput} id=${'cpd-ph-' + ch} value=${d.perHour} min=${100} disabled=${live} onChange=${function (v) { set('perHour', v == null ? '' : v); }} /><//>
        <${Field} id=${'cpd-bt-' + ch} label="Batches"><${NumberInput} id=${'cpd-bt-' + ch} value=${d.batches} min=${1} max=${12} disabled=${live} onChange=${function (v) { set('batches', v == null ? 1 : v); }} /><//>
        <${Field} id=${'cpd-gp-' + ch} label="Hours between batches"><${NumberInput} id=${'cpd-gp-' + ch} value=${d.gap} min=${0} max=${72} disabled=${live} onChange=${function (v) { set('gap', v == null ? 0 : v); }} /><//>
      </div>
      ${plan ? h`<p className="cpd-note" id=${'cpd-plansum-' + ch}>${plan.text} ${num(plan.people)} people${plan.rows.length > 1 ? ': ' + plan.rows.map(function (r) { return num(r.people); }).join(' + ') : ''}.</p>` : null}
      <div className="cpd-actions"><${Btn} kind="secondary" size="sm" id=${'cpd-plansave-' + ch} disabled=${live} onClick=${save}>Save ${chLabel(ch).toLowerCase()} plan<//></div>
      <${Msg} msg=${msg} />
    </div>`;
  }
  /* ================================================================ languages (Copy Drafter drafts, you review) */
  function Languages(p) {
    var c = p.campaign, w = world(), L = MC.cdepth.langs(w, c.id), cd = MC.cdepth;
    var locs = cd.LOCALES(), st = R().useState(locs.length ? locs[0].id : ''), loc = st[0], setLoc = st[1];
    var ds = R().useState(null), draft = ds[0], setDraft = ds[1], bs = R().useState(false), busy = bs[0], setBusy = bs[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1], Select = ui('Select'), TI = ui('TextInput');
    var units = cd.textUnits(w, c.id);
    function make() {
      setBusy(true); setMsg(null);
      cd.draftTranslation(world(), c.id, loc).then(function (r) {
        setBusy(false); setDraft({ locale: loc, source: r.source, items: r.items });
        setMsg({ tone: 'good', text: r.source === 'claude' ? 'The Copy Drafter wrote ' + plural(r.items.filter(function (x) { return x.to; }).length, 'line') + ' with Claude. Read them, fix what you want, then save.' : 'Claude is not connected, so nothing is made up. Write each line yourself, then save.' });
      });
    }
    function edit(i, v) { var items = draft.items.map(function (x, k) { return k === i ? Object.assign({}, x, { to: v }) : x; }); setDraft(Object.assign({}, draft, { items: items })); }
    function save() {
      var items = draft.items.filter(function (x) { return String(x.to || '').trim(); });
      var r = act('cdepth/lang', { id: c.id, locale: draft.locale, op: 'draft', items: items, source: draft.source }, 'Saved the ' + MC.templates.localeLabel(draft.locale) + ' draft for review.');
      if (!r.ok) setMsg({ tone: 'crit', text: r.error }); else { setDraft(null); setMsg({ tone: 'good', text: 'Saved for review.' }); }
    }
    function review(locale, op) { var r = act('cdepth/lang', { id: c.id, locale: locale, op: op }, op === 'approve' ? 'Approved the ' + MC.templates.localeLabel(locale) + ' version.' : 'Removed ' + MC.templates.localeLabel(locale) + '.'); if (!r.ok) setMsg({ tone: 'crit', text: r.error }); }
    function reopen(locale) { var cur = L[locale]; setDraft({ locale: locale, source: cur.source, items: cur.items.map(function (x) { return Object.assign({}, x); }) }); }
    var have = Object.keys(L).sort();
    return h`<${Sec} id="cpd-langs" title="Languages" lede=${units.length ? 'The Copy Drafter drafts each language for you to review. Nothing is used until you approve it, and approved versions are kept with the campaign. Sending each person the version in their language is not switched on yet.' : 'Write the campaign’s copy first; then the Copy Drafter can draft it in other languages.'}>
      ${have.length ? h`<ul className="cpd-list" id="cpd-lang-list">${have.map(function (k) {
        var s = cd.langState(w, c.id, k);
        return h`<li key=${k} className="cpd-row"><span><strong>${MC.templates.localeLabel(k)}</strong> <span className=${cx('cpd-pill', 'is-' + s.state)}>${s.state === 'approved' ? 'Approved' : 'Waiting for review'}</span> <span className="cpd-note">${s.done} of ${s.total} lines${s.source === 'claude' ? ', written with Claude' : ''}</span></span>
          <span className="cpd-actions"><${Btn} kind="secondary" size="sm" onClick=${function () { reopen(k); }}>${s.state === 'approved' ? 'Read' : 'Review'}<//>
          ${s.state === 'draft' ? h`<${Btn} kind="secondary" size="sm" id=${'cpd-lang-ok-' + k} onClick=${function () { review(k, 'approve'); }}>Approve<//>` : null}
          <${Btn} kind="secondary" size="sm" onClick=${function () { review(k, 'remove'); }}>Remove<//></span></li>`;
      })}</ul>` : null}
      ${units.length ? h`<div className="cpd-grid"><${Field} id="cpd-lang-pick" label="Language"><${Select} id="cpd-lang-pick" value=${loc} options=${locs.map(function (l) { return { value: l.id, label: l.label }; })} onChange=${setLoc} /><//>
        <div className="cpd-actions cpd-end"><${Btn} kind="secondary" id="cpd-lang-draft" busy=${busy} onClick=${make}>${have.indexOf(loc) >= 0 ? 'Draft the missing lines' : 'Ask the Copy Drafter'}<//></div></div>` : null}
      ${draft ? h`<div className="cpd-draft" id="cpd-lang-draft-box"><h4 className="cpd-h4">${MC.templates.localeLabel(draft.locale)}, for review</h4>
        <ul className="cpd-list">${draft.items.map(function (x, i) {
          var u = units.filter(function (y) { return y.variantId === x.variantId && y.field === x.field; })[0];
          return h`<li key=${i} className="cpd-line"><span className="cpd-from"><span className="cpd-tag">${u ? chLabel(u.channel) + ' ' + u.name + ', ' + x.field : x.field}</span> ${x.from}</span>
            <${TI} id=${'cpd-line-' + i} value=${x.to} placeholder="Write it here" onChange=${function (v) { edit(i, v); }} /></li>`;
        })}</ul>
        <div className="cpd-actions"><${Btn} kind="secondary" id="cpd-lang-save" onClick=${save}>Save for review<//><${Btn} kind="secondary" size="sm" onClick=${function () { setDraft(null); }}>Close<//></div></div>` : null}
      <${Msg} msg=${msg} />
    <//>`;
  }

  /* ================================================================ A/B/n and multivariate, sized by the Experiment Lead */
  var MV_FIELDS = { email: ['subject', 'preheader', 'headline', 'body', 'cta'], sms: ['sms'], push: ['pushTitle', 'pushBody'] };
  var MDES = [0.1, 0.15, 0.2, 0.3];
  function TestSetup(p) {
    var c = p.campaign, w = world(), cd = MC.cdepth, X = MC.experiments;
    var owned = c.channels.filter(function (x) { return MC.CH.OWNED.indexOf(x) >= 0; });
    var s1 = R().useState(owned[0] || ''), ch = s1[0], setCh = s1[1];
    var s2 = R().useState('abn'), kind = s2[0], setKind = s2[1];
    var s3 = R().useState(0.15), mde = s3[0], setMde = s3[1];
    var s4 = R().useState('click_rate'), metric = s4[0], setMetric = s4[1];
    var s5 = R().useState([{ field: (MV_FIELDS[owned[0]] || ['subject'])[0], levels: '' }, { field: '', levels: '' }]), factors = s5[0], setFactors = s5[1];
    var s6 = R().useState({}), pick = s6[0], setPick = s6[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1], Select = ui('Select'), Seg = ui('Segmented');
    if (!X || !owned.length) return h`<${Sec} id="cpd-test" title="A/B/n and multivariate test" lede="This campaign has no email, SMS or push channel to test."><//>`;
    var vars = X.liveVariants(w, c.id, ch) || [];
    var chosen = vars.filter(function (v) { return pick[v.id] !== false; }).slice(0, 6);
    var design = kind === 'mv' ? cd.mvDesign(factors.filter(function (f) { return f.field; }).map(function (f) { return { name: f.field, field: f.field, levels: f.levels.split('\n') }; })) : null;
    var arms = kind === 'mv' ? (design && design.combos.length >= 2 ? design.combos.length : 2) : Math.max(2, chosen.length);
    var size = cd.sizeTest(w, c.id, ch, arms, mde, metric);
    var active = X.active(w, c.id, ch);
    function setF(i, k, v) { setFactors(factors.map(function (f, j) { return j === i ? Object.assign({}, f, { [k]: v }) : f; })); setMsg(null); }
    function create() {
      var ids, control;
      if (kind === 'abn') {
        if (chosen.length < 2) { setMsg({ tone: 'crit', text: 'Pick at least two versions to compare.' }); return; }
        ids = chosen.map(function (v) { return v.id; }); control = ids[0];
      } else {
        if (!design || !design.ok) { setMsg({ tone: 'crit', text: design ? design.reason : 'Add what to vary.' }); return; }
        if (c.status === 'completed') { setMsg({ tone: 'crit', text: 'Completed campaigns can’t be changed.' }); return; }
        var base = vars[0] || cd.activeVariants(w, c.id).filter(function (v) { return v.channel === ch; })[0];
        ids = [];
        for (var i = 0; i < design.combos.length; i++) {
          var cb = design.combos[i], r = MC.store.dispatch({ type: 'variant/create', payload: { variant: { campaignId: c.id, channel: ch, name: 'MV' + (i + 1), fields: Object.assign({}, base ? base.fields : {}, cb.fields), tone: base ? base.tone : c.tone, offer: c.offer }, share: 0 } });
          if (!r || !r.ok) { setMsg({ tone: 'crit', text: (r && r.error) || 'Could not add a version.' }); return; }
          ids.push(r.created[0]);
        }
        control = ids[0];
      }
      var split = {}; ids.forEach(function (id) { split[id] = Math.round(10000 / ids.length) / 10000; });
      var sum = 0; ids.forEach(function (id) { sum += split[id]; }); split[ids[0]] = Math.round((split[ids[0]] + (1 - sum)) * 10000) / 10000;
      var q = kind === 'mv' ? 'Which combination of ' + factors.filter(function (f) { return f.field; }).map(function (f) { return f.field; }).join(' and ') + ' works best on ' + chLabel(ch).toLowerCase() + '?' : 'Which of these ' + chLabel(ch).toLowerCase() + ' versions works best?';
      var r2 = act('experiment/create', { question: q, kind: 'variants', target: { campaignId: c.id, channel: ch }, variants: ids, control: control, split: split, primary: metric, guardrails: ['unsub_rate'], mde: mde,
        plan: size.ok ? { perArm: size.perArm, total: size.total, days: size.days, sizedBy: 'experiments' } : null }, 'Test added: ' + q + ' It starts from the Results page.');
      setMsg(r2.ok ? { tone: 'good', text: 'Test added with ' + ids.length + ' versions. Start it from Results, Experiments.' } : { tone: 'crit', text: r2.error });
    }
    return h`<${Sec} id="cpd-test" title="A/B/n and multivariate test" lede="Compare two to six versions on one channel. The Experiment Lead sizes it so you know how many sends it needs before anyone calls a winner.">
      <div className="cpd-grid">
        <${Field} id="cpd-t-ch" label="Channel"><${Select} id="cpd-t-ch" value=${ch} options=${owned.map(function (x) { return { value: x, label: chLabel(x) }; })} onChange=${function (v) { setCh(v); setPick({}); }} /><//>
        <${Field} id="cpd-t-kind" label="Kind"><${Seg} id="cpd-t-kind" label="Kind of test" value=${kind} options=${[{ value: 'abn', label: 'A/B/n' }, { value: 'mv', label: 'Multivariate' }]} onChange=${setKind} /><//>
        <${Field} id="cpd-t-m" label="Decided by"><${Select} id="cpd-t-m" value=${metric} options=${cd.TEST_METRICS.map(function (m) { return { value: m[0], label: m[1] }; })} onChange=${setMetric} /><//>
        <${Field} id="cpd-t-mde" label="Smallest change worth finding"><${Select} id="cpd-t-mde" value=${String(mde)} options=${MDES.map(function (m) { return { value: String(m), label: Math.round(m * 100) + '%' }; })} onChange=${function (v) { setMde(+v); }} /><//>
      </div>
      ${kind === 'abn' ? h`<fieldset className="cpd-fieldset"><legend className="cpd-legend">Versions to compare</legend>
        ${vars.length < 2 ? h`<p className="cpd-note">This channel has ${vars.length} live version${vars.length === 1 ? '' : 's'}. Add another in Content, or choose multivariate to build them from what you want to vary.</p>`
          : vars.map(function (v) { return h`<label key=${v.id} className="cpd-check"><input type="checkbox" id=${'cpd-t-v-' + v.id} checked=${pick[v.id] !== false} onChange=${function (e) { var n = Object.assign({}, pick); n[v.id] = e.target.checked; setPick(n); }} /> Version ${v.name}: ${String((v.fields && (v.fields.subject || v.fields.headline || v.fields.sms || v.fields.pushTitle)) || '').slice(0, 70)}</label>`; })}</fieldset>`
        : h`<div className="cpd-mv" id="cpd-mv">${factors.map(function (f, i) { return h`<div key=${i} className="cpd-grid">
            <${Field} id=${'cpd-mv-f' + i} label=${'What to vary ' + (i + 1)}><${Select} id=${'cpd-mv-f' + i} value=${f.field} placeholder="None" allowEmpty=${true} options=${(MV_FIELDS[ch] || []).map(function (x) { return { value: x, label: x }; })} onChange=${function (v) { setF(i, 'field', v); }} /><//>
            <${Field} id=${'cpd-mv-l' + i} label="Versions, one a line"><textarea id=${'cpd-mv-l' + i} className="cpd-area" rows="3" value=${f.levels} onChange=${function (e) { setF(i, 'levels', e.target.value); }}></textarea><//></div>`; })}
          <p className=${cx('cpd-note', design && !design.ok && 'is-bad')} id="cpd-mv-sum">${design ? (design.ok ? design.combos.length + ' combinations: ' + design.combos.map(function (x) { return x.label; }).join('; ') + '.' : design.reason) : ''}</p></div>`}
      <p className=${cx('cpd-note', !size.ok && 'is-bad')} id="cpd-t-size">${size.ok ? 'The Experiment Lead: ' + size.text : 'The Experiment Lead: ' + size.text}</p>
      ${active ? h`<p className="cpd-note is-bad">${chLabel(ch)} already has a test running on this campaign. Finish it first.</p>` : null}
      <div className="cpd-actions"><${Btn} kind="secondary" id="cpd-t-create" disabled=${!!active} onClick=${create}>${kind === 'mv' ? 'Make the versions and the test' : 'Add the test'}<//></div>
      <${Msg} msg=${msg} id="cpd-t-msg" />
    <//>`;
  }

  /* ================================================================ holdout, return, clone */
  function Holdout(p) {
    var c = p.campaign, w = world(), info = MC.cdepth.holdoutInfo(w, c.id), editable = c.status === 'draft' || c.status === 'scheduled';
    var st = R().useState(info.pct), v = st[0], setV = st[1], ms = R().useState(null), msg = ms[0], setMsg = ms[1], NumberInput = ui('NumberInput');
    var rs = R().useState(c.holdoutReason || ''), why = rs[0], setWhy = rs[1], TI = ui('TextInput');   /* P8-F: no holdout needs a reason */
    function save() { var r = act('cdepth/setHoldout', { id: c.id, pct: Math.round(+v), reason: Math.round(+v) === 0 ? why : undefined }, 'Holdout set to ' + Math.round(+v) + '%.'); setMsg(r.ok ? { tone: 'good', text: 'Saved.' } : { tone: 'crit', text: r.error }); }
    return h`<${Sec} id="cpd-holdout" title="Holdout" lede="A share of the audience is never messaged by this campaign, so what it added can be measured against them.">
      <p className="cpd-note" id="cpd-hold-sum">${info.text}</p>
      ${info.lift ? h`<p className="cpd-note num">Measured so far: ${info.lift.liftPct > 0 ? '+' : ''}${(Math.round(info.lift.liftPct * 10) / 10)}% revenue per person, range ${Math.round(info.lift.lo * 10) / 10}% to ${Math.round(info.lift.hi * 10) / 10}%.</p>` : null}
      <div className="cpd-grid"><${Field} id="cpd-hold" label="Held out of this campaign (%)" hint=${editable ? '0 to 30. A larger holdout reads results sooner and sends to fewer people.' : 'It can only change before the campaign starts.'}><${NumberInput} id="cpd-hold" value=${v} min=${0} max=${30} disabled=${!editable} onChange=${function (x) { setV(x == null ? 0 : x); setMsg(null); }} /><//>
        ${Math.round(+v) === 0 && editable ? h`<${Field} id="cpd-hold-why" label="Why no holdout?" hint="It is recorded in Activity."><${TI} id="cpd-hold-why" value=${why} onChange=${setWhy} /><//>` : null}
        <div className="cpd-actions cpd-end"><${Btn} kind="secondary" size="sm" id="cpd-hold-save" disabled=${!editable || (Math.round(+v) === info.pct && !(Math.round(+v) === 0 && why && why !== c.holdoutReason))} onClick=${save}>Save holdout<//></div></div>
      <${Msg} msg=${msg} />
    <//>`;
  }
  function Return(p) {
    var c = p.campaign, w = world(), r = MC.cdepth.roi(w, c.id);
    var st = R().useState({ budget: c.budget.total || '', orders: '', aov: r ? Math.round(r.aov) : 80, margin: r ? Math.round(r.margin * 100) : 40 }), d = st[0], setD = st[1], NumberInput = ui('NumberInput');
    var plan = MC.cdepth.roiPlan({ budget: d.budget, orders: d.orders, aov: d.aov, marginPct: d.margin });
    function set(k, v) { var x = Object.assign({}, d); x[k] = v; setD(x); }
    return h`<${Sec} id="cpd-roi" title="Return on spend" lede="What the campaign cost and what it gave back, read against the held-out group, never a made-up number.">
      <p className="cpd-note" id="cpd-roi-sum">${r ? r.text : 'Nothing to read yet.'}</p>
      ${r && r.spend > 0 ? h`<table className="cpd-table" aria-label="Return on spend"><tbody>
        <tr><th scope="row">Spent</th><td className="num">${money(r.spend)}</td></tr><tr><th scope="row">Credited revenue</th><td className="num">${money(r.credited)}</td></tr>
        <tr><th scope="row">Orders</th><td className="num">${num(r.orders)}</td></tr><tr><th scope="row">Orders to break even</th><td className="num">${num(r.breakEvenOrders)}</td></tr>
        ${r.ready ? h`<tr><th scope="row">Added by the campaign</th><td className="num">${money(r.incremental.mid)} (${money(r.incremental.lo)} to ${money(r.incremental.hi)})</td></tr>
        <tr><th scope="row">Profit after margin</th><td className="num">${money(r.profit.mid)} (${money(r.profit.lo)} to ${money(r.profit.hi)})</td></tr>` : null}</tbody></table>` : null}
      ${r && r.marginAssumed ? h`<p className="cpd-note">Margin is assumed (${Math.round(r.margin * 100)}%). Set your real margin under Offers, Margin guardrail.</p>` : null}
      <${MC.ui.Details} id="cpd-roi-calc" summary="Work out a return before you spend"><div className="cpd-grid">
        <${Field} id="cpd-rc-b" label="Budget ($)"><${NumberInput} id="cpd-rc-b" value=${d.budget} min=${1} onChange=${function (v) { set('budget', v == null ? '' : v); }} /><//>
        <${Field} id="cpd-rc-o" label="Expected orders"><${NumberInput} id="cpd-rc-o" value=${d.orders} min=${0} onChange=${function (v) { set('orders', v == null ? '' : v); }} /><//>
        <${Field} id="cpd-rc-a" label="Average order ($)"><${NumberInput} id="cpd-rc-a" value=${d.aov} min=${1} onChange=${function (v) { set('aov', v == null ? '' : v); }} /><//>
        <${Field} id="cpd-rc-m" label="Margin (%)"><${NumberInput} id="cpd-rc-m" value=${d.margin} min=${1} max=${100} onChange=${function (v) { set('margin', v == null ? '' : v); }} /><//></div>
        <p className="cpd-note" id="cpd-rc-out">${plan.text}</p><//>
    <//>`;
  }
  function Clone(p) {
    var c = p.campaign, w = world(), st = R().useState({ name: '', shift: '', seg: '', offer: '', find: '', rep: '' }), d = st[0], setD = st[1], ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var Select = ui('Select'), TI = ui('TextInput'), NumberInput = ui('NumberInput');
    function set(k, v) { var x = Object.assign({}, d); x[k] = v; setD(x); setMsg(null); }
    var map = { name: d.name, shiftDays: d.shift === '' ? undefined : +d.shift, segmentId: d.seg || undefined, offerId: d.offer || undefined, find: d.find, replace: d.rep };
    var pl = MC.cdepth.clonePlan(w, c.id, map), offers = MC.offers ? MC.offers.list(w).filter(function (o) { return o.status !== 'archived' && MC.offers.sendable(o); }) : [];
    function go() {
      var r = act('cdepth/clone', { id: c.id, map: map }, null);
      if (!r.ok) { setMsg({ tone: 'crit', text: r.error }); return; }
      var nid = r.info && r.info.campaignId || r.created[0];
      toast('Cloned as a draft.', 'good', [{ label: 'Undo', kind: 'dispatch', action: { type: 'campaign/remove', payload: { id: nid } } }]);
      openCampaign(nid, 'overview');
    }
    return h`<${Sec} id="cpd-clone" title="Clone with changes" lede="Copy this campaign as a draft, swapping the audience, the offer or a word as you go.">
      <div className="cpd-grid">
        <${Field} id="cpd-cl-n" label="Name" hint=${pl.ok && pl.suggestion ? 'The naming pattern suggests “' + pl.suggestion + '”.' : null}><${TI} id="cpd-cl-n" value=${d.name} placeholder=${c.name + ' (copy)'} onChange=${function (v) { set('name', v); }} /><//>
        <${Field} id="cpd-cl-s" label="Start (days from now, or move by)" hint="Empty starts it in three days."><${NumberInput} id="cpd-cl-s" value=${d.shift} onChange=${function (v) { set('shift', v == null ? '' : v); }} /><//>
        <${Field} id="cpd-cl-a" label="Audience"><${Select} id="cpd-cl-a" value=${d.seg} options=${[{ value: '', label: 'Same as the original' }].concat(w.segments.order.map(function (id) { return { value: id, label: w.segments.byId[id].name }; }))} onChange=${function (v) { set('seg', v); }} /><//>
        <${Field} id="cpd-cl-o" label="Offer"><${Select} id="cpd-cl-o" value=${d.offer} options=${[{ value: '', label: 'Same as the original' }].concat(offers.map(function (o) { return { value: o.id, label: o.name }; }))} onChange=${function (v) { set('offer', v); }} /><//>
        <${Field} id="cpd-cl-f" label="Replace this wording"><${TI} id="cpd-cl-f" value=${d.find} onChange=${function (v) { set('find', v); }} /><//>
        <${Field} id="cpd-cl-r" label="With"><${TI} id="cpd-cl-r" value=${d.rep} onChange=${function (v) { set('rep', v); }} /><//>
      </div>
      <${MC.ui.Details} id="cpd-cl-prev" summary="What the copy will be" open=${true}>${pl.ok ? h`<ul className="cpd-list" id="cpd-cl-sum">${pl.summary.map(function (t, i) { return h`<li key=${i}>${t}</li>`; })}</ul>` : h`<p className="cpd-note is-bad">${pl.error}</p>`}<//>
      <div className="cpd-actions"><${Btn} kind="secondary" id="cpd-cl-go" disabled=${!pl.ok} onClick=${go}>Clone as a draft<//>
        <${Btn} kind="secondary" size="sm" id="cpd-cl-save" onClick=${function () { var r = act('cdepth/saveTemplate', { name: c.name, campaignId: c.id }, 'Saved “' + c.name + '” as a template.'); setMsg(r.ok ? { tone: 'good', text: 'Saved as a template. Find it under Templates and rules.' } : { tone: 'crit', text: r.error }); }}>Save as a template<//></div>
      <${Msg} msg=${msg} />
    <//>`;
  }

  function Setup(p) {
    sub(function (w) { return w.cdepth; }); sub(function (w) { return w.experiments; }); sub(function (w) { return w.offers; });
    var c = p.campaign, w = world(), seed = MC.cdepth.seed(w);
    return h`<div className="cd" id="cpd-setup">
      <p className="cpd-lede" id="cpd-lede">Set up how ${c.name} goes out: when each channel sends, who is held back, the languages and the test.</p>
      <p className="cpd-note">${seed.length ? plural(seed.length, 'test address', 'test addresses') + ' receive a trial of every email before it goes out.' : 'No test addresses yet.'} <button type="button" className="cpd-link" onClick=${function () { try { MC.uiStore.setFocus('campaigns', { mode: 'rules', id: null }); } catch (e) { /* noop */ } }}>Edit them</button></p>
      <${MC.ui.Details} id="cpd-d-sending" summary="When each channel sends" open=${true}><${SendingPlan2} campaign=${c} /><//>
      <${MC.ui.Details} id="cpd-d-langs" summary="Languages"><${Languages} campaign=${c} key=${'l' + c.id} /><//>
      <${MC.ui.Details} id="cpd-d-test" summary="A/B/n and multivariate test"><${TestSetup} campaign=${c} key=${'t' + c.id} /><//>
      <${MC.ui.Details} id="cpd-d-hold" summary="Holdout"><${Holdout} campaign=${c} key=${'h' + c.id + (c.holdoutPct === undefined ? '' : c.holdoutPct)} /><//>
      <${MC.ui.Details} id="cpd-d-roi" summary="Return on spend"><${Return} campaign=${c} key=${'r' + c.id} /><//>
      <${MC.ui.Details} id="cpd-d-clone" summary="Clone with changes"><${Clone} campaign=${c} key=${'c' + c.id} /><//>
    </div>`;
  }
  function SendingPlan2(p) {
    var chs = Object.keys(MC.cdepth.schedule(world(), p.campaign.id));
    return h`<div id="cpd-sending"><p className="cpd-note">Each channel can have its own send time, hourly limit and batches. The send time is used by every send; the hourly limit and batches are kept with the campaign and the sample workspace does not apply them.</p>
      ${chs.length ? chs.map(function (ch) { return h`<${ChannelPlan} key=${p.campaign.id + ch} campaign=${p.campaign} channel=${ch} />`; }) : h`<p className="cpd-note">This campaign has no email, SMS or push channel, so there is no send time to set.</p>`}</div>`;
  }
  MC.views.CampaignSetup = Setup;

  /* ================================================================ bulk edit */
  function BulkEdit(p) {
    var ids = p.ids || [];
    sub(function (w) { return w.campaigns; });
    var st = R().useState({ shift: '', pct: '', total: '', tag: '' }), d = st[0], setD = st[1], ms = R().useState(null), msg = ms[0], setMsg = ms[1], NumberInput = ui('NumberInput'), TI = ui('TextInput');
    function set(k, v) { var x = Object.assign({}, d); x[k] = v; setD(x); setMsg(null); }
    if (!ids.length) return null;
    var edit = { shiftDays: d.shift === '' ? undefined : Math.round(+d.shift), budgetPct: d.pct === '' ? undefined : +d.pct, budgetTotal: d.total === '' ? undefined : +d.total, tag: d.tag.trim() || undefined };
    var any = edit.shiftDays || edit.budgetPct || edit.budgetTotal !== undefined || edit.tag, rows = any ? MC.cdepth.bulkPlan(world(), ids, edit) : [];
    function go() {
      var r = MC.store.dispatch({ type: 'cdepth/bulkEdit', payload: { ids: ids, edit: edit } });
      if (!r || !r.ok) { setMsg({ tone: 'crit', text: (r && r.error) || 'That did not work.' }); return; }
      var inf = r.info || {};
      toast(inf.text + (inf.skipped && inf.skipped.length ? ' (' + inf.skipped.length + ' skipped)' : '') + '.', 'good', [{ label: 'Undo', kind: 'dispatch', action: { type: 'cdepth/bulkUndo', payload: { batchId: inf.batchId } } }]);
      setMsg({ tone: 'good', text: inf.text + (inf.skipped && inf.skipped.length ? '. Skipped: ' + inf.skipped.map(function (s) { return s.name + ' (' + s.why + ')'; }).join('; ') : '') + '.' });
      setD({ shift: '', pct: '', total: '', tag: '' });
    }
    var bad = rows.filter(function (r) { return !r.ok; });
    return h`<div className="cpd-bulk" id="cpd-bulk" role="group" aria-label="Edit the selected campaigns">
      <p className="cpd-lede">Edit ${plural(ids.length, 'campaign')} together. Nothing changes until you apply, and one Undo puts them all back.</p>
      <div className="cpd-grid">
        <${Field} id="cpd-bk-shift" label="Move dates (days, − for earlier)" hint="Only campaigns that have not started."><${NumberInput} id="cpd-bk-shift" value=${d.shift} min=${-120} max=${120} onChange=${function (v) { set('shift', v == null ? '' : v); }} /><//>
        <${Field} id="cpd-bk-pct" label="Change budgets by (%)"><${NumberInput} id="cpd-bk-pct" value=${d.pct} min=${-90} max=${500} onChange=${function (v) { set('pct', v == null ? '' : v); }} /><//>
        <${Field} id="cpd-bk-total" label="Or set every budget to ($)"><${NumberInput} id="cpd-bk-total" value=${d.total} min=${0} onChange=${function (v) { set('total', v == null ? '' : v); }} /><//>
        <${Field} id="cpd-bk-tag" label="Add a tag"><${TI} id="cpd-bk-tag" value=${d.tag} maxLength=${24} onChange=${function (v) { set('tag', v); }} /><//>
      </div>
      ${any ? h`<${MC.ui.Details} id="cpd-bk-prev" summary=${'Preview: ' + (rows.length - bad.length) + ' will change' + (bad.length ? ', ' + bad.length + ' will be skipped' : '')} open=${true}>
        <table className="cpd-table" aria-label="Preview of the bulk edit"><thead><tr><th scope="col">Campaign</th><th scope="col">Starts</th><th scope="col" className="num">Budget</th><th scope="col">Result</th></tr></thead><tbody>${rows.map(function (r) {
          return h`<tr key=${r.id}><th scope="row">${r.name}</th><td>${r.start ? (r.start.from !== r.start.to ? dayShort(Math.floor(r.start.from / 24)) + ' → ' + dayShort(Math.floor(r.start.to / 24)) : dayShort(Math.floor(r.start.from / 24))) : '–'}</td>
            <td className="num">${r.budget ? (r.budget.from !== r.budget.to ? money(r.budget.from) + ' → ' + money(r.budget.to) : money(r.budget.from)) : '–'}</td><td>${r.ok ? (r.conflicts.length ? 'Changes; ' + r.conflicts[0] : 'Changes') : 'Skipped: ' + r.why}</td></tr>`; })}</tbody></table><//>` : null}
      <div className="cpd-actions"><${Btn} kind="secondary" id="cpd-bk-go" disabled=${!any} onClick=${go}>Apply to ${plural(ids.length, 'campaign')}<//><${Btn} kind="secondary" size="sm" onClick=${p.onDone}>Clear selection<//></div>
      <${Msg} msg=${msg} id="cpd-bk-msg" />
    </div>`;
  }
  MC.views.CampaignBulkEdit = BulkEdit;

  /* ================================================================ templates, naming and test addresses */
  function Rules() {
    sub(function (w) { return w.cdepth; }); sub(function (w) { return w.campaigns; });
    var w = world(), cd = MC.cdepth, conv = cd.convention(w), tpl = cd.templates(w), seed = cd.seed(w), off = cd.offConvention(w);
    var s1 = R().useState(conv || cd.DEFAULT_PATTERN), pat = s1[0], setPat = s1[1];
    var s2 = R().useState(seed.join('\n')), addr = s2[0], setAddr = s2[1];
    var s3 = R().useState({ cid: '', name: '' }), nt = s3[0], setNt = s3[1];
    var s4 = R().useState({}), tname = s4[0], setTname = s4[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1], TI = ui('TextInput'), Select = ui('Select');
    function savePat(v) { var r = act('cdepth/setConvention', { pattern: v }, v ? 'Naming pattern saved.' : 'Naming pattern turned off.'); setMsg(r.ok ? { tone: 'good', text: v ? 'Saved. Names that do not fit are suggested a change, never blocked.' : 'Turned off.' } : { tone: 'crit', text: r.error }); }
    function saveAddr() {
      var pr = cd.parseAddresses(addr);
      if (pr.bad.length) { setMsg({ tone: 'crit', text: pr.bad.slice(0, 3).join(', ') + ' ' + (pr.bad.length === 1 ? 'is' : 'are') + ' not email addresses.' }); return; }
      var r = act('cdepth/setSeed', { addresses: pr.good }, 'Saved ' + plural(pr.good.length, 'test address', 'test addresses') + '.'); setMsg(r.ok ? { tone: 'good', text: 'Saved ' + plural(pr.good.length, 'test address', 'test addresses') + '.' } : { tone: 'crit', text: r.error });
    }
    function rename(x) { var r = act('campaign/update', { id: x.id, patch: { name: x.suggestion } }, 'Renamed to “' + x.suggestion + '”.'); if (!r.ok) setMsg({ tone: 'crit', text: r.error }); }
    function useT(t) { var r = act('cdepth/fromTemplate', { id: t.id, over: { name: (tname[t.id] || '').trim() || undefined } }, null); if (!r.ok) { setMsg({ tone: 'crit', text: r.error }); return; } var nid = r.info && r.info.campaignId || r.created[0]; toast('Draft started from “' + t.name + '”.', 'good', [{ label: 'Undo', kind: 'dispatch', action: { type: 'campaign/remove', payload: { id: nid } } }]); openCampaign(nid); }
    var chk = cd.nameCheck(w, { name: 'Spring trail push', goalType: 'revenue', channels: ['email'], startTick: w.meta.tick });
    return h`<div className="cd" id="cpd-rules">
      <p className="cpd-lede">Keep campaigns consistent: a naming pattern, saved templates and the addresses every email is tried on.</p>
      <${Sec} id="cpd-naming" title="Naming pattern" lede="Names that don’t fit are given a suggestion. Nothing is ever blocked.">
        <div className="cpd-grid"><${Field} id="cpd-pat" label="Pattern" hint="Use {goal}, {name}, {month} and {channels}. {name} is required."><${TI} id="cpd-pat" value=${pat} onChange=${function (v) { setPat(v); setMsg(null); }} /><//>
          <div className="cpd-actions cpd-end"><${Btn} kind="secondary" size="sm" id="cpd-pat-save" onClick=${function () { savePat(pat.trim()); }}>Save pattern<//>${conv ? h`<${Btn} kind="secondary" size="sm" onClick=${function () { savePat(null); }}>Turn off<//>` : null}</div></div>
        ${conv ? h`<p className="cpd-note" id="cpd-pat-eg">For example: ${cd.suggestName(w, { name: 'Spring trail push', goalType: 'revenue', channels: ['email'], startTick: w.meta.tick })}</p>` : null}
        ${conv && off.length ? h`<ul className="cpd-list" id="cpd-off">${off.slice(0, 8).map(function (x) { return h`<li key=${x.id} className="cpd-row"><span>“${x.name}” could be “${x.suggestion}”</span><${Btn} kind="secondary" size="sm" onClick=${function () { rename(x); }}>Rename<//></li>`; })}</ul>`
          : (conv ? h`<p className="cpd-note" id="cpd-off-none">Every campaign name fits the pattern.</p>` : null)}
      <//>
      <${Sec} id="cpd-templates" title="Templates" lede="Save a campaign you like, then start new drafts from it.">
        ${tpl.length ? h`<ul className="cpd-list" id="cpd-tpl">${tpl.map(function (t) { return h`<li key=${t.id} className="cpd-row"><span><strong>${t.name}</strong> <span className="cpd-note">${t.channels.map(chLabel).join(', ')}, ${t.days} days, ${money(Object.keys(t.budget).reduce(function (a, k) { return a + t.budget[k]; }, 0))}</span></span>
          <span className="cpd-actions"><${TI} id=${'cpd-tpl-n-' + t.id} value=${tname[t.id] || ''} placeholder=${'Name of the new draft'} onChange=${function (v) { var n = Object.assign({}, tname); n[t.id] = v; setTname(n); }} />
          <${Btn} kind="secondary" size="sm" id=${'cpd-tpl-use-' + t.id} onClick=${function () { useT(t); }}>Start a draft<//>
          <${Btn} kind="secondary" size="sm" onClick=${function () { var r = act('cdepth/removeTemplate', { id: t.id }, 'Removed the template.'); if (!r.ok) setMsg({ tone: 'crit', text: r.error }); }}>Remove<//></span></li>`; })}</ul>` : h`<p className="cpd-note" id="cpd-tpl-none">No templates yet. Save one from a campaign’s Set-up tab, or pick a campaign here.</p>`}
        <div className="cpd-grid"><${Field} id="cpd-nt-c" label="Save a campaign as a template"><${Select} id="cpd-nt-c" value=${nt.cid} placeholder="Choose a campaign" allowEmpty=${true} options=${w.campaigns.order.filter(function (id) { return !w.campaigns.byId[id].program; }).map(function (id) { return { value: id, label: w.campaigns.byId[id].name }; })} onChange=${function (v) { setNt({ cid: v, name: nt.name || (w.campaigns.byId[v] && w.campaigns.byId[v].name) || '' }); }} /><//>
          <${Field} id="cpd-nt-n" label="Template name"><${TI} id="cpd-nt-n" value=${nt.name} onChange=${function (v) { setNt({ cid: nt.cid, name: v }); }} /><//></div>
        <div className="cpd-actions"><${Btn} kind="secondary" size="sm" id="cpd-nt-save" disabled=${!nt.cid || !nt.name.trim()} onClick=${function () { var r = act('cdepth/saveTemplate', { name: nt.name.trim(), campaignId: nt.cid }, 'Template saved.'); if (r.ok) setNt({ cid: '', name: '' }); else setMsg({ tone: 'crit', text: r.error }); }}>Save template<//></div>
      <//>
      <${Sec} id="cpd-seed" title="Test addresses" lede="Every email is tried on these before it goes out. Up to 25.">
        <label className="k-label" htmlFor="cpd-addr">One address a line</label>
        <textarea id="cpd-addr" className="cpd-area" rows="4" value=${addr} onChange=${function (e) { setAddr(e.target.value); setMsg(null); }}></textarea>
        <div className="cpd-actions"><${Btn} kind="secondary" size="sm" id="cpd-addr-save" onClick=${saveAddr}>Save addresses<//></div>
      <//>
      <${Msg} msg=${msg} id="cpd-rules-msg" />
    </div>`;
  }
  MC.views.CampaignRules = Rules;

  /* ================================================================ the deep calendar */
  /* P8-A: the layers of the one calendar (key dates, holds and blackouts, goal deadlines, peak events) and where you add a key date or hold.
     These were Plan's calendar; they are the same logged actions (plan/addHold, plan/removeHold). */
  var LAYERS = [['hold', 'Holds and blackouts'], ['key', 'Key dates'], ['goal', 'Goal deadlines'], ['event', 'Peak events']];
  function CalLayers(p) {
    var T = MC.time, P = MC.plan, w = world(), Sel = ui('Select'), TI = ui('TextInput'), Field = ui('Field');
    var fs = R().useState({ kind: 'blackout', label: '', from: T.ymd(p.today + 3), to: T.ymd(p.today + 3) }), form = fs[0], setForm = fs[1], es = R().useState(null), err = es[0], setErr = es[1];
    function add() {
      var a = T.dayOfYmd(form.from), b = T.dayOfYmd(form.to || form.from);
      if (a === null || b === null) { setErr('Pick the dates.'); return; }
      var r = MC.store.dispatch({ type: 'plan/addHold', payload: { kind: form.kind, label: form.label, fromDay: a, toDay: b } });
      if (!r || r.ok === false) { setErr((r && r.error) || 'That did not work.'); return; }
      setErr(null); setForm(Object.assign({}, form, { label: '' }));
    }
    var holds = P && P.state ? P.state(w).holds : [];
    return h`<div className="cpd-layers" id="cpd-layers">
      <div className="cpd-layers-row" role="group" aria-label="Calendar layers"><span className="cpd-note">Show</span>${LAYERS.map(function (l) {
        return h`<label key=${l[0]} className="cpd-layer"><input type="checkbox" checked=${!!p.layers[l[0]]} onChange=${function (e) { var o = Object.assign({}, p.layers); o[l[0]] = e.target.checked; p.onChange(o); }} /> <span>${l[1]}</span></label>`;
      })}</div>
      <${MC.ui.Details} id="cpd-holds" summary=${'Add a key date, hold or blackout' + (holds.length ? ' (' + holds.length + ')' : '')}>
        <div className="cpd-grid">
          <${Field} id="cpd-h-kind" label="Kind"><${Sel} id="cpd-h-kind" value=${form.kind} options=${[{ value: 'blackout', label: 'Blackout: nothing sends' }, { value: 'hold', label: 'Hold: agents ask first' }, { value: 'key', label: 'Key date: plan around it' }]} onChange=${function (v) { setForm(Object.assign({}, form, { kind: v })); }} /><//>
          <${Field} id="cpd-h-label" label="Name"><${TI} id="cpd-h-label" value=${form.label} maxLength=${60} onChange=${function (v) { setForm(Object.assign({}, form, { label: v })); setErr(null); }} /><//>
          <${Field} id="cpd-h-from" label="First day"><${TI} id="cpd-h-from" type="date" value=${form.from} onChange=${function (v) { setForm(Object.assign({}, form, { from: v, to: form.to < v ? v : form.to })); }} /><//>
          <${Field} id="cpd-h-to" label="Last day"><${TI} id="cpd-h-to" type="date" value=${form.to} onChange=${function (v) { setForm(Object.assign({}, form, { to: v })); }} /><//>
        </div>
        ${err ? h`<p className="cpd-msg is-crit" role="alert">${err}</p>` : null}
        <div className="cpd-actions"><${Btn} kind="secondary" size="sm" id="cpd-h-add" onClick=${add}>Add to the calendar<//></div>
        ${holds.length ? h`<ul className="cpd-list" id="cpd-holdlist">${holds.map(function (hd) { return h`<li key=${hd.id} className="cpd-row"><span><strong>${{ blackout: 'Blackout', hold: 'Hold', key: 'Key date' }[hd.kind]}</strong> ${hd.label}, ${dayShort(hd.fromDay)}${hd.toDay !== hd.fromDay ? ' to ' + dayShort(hd.toDay) : ''}</span>
          <${Btn} kind="secondary" size="sm" onClick=${function () { MC.store.dispatch({ type: 'plan/removeHold', payload: { id: hd.id } }); }}>Remove<//></li>`; })}</ul>` : null}
      <//>
    </div>`;
  }
  function Calendar() {
    sub(function (w) { return w.campaigns; }); sub(function (w) { return w.plan; }); sub(function (w) { return w.meta.tick; });
    var s1 = R().useState('month'), scale = s1[0], setScale = s1[1], s2 = R().useState('channel'), lane = s2[0], setLane = s2[1];
    var s3 = R().useState(null), anchor = s3[0], setAnchor = s3[1], s4 = R().useState(null), sel = s4[0], setSel = s4[1], s5 = R().useState(0), delta = s5[0], setDelta = s5[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1], Seg = ui('Segmented');
    var l0 = R().useState({ hold: true, key: true, goal: true, event: true }), layers = l0[0], setLayers = l0[1];   // P8-A: the layers shown above the lanes
    var w = world(), cd = MC.cdepth, cal = cd.calendar(w, { scale: scale, lane: lane, anchor: anchor === null ? undefined : anchor }), n = cal.days.length;
    var step = scale === 'week' ? 7 : (scale === 'month' ? 28 : 91);
    function col(d) { return Math.min(n, Math.max(0, d - cal.fromDay)) + 2; }
    var item = null; cal.lanes.forEach(function (l) { l.items.forEach(function (i) { if (i.id === sel) item = i; }); });
    var prev = item && delta ? cd.movePreview(w, item.id, delta) : null;
    function pickItem(i) { setSel(i.id); setDelta(0); setMsg(null); }
    function commit() {
      if (!prev || !prev.ok || prev.blocked) return;
      var r = act('campaign/setDates', { id: item.id, startTick: prev.newStart, endTick: prev.newEnd }, 'Moved “' + item.name + '” ' + (delta > 0 ? 'later' : 'earlier') + ' by ' + plural(Math.abs(delta), 'day') + '.');
      if (!r.ok) setMsg({ tone: 'crit', text: r.error }); else { setDelta(0); setMsg({ tone: 'good', text: 'Moved.' }); }
    }
    function onKey(e, i) {
      if (!i.movable) return;
      var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); if (sel !== i.id) { setSel(i.id); } setDelta((sel === i.id ? delta : 0) + d * (e.shiftKey ? 7 : 1)); }
      else if (e.key === 'Enter' && sel === i.id && delta) { e.preventDefault(); commit(); }
      else if (e.key === 'Escape' && delta) { setDelta(0); }
    }
    var style = { gridTemplateColumns: 'var(--cpd-label, 9rem) repeat(' + n + ', ' + (scale === 'quarter' ? 14 : (scale === 'week' ? 120 : 34)) + 'px)' };
    var moved = {}; if (item && prev && prev.ok) moved = { start: Math.floor(prev.newStart / 24), end: Math.floor((prev.newEnd - 1) / 24) };
    return h`<div className="cd cpd-cal" id="cpd-cal">
      <p className="cpd-lede">${dayShort(cal.fromDay)} to ${dayShort(cal.toDay)}. Select a bar to open or move it; with a bar focused, the arrow keys move it a day (Shift for a week) and Enter confirms after you see what it would collide with.</p>
      <div className="cpd-cal-bar-ctl">
        <${Seg} id="cpd-cal-scale" label="Calendar range" value=${scale} options=${[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'quarter', label: 'Quarter' }]} onChange=${function (v) { setScale(v); setAnchor(null); }} />
        <${Seg} id="cpd-cal-lane" label="Rows" value=${lane} options=${cd.LANES.map(function (l) { return { value: l[0], label: l[1] }; })} onChange=${setLane} />
        <span className="cpd-actions"><${Btn} kind="secondary" size="sm" id="cpd-cal-prev" onClick=${function () { setAnchor((anchor === null ? cal.today : anchor) - step); }}>Earlier<//><${Btn} kind="secondary" size="sm" id="cpd-cal-today" onClick=${function () { setAnchor(null); }}>Today<//><${Btn} kind="secondary" size="sm" id="cpd-cal-next" onClick=${function () { setAnchor((anchor === null ? cal.today : anchor) + step); }}>Later<//></span>
      </div>
      <${CalLayers} layers=${layers} onChange=${setLayers} today=${cal.today} />
      <div className="cpd-cal-scroll k-scroll-x"><div className="cpd-cal-grid" style=${style} role="group" aria-label="Campaign calendar">
        <div className="cpd-cal-corner" style=${{ gridRow: 1, gridColumn: 1 }}></div>
        ${cal.days.map(function (d, j) { var cc = MC.time.calendar(d); return h`<div key=${d} className=${cx('cpd-cal-day', 'num', d === cal.today && 'is-today', (cc.dow === 0 || cc.dow === 6) && 'is-wkend')} style=${{ gridColumn: j + 2, gridRow: 1 }} title=${MC.time.dayLabel(d)}>${scale === 'quarter' ? (cc.d === 1 ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][cc.m - 1] : '') : (scale === 'week' ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][cc.dow] + ' ' + cc.d : cc.d)}</div>`; })}
        <div className="cpd-cal-lab cpd-cal-marklab" style=${{ gridRow: 2, gridColumn: 1 }}>Dates and holds</div>
        <div className="cpd-cal-marks" style=${{ gridRow: 2, gridColumn: '2 / span ' + n }}>${cal.marks.filter(function (m) { return layers[m.layer]; }).length ? cal.marks.filter(function (m) { return layers[m.layer]; }).map(function (m, k) { return h`<span key=${k} className=${cx('cpd-cal-mark', 'is-' + m.kind)} style=${{ gridColumn: col(m.day) - 1 + ' / ' + (col(Math.min(m.toDay, cal.toDay)) ) }} title=${m.label + ': ' + dayShort(m.day) + (m.toDay !== m.day ? ' to ' + dayShort(m.toDay) : '')}><span className="cpd-cal-markt">${m.kind === 'blackout' ? 'Blackout: ' : (m.kind === 'hold' ? 'Hold: ' : (m.kind === 'key' ? 'Key date: ' : ''))}${m.label}</span></span>`; }) : h`<span className="cpd-note">Nothing on the layers you have switched on in this range.</span>`}</div>
        ${cal.lanes.map(function (l, li) {
          var base = 3 + li;
          return h`<${R().Fragment} key=${l.id}><div className="cpd-cal-lab" style=${{ gridRow: base, gridColumn: 1 }}>${l.label}<span className="cpd-note"> ${l.items.length}</span></div>
            <div className="cpd-cal-lane" style=${{ gridRow: base, gridColumn: '2 / span ' + n }}>${l.items.map(function (i, k) {
              var s = (sel === i.id && prev && prev.ok) ? moved.start : i.startDay, e = (sel === i.id && prev && prev.ok) ? moved.end : i.endDay;
              var span = Math.max(1, Math.min(e, cal.toDay) - Math.max(s, cal.fromDay) + 1), c1 = Math.max(s, cal.fromDay) - cal.fromDay + 1;
              var lab = i.name + ', ' + i.status + ', ' + dayShort(i.startDay) + (i.program ? ', always on' : ' to ' + dayShort(i.endDay));
              return h`<button key=${i.id + ':' + k} type="button" id=${'cpd-bar-' + i.id + '-' + l.id} className=${cx('cpd-cal-item', 'is-' + i.status, i.program && 'is-open', sel === i.id && 'is-sel', sel === i.id && prev && prev.blocked && 'is-blocked', i.movable && 'is-movable')} style=${{ gridColumn: c1 + ' / span ' + span, gridRow: (k % 3) + 1 }}
                aria-label=${lab + (i.movable ? '. Arrow keys move it.' : '')} aria-pressed=${sel === i.id} title=${lab} onClick=${function () { pickItem(i); }} onKeyDown=${function (e2) { onKey(e2, i); }}><span className="cpd-cal-itext">${span >= 4 ? i.name : ''}</span></button>`;
            })}</div></${R().Fragment}>`;
        })}
        ${!cal.lanes.length ? h`<p className="cpd-note cpd-cal-empty" style=${{ gridRow: 3, gridColumn: '1 / span ' + (n + 1) }}>No campaigns in this range. Plan one, or move the range.</p>` : null}
      </div></div>
      ${item ? h`<div className="cpd-cal-panel" id="cpd-cal-panel" role="region" aria-label=${'Selected: ' + item.name} aria-live="polite">
        <h3 className="cpd-h3">${item.name}</h3>
        <p className="cpd-note">${item.status}, ${dayShort(item.startDay)}${item.program ? ', always on' : ' to ' + dayShort(item.endDay)}${item.goal ? '. Part of the goal “' + item.goal + '”.' : '.'}</p>
        ${item.movable ? h`<div className="cpd-actions"><${Btn} kind="secondary" size="sm" id="cpd-mv-m7" onClick=${function () { setDelta(delta - 7); }}>A week earlier<//><${Btn} kind="secondary" size="sm" id="cpd-mv-m1" onClick=${function () { setDelta(delta - 1); }}>A day earlier<//><${Btn} kind="secondary" size="sm" id="cpd-mv-p1" onClick=${function () { setDelta(delta + 1); }}>A day later<//><${Btn} kind="secondary" size="sm" id="cpd-mv-p7" onClick=${function () { setDelta(delta + 7); }}>A week later<//></div>` : h`<p className="cpd-note">${item.program ? 'Always-on programs have no dates to move.' : 'It has started, so its dates are fixed. Change the end date from the campaign.'}</p>`}
        ${prev ? h`<div className=${cx('cpd-prev', prev.blocked && 'is-blocked')} id="cpd-mv-prev"><strong>${delta > 0 ? '+' : ''}${delta} days: ${prev.ok ? dayShort(Math.floor(prev.newStart / 24)) + ' to ' + dayShort(Math.floor((prev.newEnd - 1) / 24)) : ''}</strong>
          ${prev.conflicts.length ? h`<ul className="cpd-list">${prev.conflicts.map(function (x, i) { return h`<li key=${i} className=${'is-' + x.severity}>${x.severity === 'block' ? 'Blocked: ' : ''}${x.text}</li>`; })}</ul>` : h`<p className="cpd-note">Nothing in the way.</p>`}
          <div className="cpd-actions"><${Btn} kind="secondary" size="sm" id="cpd-mv-go" disabled=${!prev.ok || prev.blocked} onClick=${commit}>Move it<//><${Btn} kind="secondary" size="sm" onClick=${function () { setDelta(0); }}>Cancel<//></div></div>` : null}
        <div className="cpd-actions"><${Btn} kind="secondary" size="sm" onClick=${function () { openCampaign(item.id); }}>Open the campaign<//></div>
        <${Msg} msg=${msg} id="cpd-cal-msg" />
      </div>` : null}
      ${cal.planned.length ? h`<div className="cpd-planned" id="cpd-planned"><h3 className="cpd-h3">Planned, no campaign yet</h3><ul className="cpd-list">${cal.planned.map(function (x) { return h`<li key=${x.id}>${x.label}: due ${dayShort(x.by)}</li>`; })}</ul></div>` : null}
      <${MC.ui.Details} id="cpd-cal-table" summary="The same campaigns as a table"><table className="cpd-table" aria-label="Campaigns in this range"><thead><tr><th scope="col">Campaign</th><th scope="col">Status</th><th scope="col">Dates</th><th scope="col">Channels</th></tr></thead><tbody>
        ${(function () { var seen = {}, rows = []; cal.lanes.forEach(function (l) { l.items.forEach(function (i) { if (!seen[i.id]) { seen[i.id] = 1; rows.push(i); } }); }); return rows.map(function (i) { return h`<tr key=${i.id}><th scope="row">${i.name}</th><td>${i.status}</td><td>${dayShort(i.startDay)}${i.program ? ', always on' : ' to ' + dayShort(i.endDay)}</td><td>${i.channels.map(chLabel).join(', ')}</td></tr>`; }); })()}</tbody></table><//>
    </div>`;
  }
  MC.views.CampaignCalendar = Calendar;
})();
