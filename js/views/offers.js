/* Marketing Cloud - Offers: MC.views.offers, mounted as the "Offers" tab of Campaigns (js/views/campaigns.js).
   One plain sentence and one action. The Planner's suggestion (one decision card with numbers and ranges) leads; below it each offer
   with what it gives, who it is for, its codes and what it did (redemptions, margin given away, how much the holdout says it added).
   Reads MC.offers (js/core/offers.js); every change is a logged catalog action (offer/*, campaign/setOffer), so it can be undone. */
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
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : b); }
  function world() { return MC.store.getState(); }
  function isReal() { return !!(MC.api && MC.api.isReal && MC.api.isReal()); }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }
  function Field(p) { var F = ui('Field'); return h`<${F} id=${p.id} label=${p.label} hint=${p.hint} error=${p.error}>${p.children}<//>`; }
  function rangeText(r, f) { return r ? (f || num)(r.lo) + ' to ' + (f || num)(r.hi) : '–'; }
  function moneyK(x) { return money(x, { compact: true }); }
  function signed(x) { return (x < 0 ? '−' : '+') + moneyK(Math.abs(x)); }

  /* Dispatch one or more actions as one step; remember the inverses so one Undo button puts it all back. */
  function run(actions) {
    var C = MC.catalog, inv = [], created = [], res = { ok: true };
    for (var i = 0; i < actions.length; i++) {
      var a = actions[i];
      var p = JSON.parse(JSON.stringify(a.payload));
      if (typeof p.offerId === 'string' && /^\$created:/.test(p.offerId)) p.offerId = created[+p.offerId.slice(9)];
      var before = C.inverse(world(), { type: a.type, payload: p });
      var r = MC.store.dispatch({ type: a.type, payload: p });
      if (!r || !r.ok) { res = { ok: false, error: (r && r.error) || 'That did not work.' }; break; }
      (r.created || []).forEach(function (c) { created.push(c); });
      inv.unshift(C.substituteCreated(before, r.created || []));
    }
    res.undo = inv.reduce(function (a, b) { return a.concat(b); }, []);
    res.created = created;
    return res;
  }
  function undoAll(list) { var ok = true; list.forEach(function (a) { var r = MC.store.dispatch({ type: a.type, payload: a.payload }); if (!r || !r.ok) ok = false; }); return ok; }

  /* ---------------- the decision card ---------------- */
  function Decision(p) {
    var s = p.s, f = s.forecast, c = world().campaigns.byId[s.campaignId], best = s.best, cur = f.curRow;
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var N = f.noun;
    function use() {
      var plan = MC.offers.applyActions(world(), s.campaignId, best.key), acts = [];
      if (plan.create) acts.push(plan.create);
      acts.push({ type: 'campaign/setOffer', payload: { id: s.campaignId, offerId: plan.offerId || '$created:0' } });
      var r = run(acts);
      if (!r.ok) { setMsg({ tone: 'crit', text: r.error }); return; }
      p.onDone({ text: best.label + ' is now on ' + c.name + '. Messages written for the old offer still mention it; the copy check in the campaign offers the fix.', undo: r.undo });
    }
    function keep() { var r = run([{ type: 'offer/decline', payload: { campaignId: s.campaignId } }]); if (r.ok) p.onDone({ text: 'Kept ' + (cur ? cur.label.toLowerCase() : 'the offer') + ' on ' + c.name + '.', undo: r.undo }); else setMsg({ tone: 'crit', text: r.error }); }
    var rows = f.options.filter(function (o) { return o.extra; });
    return h`<section className="of-card" id="of-decision" aria-labelledby="of-decision-title">
      <p className="of-eyebrow">The Planner suggests</p>
      <h2 className="of-card-title" id="of-decision-title">${best.label} for ${c.name}</h2>
      <p className="of-card-text">${c.name} has ${cur && cur.key !== 'none' ? (cur.key === 'gift' ? 'a free gift' : cur.label.toLowerCase()) : 'no offer'} and goes to ${plural(f.audience, 'person', 'people')}. ${best.label} is expected to add <strong className="num">${rangeText(best.extra)}</strong> ${N} and give away about <strong className="num">${moneyK(best.given.mid)}</strong> of margin${cur && cur.net ? ', which comes out ' + signed(best.net.mid - cur.net.mid) + ' ahead of what it has now' : ''}.</p>
      <div className="of-card-act">
        <${Btn} kind="primary" id="of-use" onClick=${use}>Use ${best.label.toLowerCase()}<//>
        <${Btn} kind="secondary" id="of-keep" onClick=${keep}>Keep ${cur && cur.key !== 'none' ? cur.label.toLowerCase() : 'no offer'}<//>
      </div>
      ${msg ? h`<p className="of-msg is-crit" role="alert">${msg.text}</p>` : null}
      <${MC.ui.Details} id="of-compare" summary="All the options with ranges">
        <div className="of-table-wrap"><table className="of-table" aria-label="Offer options for this campaign">
          <thead><tr><th scope="col">Option</th><th scope="col" className="num">${N}</th><th scope="col" className="num">Margin given away</th><th scope="col" className="num">Net of margin</th><th scope="col" className="num">Margin after</th></tr></thead>
          <tbody>${rows.map(function (o) {
            return h`<tr key=${o.key} className=${cx(o.key === best.key && 'is-best', o.key === f.current && 'is-now')}>
              <th scope="row">${o.label}${o.key === f.current ? ' (now)' : ''}</th>
              <td className="num">${o.key === 'none' ? 'baseline' : '+' + rangeText(o.extra)}</td>
              <td className="num">${o.key === 'none' ? '–' : moneyK(o.given.mid)}</td>
              <td className="num">${o.key === 'none' ? '–' : h`${signed(o.net.mid)} <span className="of-dim">(${signed(o.net.lo)} to ${signed(o.net.hi)})</span>`}</td>
              <td className="num">${o.margin == null ? '–' : o.margin + '%'}${o.floorOk ? '' : ' (under floor)'}</td></tr>`;
          })}</tbody></table></div>
        <p className="of-note">${f.basis === 'model' ? 'Based on how this store responds to offers and on what past campaigns converted.' : 'Based only on your own past campaigns with and without an offer.'} Ranges cover most outcomes (80%). ${f.noun === 'win-backs' ? 'Win-backs are lapsed customers who order again.' : ''}</p>
      <//>
    </section>`;
  }

  /* ---------------- create / edit ---------------- */
  function dateStr(tick) { return typeof tick === 'number' && MC.time.ymd ? MC.time.ymd(Math.floor(tick / 24)) : ''; }
  function tickOfDate(s, end) { var d = s ? MC.time.dayOfYmd(s) : null; return d === null || d === undefined ? null : d * 24 + (end ? 23 : 0); }
  function draftOf(o) {
    var n = o ? MC.offers.norm(o) : MC.offers.norm({ type: 'percent', value: 15, status: 'active' });
    return { name: n.name, type: n.type, value: n.value, minSpend: n.minSpend, segmentId: n.segmentId || '', start: dateStr(n.startTick), end: n.endTick === null ? '' : dateStr(n.endTick - 1), perPerson: n.caps.perPerson, total: n.caps.total === null ? '' : n.caps.total, stock: n.stock, status: n.status,
      channels: n.channels || [], budgetCap: n.budgetCap === null ? '' : n.budgetCap, priority: n.priority, stackable: n.stackable, exclusive: n.exclusive /* P7B-W2 */,
      buy: n.buy, get: n.get, getPct: n.getPct, thresholdKind: n.thresholdKind, tierKind: n.tierKind, tiers: n.tiers.length ? n.tiers : [{ spend: 75, off: 10 }, { spend: 150, off: 15 }, { spend: 250, off: 20 }], firstOrder: n.firstOrder, product: n.product /* P8-F */ };
  }
  function specOf(d) {
    return { name: d.name, type: d.type, value: d.type === 'freeship' || d.type === 'gift' || d.type === 'bogo' || d.type === 'tiered' ? 0 : +d.value, minSpend: +d.minSpend || 0, segmentId: d.segmentId || null,
      startTick: tickOfDate(d.start, false), endTick: tickOfDate(d.end, true) === null ? null : tickOfDate(d.end, true) + 1, caps: { perPerson: +d.perPerson || 1, total: d.total === '' || d.total == null ? null : +d.total }, stock: d.stock, status: d.status,
      channels: d.channels && d.channels.length ? d.channels.slice().sort() : null, budgetCap: d.budgetCap === '' || d.budgetCap == null ? null : +d.budgetCap, priority: +d.priority || 5, stackable: !!d.stackable, exclusive: !!d.exclusive /* P7B-W2 */,
      buy: +d.buy || 2, get: +d.get || 1, getPct: +d.getPct || 100, thresholdKind: d.thresholdKind, tierKind: d.tierKind, tiers: d.type === 'tiered' ? (d.tiers || []).map(function (t) { return { spend: +t.spend, off: +t.off }; }) : [], firstOrder: !!d.firstOrder, product: d.product || '' /* P8-F */ };
  }
  /* ---------------- P7B-W2: channel rules, stacking, discount budget, code lists, misuse signals, the offer calendar ---------------- */
  var CHS = function () { return MC.CH.ALL.map(function (c) { return { value: c, label: MC.CH.LABEL[c] || c }; }); };
  function RulesFields(p) {
    var d = p.d, set = p.set, o = p.offer, w = world(), id = o ? o.id : 'new', NumberInput = ui('NumberInput');
    var spec = specOf(d), draft = Object.assign({ id: id }, MC.offers.norm(spec)), rep = MC.offers.stackReport(w, draft);
    function toggle(ch) { var cur = (d.channels || []).slice(), i = cur.indexOf(ch); if (i >= 0) cur.splice(i, 1); else cur.push(ch); set('channels', cur); }
    var cap = o ? MC.offers.capState(w, o.id) : null;
    return h`<div className="of-rules" id=${'of-rules-' + id}>
      <fieldset className="of-fieldset"><legend className="of-legend">Where it can be used</legend>
        <div className="of-checks">${CHS().map(function (c) { return h`<label key=${c.value} className="of-check"><input type="checkbox" id=${'of-ch-' + id + '-' + c.value} checked=${(d.channels || []).indexOf(c.value) >= 0} onChange=${function () { toggle(c.value); }} /> ${c.label}</label>`; })}</div>
        <p className="of-note">${(d.channels || []).length ? 'Only on ' + MC.offers.channelsText(draft) + '. A campaign that sends on other channels is flagged before it can use this offer.' : 'Every channel. Tick some to limit it.'}</p>
      </fieldset>
      <div className="of-grid">
        <${Field} id=${'of-bc-' + id} label="Discount budget ($)" hint=${cap && cap.cap ? 'About ' + moneyK(cap.spent) + ' given away so far (' + Math.round(cap.pct * 100) + '%). The Budget Pacer watches it.' : 'The most this offer may give away. Empty for no limit.'}>
          <${NumberInput} id=${'of-bc-' + id} value=${d.budgetCap} min=${1} onChange=${function (v) { set('budgetCap', v == null ? '' : v); }} /><//>
        <${Field} id=${'of-pr-' + id} label="Priority (1 is first)" hint="Decides which offer applies when two clash and give the same."><${NumberInput} id=${'of-pr-' + id} value=${d.priority} min=${1} max=${9} onChange=${function (v) { set('priority', v == null ? 5 : v); }} /><//>
      </div>
      <label className="of-check"><input type="checkbox" id=${'of-sk-' + id} checked=${!!d.stackable} onChange=${function (e) { set('stackable', e.target.checked); }} /> Can combine with another offer (when the stacking rule allows it)</label>
      <label className="of-check"><input type="checkbox" id=${'of-ex-' + id} checked=${!!d.exclusive} onChange=${function (e) { set('exclusive', e.target.checked); }} /> Exclusive: no other offer runs on its channels at the same time</label>
      <div className="of-stack" id=${'of-stack-' + id} aria-live="polite"><h4 className="of-h4">If it clashes with another offer</h4>
        ${rep.length ? h`<ul className="of-problems">${rep.map(function (x) { return h`<li key=${x.other.id}><strong>${x.other.name}:</strong> ${x.result.why}</li>`; })}</ul>` : h`<p className="of-note">No other active offer reaches the same people on the same channel at the same time.</p>`}</div>
    </div>`;
  }
  function Pool(p) {
    var o = p.offer, w = world(), pl = MC.offers.pool(w, o.id), st = R().useState(''), text = st[0], setText = st[1], ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var left = MC.offers.poolLeft(w, o.id), list = MC.offers.codeList(w, o.id), parsed = text.trim() ? MC.offers.parseCodes(w, o.id, text) : null;
    function save() {
      if (!parsed || !parsed.good.length) { setMsg({ tone: 'crit', text: 'Paste some codes first.' }); return; }
      if (parsed.bad.length) { setMsg({ tone: 'crit', text: parsed.bad.length + ' lines can’t be used (the first is ' + parsed.bad[0].code + ': ' + parsed.bad[0].why + '). Fix or remove them, then import.' }); return; }
      var r = run([{ type: 'offer/setPool', payload: { id: o.id, codes: parsed.good } }]);
      if (!r.ok) setMsg({ tone: 'crit', text: r.error }); else { setText(''); p.onSaved(r, 'Imported ' + num(parsed.good.length) + ' codes.'); }
    }
    function drop() { var r = run([{ type: 'offer/setPool', payload: { id: o.id, codes: null } }]); if (r.ok) p.onSaved(r, 'Removed the imported list.'); else setMsg({ tone: 'crit', text: r.error }); }
    function exportCsv() {
      var blob = new Blob([MC.offers.codesCsv(w, o.id)], { type: 'text/csv' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = String(o.name).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-codes.csv'; document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }
    return h`<div className="of-pool" id=${'of-pool-' + o.id}>
      <h4 className="of-h4">Code list</h4>
      <p className="of-note" id=${'of-pool-sum-' + o.id}>${list.source === 'none' ? 'This offer has no codes yet.' : list.rows.length ? num(list.rows.length) + ' codes. ' + list.note + (left.left !== null ? ' About ' + num(left.left) + ' unused (' + num(left.used) + ' orders so far).' : '') : list.note}</p>
      <div className="of-actions"><${Btn} kind="secondary" size="sm" id=${'of-export-' + o.id} disabled=${!list.rows.length} onClick=${exportCsv}>Export as CSV<//>
        ${pl ? h`<${Btn} kind="secondary" size="sm" onClick=${drop}>Remove imported list<//>` : null}</div>
      ${pl ? null : h`<label className="k-label" htmlFor=${'of-paste-' + o.id}>Import codes (one a line, or a CSV with a “code” column)</label>
        <textarea id=${'of-paste-' + o.id} className="of-paste" rows="4" value=${text} onChange=${function (e) { setText(e.target.value); setMsg(null); }}></textarea>
        ${parsed ? h`<p className=${cx('of-note', parsed.bad.length && 'is-bad')} id=${'of-paste-sum-' + o.id}>${num(parsed.good.length)} usable${parsed.bad.length ? ', ' + num(parsed.bad.length) + ' not usable: ' + parsed.bad.slice(0, 3).map(function (b) { return b.code + ' (' + b.why + ')'; }).join('; ') + (parsed.bad.length > 3 ? '…' : '') : ''}.</p>` : null}
        <div className="of-actions"><${Btn} kind="secondary" size="sm" id=${'of-import-' + o.id} disabled=${!parsed || !parsed.good.length} onClick=${save}>Import ${parsed ? num(parsed.good.length) + ' ' : ''}codes<//></div>`}
      ${msg ? h`<p className=${cx('of-msg', 'is-' + msg.tone)} role="alert">${msg.text}</p>` : null}
    </div>`;
  }
  function Signals(p) {
    var o = p.offer, w = world(), f = MC.offers.fraud(w, o.id), cap = MC.offers.capState(w, o.id);
    return h`<div className="of-signals" id=${'of-signals-' + o.id}>
      <h4 className="of-h4">Misuse and limits</h4>
      <p className=${cx('of-note', f.level === 'high' && 'is-bad')} id=${'of-fraud-' + o.id}>${f.level === 'none' ? f.text : f.signals.map(function (s) { return s.text; }).join(' ')}</p>
      ${cap.cap ? h`<p className=${cx('of-note', cap.level === 'over' && 'is-bad')} id=${'of-cap-' + o.id}>Discount budget: about ${moneyK(cap.spent)} of ${moneyK(cap.cap)} (${Math.round(cap.pct * 100)}%).${cap.level === 'over' ? ' Used up: the Budget Pacer asks you to archive it.' : (cap.level === 'near' ? ' Nearly used.' : '')}</p>` : null}
    </div>`;
  }
  function StackRule() {
    var w = world(), mode = MC.offers.stacking(w), ms = R().useState(null), msg = ms[0], setMsg = ms[1], Seg = ui('Segmented');
    function set(v) { var r = run([{ type: 'offer/setStacking', payload: { mode: v } }]); setMsg(r.ok ? { tone: 'good', text: 'Saved.' } : { tone: 'crit', text: r.error }); }
    return h`<div className="of-editor"><p className="of-note">When two offers reach the same people on the same channel at the same time, either the larger discount wins, or offers you marked “can combine” apply together (the margin floor still applies to the total).</p>
      <${Seg} id="of-stack-mode" label="Stacking rule" value=${mode} options=${[{ value: 'best', label: 'The larger wins' }, { value: 'allow', label: 'Can combine' }]} onChange=${set} />
      ${msg ? h`<p className=${cx('of-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}</div>`;
  }
  function OfferCalendar() {
    var w = world(), cal = MC.offers.calendar(w), T = MC.time, span = cal.toDay - cal.fromDay + 1;
    if (!cal.rows.length) return h`<p className="of-note" id="of-cal-empty">No offer has dates yet. Give an offer a start and end, or put it on a campaign, and it appears here.</p>`;
    function pctOf(day) { return Math.max(0, Math.min(100, (day - cal.fromDay) / span * 100)); }
    return h`<div className="of-cal" id="of-cal"><p className="of-note">${T.dayLabel(cal.fromDay, { style: 'short' })} to ${T.dayLabel(cal.toDay, { style: 'short' })}. A marker shows offers that clash.</p>
      <ul className="of-cal-rows">${cal.rows.map(function (r) {
        var e = r.endDay === null ? cal.toDay : r.endDay, left = pctOf(r.startDay), width = Math.max(1.5, pctOf(e + 1) - left), clash = r.clashes.length;
        return h`<li key=${r.offer.id} className="of-cal-row" id=${'of-cal-' + r.offer.id}>
          <span className="of-cal-name">${r.offer.name}</span>
          <span className="of-cal-track" role="img" aria-label=${r.offer.name + ', ' + T.dayLabel(r.startDay, { style: 'short' }) + (r.openEnded ? ', no end date' : ' to ' + T.dayLabel(r.endDay, { style: 'short' })) + (clash ? ', clashes with ' + r.clashes[0].other.name : '')}>
            <span className=${cx('of-cal-bar', 'is-' + r.offer.status, clash && 'is-clash')} style=${{ left: left + '%', width: width + '%' }}></span>
            <span className="of-cal-today" style=${{ left: pctOf(cal.today) + '%' }} aria-hidden="true"></span></span>
          <span className="of-cal-note">${MC.offers.describe(r.offer)}${clash ? ' · clashes with ' + r.clashes[0].other.name : ''}${r.cap.cap ? ' · ' + Math.round(r.cap.pct * 100) + '% of discount budget' : ''}</span></li>`;
      })}</ul>
      <${MC.ui.Details} id="of-cal-table" summary="The same offers as a table"><table className="of-table" aria-label="Offer calendar as a table"><thead><tr><th scope="col">Offer</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Clashes</th></tr></thead>
        <tbody>${cal.rows.map(function (r) { return h`<tr key=${r.offer.id}><th scope="row">${r.offer.name}</th><td>${T.dayLabel(r.startDay, { style: 'short' })}</td><td>${r.endDay === null ? 'No end date' : T.dayLabel(r.endDay, { style: 'short' })}</td><td>${r.clashes.length ? r.clashes.map(function (x) { return x.other.name + ': ' + x.result.why; }).join(' ') : 'None'}</td></tr>`; })}</tbody></table><//>
    </div>`;
  }

  function Editor(p) {
    var o = p.offer, st = R().useState(function () { return draftOf(o); }), d = st[0], setD = st[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var Select = ui('Select'), NumberInput = ui('NumberInput'), TI = ui('TextInput');
    var w = world(), segs = (w.segments.order || []).map(function (id) { return w.segments.byId[id]; }).filter(Boolean);
    var spec = specOf(d), guard = MC.offers.guardrail(w, spec), used = o ? MC.offers.campaignsOf(w, o.id).length : 0;
    function set(k, v) { var x = Object.assign({}, d); x[k] = v; setD(x); setMsg(null); }
    function save() {
      var r;
      if (o) {
        var patch = {}, was = specOf(draftOf(o));
        Object.keys(spec).forEach(function (k) { if (JSON.stringify(spec[k]) !== JSON.stringify(was[k])) patch[k] = spec[k]; });
        if (!Object.keys(patch).length) { setMsg({ tone: 'good', text: 'Nothing changed.' }); return; }
        r = run([{ type: 'offer/update', payload: { id: o.id, patch: patch } }]);
      } else r = run([{ type: 'offer/create', payload: { offer: spec } }]);
      if (!r.ok) { setMsg({ tone: 'crit', text: r.error }); return; }
      p.onSaved(r, o ? 'Saved.' : 'Offer made. Next, make its codes or put it on a campaign.');
    }
    var lockWhat = used > 0;
    return h`<div className="of-editor">
      <div className="of-grid">
        <${Field} id=${'of-n-' + (o ? o.id : 'new')} label="Name"><${TI} id=${'of-n-' + (o ? o.id : 'new')} value=${d.name} placeholder="Win-back, 15% off" onChange=${function (v) { set('name', v); }} /><//>
        <${Field} id=${'of-t-' + (o ? o.id : 'new')} label="What it gives">
          <${Select} id=${'of-t-' + (o ? o.id : 'new')} value=${d.type} disabled=${lockWhat} options=${MC.offers.TYPES.map(function (t) { return { value: t, label: MC.offers.TYPE_LABEL[t] }; })} onChange=${function (v) { set('type', v); }} /><//>
        ${d.type === 'percent' || d.type === 'amount' ? h`<${Field} id=${'of-v-' + (o ? o.id : 'new')} label=${d.type === 'percent' ? 'Percent off' : 'Dollars off'} hint=${d.type === 'percent' && d.value !== 15 && d.value !== 25 ? 'Modelled as the nearest tested depth; the forecast range is wider.' : null}>
          <${NumberInput} id=${'of-v-' + (o ? o.id : 'new')} value=${d.value} min=${1} max=${d.type === 'percent' ? 70 : 1000} disabled=${lockWhat} onChange=${function (v) { set('value', v); }} /><//>` : null}
        ${/* P8-F: the other offer types */ ''}
        ${d.type === 'bogo' ? h`<${Field} id=${'of-by-' + (o ? o.id : 'new')} label="Buy"><${NumberInput} id=${'of-by-' + (o ? o.id : 'new')} value=${d.buy} min=${1} max=${5} disabled=${lockWhat} onChange=${function (v) { set('buy', v == null ? 1 : v); }} /><//>
          <${Field} id=${'of-gt-' + (o ? o.id : 'new')} label="Get"><${NumberInput} id=${'of-gt-' + (o ? o.id : 'new')} value=${d.get} min=${1} max=${5} disabled=${lockWhat} onChange=${function (v) { set('get', v == null ? 1 : v); }} /><//>
          <${Field} id=${'of-gp-' + (o ? o.id : 'new')} label="Free items are (% off)" hint="100 means free."><${NumberInput} id=${'of-gp-' + (o ? o.id : 'new')} value=${d.getPct} min=${10} max=${100} disabled=${lockWhat} onChange=${function (v) { set('getPct', v == null ? 100 : v); }} /><//>
          <${Field} id=${'of-pd-' + (o ? o.id : 'new')} label="On which product" hint="For the preview sentence, for example trail socks."><${TI} id=${'of-pd-' + (o ? o.id : 'new')} value=${d.product} onChange=${function (v) { set('product', v); }} /><//>` : null}
        ${d.type === 'threshold' ? h`<${Field} id=${'of-tk-' + (o ? o.id : 'new')} label="The reward is"><${Select} id=${'of-tk-' + (o ? o.id : 'new')} value=${d.thresholdKind} disabled=${lockWhat} options=${[{ value: 'amount', label: 'Dollars off' }, { value: 'percent', label: 'Percent off' }]} onChange=${function (v) { set('thresholdKind', v); }} /><//>
          <${Field} id=${'of-v-' + (o ? o.id : 'new')} label=${d.thresholdKind === 'percent' ? 'Percent off' : 'Dollars off'} hint="Set the spend it needs under Minimum spend."><${NumberInput} id=${'of-v-' + (o ? o.id : 'new')} value=${d.value} min=${1} max=${d.thresholdKind === 'percent' ? 70 : 1000} disabled=${lockWhat} onChange=${function (v) { set('value', v); }} /><//>` : null}
        ${d.type === 'tiered' ? h`<${Field} id=${'of-tt-' + (o ? o.id : 'new')} label="Each tier gives"><${Select} id=${'of-tt-' + (o ? o.id : 'new')} value=${d.tierKind} disabled=${lockWhat} options=${[{ value: 'percent', label: 'Percent off' }, { value: 'amount', label: 'Dollars off' }]} onChange=${function (v) { set('tierKind', v); }} /><//>
          ${d.tiers.map(function (t, i) { return h`<fieldset key=${i} className="of-fieldset"><legend className="of-legend">Tier ${i + 1}</legend>
            <${Field} id=${'of-ts-' + i} label="Spend over ($)"><${NumberInput} id=${'of-ts-' + i} value=${t.spend} min=${1} disabled=${lockWhat} onChange=${function (v) { set('tiers', d.tiers.map(function (x, j) { return j === i ? { spend: v == null ? 1 : v, off: x.off } : x; })); }} /><//>
            <${Field} id=${'of-to-' + i} label=${d.tierKind === 'percent' ? 'Percent off' : 'Dollars off'}><${NumberInput} id=${'of-to-' + i} value=${t.off} min=${1} disabled=${lockWhat} onChange=${function (v) { set('tiers', d.tiers.map(function (x, j) { return j === i ? { spend: x.spend, off: v == null ? 1 : v } : x; })); }} /><//></fieldset>`; })}` : null}
        <${Field} id=${'of-m-' + (o ? o.id : 'new')} label="Minimum spend ($)" hint="0 means any order.">
          <${NumberInput} id=${'of-m-' + (o ? o.id : 'new')} value=${d.minSpend} min=${0} max=${10000} onChange=${function (v) { set('minSpend', v == null ? 0 : v); }} /><//>
        <${Field} id=${'of-s-' + (o ? o.id : 'new')} label="Who can use it">
          <${Select} id=${'of-s-' + (o ? o.id : 'new')} value=${d.segmentId} options=${[{ value: '', label: 'Everyone' }].concat(segs.map(function (s) { return { value: s.id, label: s.name }; }))} onChange=${function (v) { set('segmentId', v); }} /><//>
      </div>
      <label className="of-check"><input type="checkbox" id=${'of-fo-' + (o ? o.id : 'new')} checked=${!!d.firstOrder} onChange=${function (e) { set('firstOrder', e.target.checked); }} /> First order only</label>
      ${MC.views.OfferPreview ? h`<${MC.views.OfferPreview} offer=${spec} />` : null}
      ${lockWhat ? h`<p className="of-note">What it gives is fixed while a campaign uses it. Make a new offer to change that.</p>` : null}
      <p className=${cx('of-guard', guard.ok ? 'is-ok' : 'is-bad')} id=${'of-guard-' + (o ? o.id : 'new')}>${guard.ok ? 'Margin after this offer: about ' + guard.afterPct + '%, above your ' + guard.floorPct + '% floor.' : 'Margin after this offer: about ' + guard.afterPct + '%, under your ' + guard.floorPct + '% floor. Agents will not propose it; you can still use it.'}${guard.assumed ? ' Based on an assumed 40% margin; set yours below.' : ''}</p>
      <${MC.ui.Details} id=${'of-adv-' + (o ? o.id : 'new')} summary="Dates, limits and stock">
        <div className="of-grid">
          <${Field} id=${'of-d1-' + (o ? o.id : 'new')} label="Starts"><${TI} id=${'of-d1-' + (o ? o.id : 'new')} type="date" value=${d.start} onChange=${function (v) { set('start', v); }} /><//>
          <${Field} id=${'of-d2-' + (o ? o.id : 'new')} label="Ends"><${TI} id=${'of-d2-' + (o ? o.id : 'new')} type="date" value=${d.end} onChange=${function (v) { set('end', v); }} /><//>
          <${Field} id=${'of-pp-' + (o ? o.id : 'new')} label="Uses per person"><${NumberInput} id=${'of-pp-' + (o ? o.id : 'new')} value=${d.perPerson} min=${1} max=${20} onChange=${function (v) { set('perPerson', v == null ? 1 : v); }} /><//>
          <${Field} id=${'of-tc-' + (o ? o.id : 'new')} label="Total uses" hint="Leave empty for no limit."><${NumberInput} id=${'of-tc-' + (o ? o.id : 'new')} value=${d.total} min=${1} onChange=${function (v) { set('total', v == null ? '' : v); }} /><//>
          <${Field} id=${'of-st-' + (o ? o.id : 'new')} label="Stock note" hint="For example: only while tents last."><${TI} id=${'of-st-' + (o ? o.id : 'new')} value=${d.stock} onChange=${function (v) { set('stock', v); }} /><//>
          <${Field} id=${'of-ss-' + (o ? o.id : 'new')} label="Status"><${Select} id=${'of-ss-' + (o ? o.id : 'new')} value=${d.status} options=${[{ value: 'draft', label: 'Draft' }, { value: 'active', label: 'Active' }, { value: 'archived', label: 'Archived' }]} onChange=${function (v) { set('status', v); }} /><//>
        </div>
      <//>
      <${MC.ui.Details} id=${'of-rules-d-' + (o ? o.id : 'new')} summary="Channels, stacking and discount budget"><${RulesFields} d=${d} set=${set} offer=${o} /><//>
      <div className="of-actions"><${Btn} kind="primary" id=${'of-save-' + (o ? o.id : 'new')} onClick=${save}>${o ? 'Save changes' : 'Make offer'}<//>
        ${o ? null : h`<${Btn} kind="secondary" onClick=${p.onCancel}>Cancel<//>`}</div>
      ${msg ? h`<p className=${cx('of-msg', 'is-' + msg.tone)} role=${msg.tone === 'crit' ? 'alert' : 'status'}>${msg.text}</p>` : null}
    </div>`;
  }

  /* ---------------- codes ---------------- */
  function Codes(p) {
    var o = p.offer, c = o.codes || { mode: 'none' }, w = world(), real = isReal();
    var st = R().useState({ mode: 'shared', shared: '', prefix: '', count: 100 }), d = st[0], setD = st[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1], bs = R().useState(false), busy = bs[0], setBusy = bs[1];
    var TI = ui('TextInput'), NumberInput = ui('NumberInput'), Seg = ui('Segmented');
    var aud = o.segmentId && w.segments.byId[o.segmentId] ? w.segments.byId[o.segmentId].count : 0;
    function set(k, v) { var x = Object.assign({}, d); x[k] = v; setD(x); setMsg(null); }
    function make() {
      var spec = d.mode === 'shared' ? { mode: 'shared', shared: String(d.shared).toUpperCase() } : { mode: 'unique', prefix: String(d.prefix).toUpperCase() || null, count: +d.count };
      var e = MC.offers.codesErr(w, o, spec);
      if (e) { setMsg({ tone: 'crit', text: e }); return; }
      function log(codes) { var r = run([{ type: 'offer/setCodes', payload: { id: o.id, codes: codes } }]); if (!r.ok) setMsg({ tone: 'crit', text: r.error }); else p.onSaved(r, 'Codes made.'); }
      if (!real) { log(Object.assign({ where: 'sample' }, spec)); return; }
      setBusy(true);
      MC.offers.createRemote(o, spec).then(function (codes) { setBusy(false); log(codes); }, function (er) { setBusy(false); setMsg({ tone: 'crit', text: er.message }); });
    }
    function remove() {
      function log() { var r = run([{ type: 'offer/setCodes', payload: { id: o.id, codes: { mode: 'none' } } }]); if (r.ok) p.onSaved(r, 'Codes removed.'); }
      if (real && (c.where === 'server' || c.where === 'shopify')) { setBusy(true); MC.api.del('/api/offers/' + encodeURIComponent(o.id) + '/codes').then(function () { setBusy(false); log(); }, function (er) { setBusy(false); setMsg({ tone: 'crit', text: er.message }); }); } else log();
    }
    var prev = MC.offers.codesPreview(o, 5), lv = MC.offers.live(o.id);
    return h`<div className="of-codes">
      <h4 className="of-h4">Codes</h4>
      ${c.mode === 'none' ? h`<p className="of-note">No codes yet. Use one shared code for everyone, or one code per person.</p>
        <div className="of-grid">
          <${Field} id=${'of-cm-' + o.id} label="Kind"><${Seg} id=${'of-cm-' + o.id} label="Kind of code" value=${d.mode} options=${[{ value: 'shared', label: 'One shared code' }, { value: 'unique', label: 'One per person' }]} onChange=${function (v) { set('mode', v); }} /><//>
          ${d.mode === 'shared' ? h`<${Field} id=${'of-cs-' + o.id} label="Code" hint="Letters, numbers, dashes. For example HIKER15."><${TI} id=${'of-cs-' + o.id} value=${d.shared} onChange=${function (v) { set('shared', v.toUpperCase()); }} /><//>`
            : h`<${Field} id=${'of-cc-' + o.id} label="How many" hint=${aud ? 'Its audience is ' + num(aud) + ' people.' : 'Up to 5,000.'}><${NumberInput} id=${'of-cc-' + o.id} value=${d.count} min=${1} max=${5000} onChange=${function (v) { set('count', v == null ? 1 : v); }} /><//>
              <${Field} id=${'of-cp-' + o.id} label="Starts with" hint="Optional, 2 to 12 letters."><${TI} id=${'of-cp-' + o.id} value=${d.prefix} onChange=${function (v) { set('prefix', v.toUpperCase()); }} /><//>`}
        </div>
        <div className="of-actions"><${Btn} kind="secondary" id=${'of-mk-' + o.id} disabled=${busy} onClick=${make}>${busy ? 'Making codes…' : 'Make codes'}<//></div>
        ${real ? h`<p className="of-note">Codes are made on your backend, and in Shopify when it is connected.</p>` : null}`
      : h`<p className="of-codes-line" id=${'of-codes-' + o.id}>${c.mode === 'shared' ? 'One shared code: ' : plural(c.count || 0, 'unique code', 'unique codes') + (prev.length ? ', for example ' : '')}<strong className="num of-mono">${c.mode === 'shared' ? c.shared : prev.slice(0, 3).join('  ')}</strong></p>
        <p className="of-note">${c.where === 'shopify' ? 'Created in Shopify as a discount.' : c.where === 'server' ? (c.note || 'Stored on your backend.') : 'Sample workspace: codes are worked out from the offer, nothing is sent to a store.'}</p>
        ${lv && lv.redemptions && lv.redemptions.hasCodes ? h`<p className="of-note num">From your store: ${plural(lv.redemptions.redemptions, 'order', 'orders')} used a code, ${money(lv.redemptions.discount)} taken off.</p>` : null}
        ${real && c.where !== 'sample' ? (lv && lv.codes && lv.codes.items ? h`<p className="of-mono of-codelist">${lv.codes.items.map(function (x) { return x.code; }).join('  ')}</p>` : null) : (c.mode === 'unique' ? h`<${MC.ui.Details} id=${'of-list-' + o.id} summary="First 25 codes"><p className="of-mono of-codelist">${MC.offers.codesPreview(o, 25).join('  ')}</p><//>` : null)}
        <div className="of-actions"><${Btn} kind="secondary" size="sm" disabled=${busy} onClick=${remove}>Remove codes<//></div>`}
      ${msg ? h`<p className=${cx('of-msg', 'is-' + msg.tone)} role=${msg.tone === 'crit' ? 'alert' : 'status'}>${msg.text}</p>` : null}
    </div>`;
  }

  /* ---------------- one offer ---------------- */
  function Attach(p) {
    var o = p.offer, w = world(), ms = R().useState(null), msg = ms[0], setMsg = ms[1], Select = ui('Select');
    var cs = w.campaigns.order.map(function (id) { return w.campaigns.byId[id]; }).filter(function (c) { return c && (c.status === 'draft' || c.status === 'scheduled') && !c.program && c.offerId !== o.id; });
    var sel = R().useState(cs.length ? cs[0].id : ''), cid = sel[0], setCid = sel[1];
    if (o.legacy || !cs.length) return null;
    var c = w.campaigns.byId[cid], probs = c ? MC.offers.problems(w, o, c) : [];
    var blocked = !MC.offers.sendable(o) || o.status === 'archived';
    function go() {
      var r = run([{ type: 'campaign/setOffer', payload: { id: cid, offerId: o.id } }]);
      if (!r.ok) setMsg({ tone: 'crit', text: r.error }); else p.onSaved(r, o.name + ' is on ' + c.name + '. Messages written for the old offer still mention it; the copy check in the campaign offers the fix.');
    }
    return h`<div className="of-attach">
      <h4 className="of-h4">Put it on a campaign</h4>
      <div className="of-attach-row">
        <${Select} id=${'of-at-' + o.id} label="Campaign" value=${cid} options=${cs.map(function (x) { return { value: x.id, label: x.name + ' (' + x.status + ')' }; })} onChange=${setCid} />
        <${Btn} kind="secondary" id=${'of-go-' + o.id} disabled=${blocked} onClick=${go}>Use here<//>
      </div>
      ${probs.length ? h`<ul className="of-problems">${probs.map(function (t, i) { return h`<li key=${i}>${t}</li>`; })}</ul>` : null}
      ${msg ? h`<p className=${cx('of-msg', 'is-' + msg.tone)} role="alert">${msg.text}</p>` : null}
    </div>`;
  }
  function openCampaign(id) { try { MC.uiStore.setFocus('campaigns', { mode: 'detail', id: id, tab: 'overview' }); } catch (e) { /* noop */ } }
  function Row(p) {
    var o = p.offer, w = world(), res = MC.offers.results(w, o.id), op = R().useState(false), open = op[0], setOpen = op[1], cs = MC.offers.campaignsOf(w, o.id);
    var g = MC.offers.guardrail(w, o);
    var real = isReal();
    R().useEffect(function () { if (open && real && !o.legacy && o.codes && o.codes.mode !== 'none' && o.codes.where !== 'sample') MC.offers.fetchLive(o.id).then(function () { p.bump(); }); }, [open]);
    var STATUS = { draft: 'Draft', active: 'Active', archived: 'Archived' };
    var line = [o.legacy ? 'Set on the campaign' : MC.offers.describe(o), o.segmentId && w.segments.byId[o.segmentId] ? 'for ' + w.segments.byId[o.segmentId].name : 'for everyone', o.codes && o.codes.mode === 'shared' ? 'code ' + o.codes.shared : (o.codes && o.codes.mode === 'unique' ? plural(o.codes.count, 'code', 'codes') : 'no codes')].join(' · ');
    /* P9-D (S-8): one click makes an older campaign setting a real offer; drafts and scheduled campaigns that used it move to it (one Undo) */
    function convert() {
      var movable = cs.filter(function (c) { return c.status === 'draft' || c.status === 'scheduled'; });
      var acts = [{ type: 'offer/create', payload: { offer: { name: o.name, type: o.type, value: o.value, status: 'active', minSpend: 0, caps: { perPerson: 1, total: null } } } }];
      movable.forEach(function (c) { acts.push({ type: 'campaign/setOffer', payload: { id: c.id, offerId: '$created:0' } }); });
      var r = run(acts);
      if (!r.ok) { p.onSaved(null, r.error); return; }
      var rest = cs.length - movable.length;
      p.onSaved(r, 'Made “' + o.name + '” an offer of its own.' + (movable.length ? ' ' + plural(movable.length, 'campaign now uses', 'campaigns now use') + ' it.' : '') + (rest ? ' ' + plural(rest, 'live or finished campaign keeps', 'live or finished campaigns keep') + ' the old setting.' : ''));
    }
    return h`<li className=${cx('of-row', o.legacy && 'is-legacy')} id=${'of-row-' + String(o.id).replace(/[^a-z0-9-]/gi, '_')}>
      <div className="of-row-head">
        <div className="of-row-main">
          <h3 className="of-row-name"><button type="button" className="of-link" aria-expanded=${open} onClick=${function () { setOpen(!open); }}>${o.name}</button> <span className=${cx('of-pill', 'is-' + o.status)}>${o.legacy ? 'On older campaigns' : STATUS[o.status]}</span></h3>
          <p className="of-row-meta">${line}</p>
          <p className="of-row-stats num">${res.redemptions ? plural(res.redemptions, 'order', 'orders') + ' · ' + moneyK(res.given) + ' margin given away' + (res.ready ? ' · about ' + moneyK(res.incremental) + ' added by the offer' : '') : (cs.length ? plural(cs.length, 'campaign', 'campaigns') + ', no orders yet' : 'Not on a campaign yet')}${!g.ok ? ' · margin ' + g.afterPct + '% (under floor)' : ''}</p>
        </div>
        <div className="of-row-act">${o.legacy ? h`<${Btn} kind="primary" size="sm" id=${'of-convert-' + o.tier} onClick=${convert}>Convert to offer<//>` : null}<${Btn} kind="secondary" size="sm" onClick=${function () { setOpen(!open); }}>${open ? 'Close' : (o.legacy ? 'Results' : 'Open')}<//></div>
      </div>
      ${open ? h`<div className="of-open">
        <div className="of-results" id=${'of-res-' + String(o.id).replace(/[^a-z0-9-]/gi, '_')}>
          <h4 className="of-h4">What it did</h4>
          <p className="of-sentence">${res.text}</p>
          ${res.campaigns.length ? h`<div className="of-table-wrap"><table className="of-table" aria-label=${'Results of ' + o.name}><thead><tr><th scope="col">Campaign</th><th scope="col" className="num">Orders</th><th scope="col" className="num">Credited</th><th scope="col" className="num">Margin given away</th><th scope="col" className="num">Added by it</th></tr></thead>
            <tbody>${res.campaigns.map(function (r) { return h`<tr key=${r.id}><th scope="row"><button type="button" className="of-link" onClick=${function () { openCampaign(r.id); }}>${r.name}</button></th><td className="num">${num(r.redemptions)}</td><td className="num">${moneyK(r.revenue)}</td><td className="num">${moneyK(r.given)}</td>
              <td className="num">${r.reconcile && r.reconcile.ready ? moneyK(r.reconcile.incremental) + ' (' + moneyK(r.reconcile.incrementalLo) + ' to ' + moneyK(r.reconcile.incrementalHi) + ')' : 'not enough data'}</td></tr>`; })}</tbody></table></div>` : null}
          ${res.cap ? h`<p className="of-note num">Total uses: ${num(res.cap.used)} of ${num(res.cap.total)}, ${num(res.cap.left)} left.</p>` : null}
          ${o.stock ? h`<p className="of-note">Stock: ${o.stock}</p>` : null}
        </div>
        ${o.legacy ? h`<p className="of-note">This is one of the five offers older campaigns use. Make it an offer of its own to give it codes, dates and limits.</p>
          <div className="of-actions"><${Btn} kind="secondary" size="sm" onClick=${function () { p.onMake(o); }}>Make an offer like this<//></div>`
          : h`<${Codes} offer=${o} onSaved=${p.onSaved} /><${Pool} offer=${o} onSaved=${p.onSaved} /><${Signals} offer=${o} /><${Attach} offer=${o} onSaved=${p.onSaved} />
            <${MC.ui.Details} id=${'of-edit-' + o.id} summary="Edit the offer" open=${false}><${Editor} offer=${o} key=${o.id + ':' + o.ver} onSaved=${p.onSaved} /><//>
            ${/* Phase 5 lane K (D8): who changed this offer, with restore */ ''}
            ${MC.views.Comments ? h`<${MC.views.Comments} kind="offer" id=${o.id} />` : null}
            ${MC.views.History ? h`<${MC.views.History} kind="offer" id=${o.id} label="Version history" />` : null}
            <div className="of-actions">${cs.length ? null : h`<${Btn} kind="secondary" size="sm" onClick=${function () { var r = run([{ type: 'offer/remove', payload: { id: o.id } }]); if (r.ok) p.onSaved(r, 'Offer deleted.'); else p.onSaved(null, r.error); }}>Delete<//>`}</div>`}
      </div>` : null}
    </li>`;
  }

  function Guardrail(p) {
    var w = world(), st = MC.offers.settings(w), real = isReal();
    var s = R().useState({ floor: st.marginFloorPct, typical: st.typicalMarginPct == null ? '' : st.typicalMarginPct, ship: st.shippingCost, gift: st.giftCost }), d = s[0], setD = s[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1], NumberInput = ui('NumberInput');
    function set(k, v) { var x = Object.assign({}, d); x[k] = v; setD(x); setMsg(null); }
    function save() {
      var patch = { marginFloorPct: Math.round(+d.floor), shippingCost: +d.ship, giftCost: +d.gift, typicalMarginPct: d.typical === '' ? null : Math.round(+d.typical) };
      var r = run([{ type: 'offer/setSettings', payload: { patch: patch } }]);
      setMsg(r.ok ? { tone: 'good', text: 'Saved.' } : { tone: 'crit', text: r.error });
    }
    return h`<div className="of-editor">
      <p className="of-note">The margin floor is the lowest margin an offer may leave on an order. Agents never propose or use an offer under it; you can, and it is flagged.</p>
      <div className="of-grid">
        <${Field} id="of-floor" label="Margin floor (%)"><${NumberInput} id="of-floor" value=${d.floor} min=${0} max=${90} onChange=${function (v) { set('floor', v == null ? 0 : v); }} /><//>
        <${Field} id="of-typ" label="Typical margin (%)" hint=${real ? 'Your store margin, used for every estimate. Empty assumes 40%.' : 'Empty uses each product’s own margin.'}><${NumberInput} id="of-typ" value=${d.typical} min=${1} max=${95} onChange=${function (v) { set('typical', v == null ? '' : v); }} /><//>
        <${Field} id="of-ship" label="Shipping cost per order ($)"><${NumberInput} id="of-ship" value=${d.ship} min=${0} max=${100} onChange=${function (v) { set('ship', v == null ? 0 : v); }} /><//>
        <${Field} id="of-gcost" label="Cost of a free gift ($)"><${NumberInput} id="of-gcost" value=${d.gift} min=${0} max=${500} onChange=${function (v) { set('gift', v == null ? 0 : v); }} /><//>
      </div>
      <div className="of-actions"><${Btn} kind="secondary" id="of-floor-save" onClick=${save}>Save<//></div>
      ${msg ? h`<p className=${cx('of-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}
    </div>`;
  }

  /* ---------------- page ---------------- */
  function OffersView() {
    var tick = MC.hooks.useSelect(function (w) { return w && w.meta ? w.meta.tick : 0; });
    var slice = MC.hooks.useSelect(function (w) { return w && w.offers; });
    var camps = MC.hooks.useSelect(function (w) { return w && w.campaigns; });
    var ns = R().useState(0), bump = function () { ns[1](ns[0] + 1); };
    var nw = R().useState(null), draft = nw[0], setDraft = nw[1];
    var ms = R().useState(null), note = ms[0], setNote = ms[1];
    var w = world();
    var sugg = R().useMemo(function () { return w ? MC.offers.suggestions(world()) : []; }, [Math.floor(tick / 6), slice, camps]);
    if (!w || !MC.offers) return null;
    var mine = MC.offers.list(w), legacy = MC.offers.legacy(w), real = isReal();
    function done(r, text) { setNote(r && r.ok !== false ? { text: text.text || text, undo: r.undo || text.undo } : { text: text, tone: 'crit' }); setDraft(null); }
    function decided(x) { setNote({ text: x.text, undo: x.undo }); }
    function undo() { if (note && note.undo) { undoAll(note.undo); setNote({ text: 'Undone.' }); } }
    var inUse = mine.filter(function (o) { return MC.offers.campaignsOf(w, o.id).length; }).length;
    var first = sugg[0];
    var sentence = mine.length || legacy.length
      ? (mine.length ? plural(mine.length, 'offer', 'offers') + ' made' + (inUse ? ', ' + inUse + ' on a campaign' : '') + '. ' : 'Older campaigns use ' + plural(legacy.length, 'offer', 'offers') + ', none made as an offer yet. ') + (mine.length && legacy.length ? plural(legacy.length, 'older setting', 'older settings') + ' can be converted. ' : '') + (first ? 'The Planner has a suggestion.' : 'Nothing needs your decision.')
      : 'No offers yet. Make one, or let the Planner suggest what to run.';
    var hasForecastReason = !first && !MC.offers.forecast(w, w.campaigns.order[0]).ok ? MC.offers.forecast(w, w.campaigns.order[0]).reason : null;
    return h`<div className="of" id="of-root">
      <header className="of-head">
        <p className="of-sentence" id="of-sentence">${sentence}</p>
        <${Btn} kind="primary" id="of-new" icon="plus" onClick=${function () { setDraft(draft ? null : {}); }}>${draft ? 'Cancel' : 'New offer'}<//>
      </header>
      ${note ? h`<p className=${cx('of-msg', 'is-' + (note.tone || 'good'))} role="status" id="of-note">${note.text} ${note.undo && note.undo.length ? h`<button type="button" className="of-link" id="of-undo" onClick=${undo}>Undo</button>` : null}</p>` : null}
      ${draft ? h`<section className="of-panel" aria-label="New offer"><h2 className="of-h2">New offer</h2><${Editor} seed=${draft.from || null} key=${'new' + (draft.from ? draft.from.id : '')} onSaved=${done} onCancel=${function () { setDraft(null); }} /></section>` : null}
      ${first ? h`<${Decision} s=${first} key=${first.campaignId + ':' + first.best.key} onDone=${decided} />` : (hasForecastReason ? h`<p className="of-note" id="of-noforecast">${hasForecastReason}</p>` : null)}
      <section aria-labelledby="of-list-title">
        <h2 className="of-h2" id="of-list-title">Offers <span className="of-count num">${mine.length}</span></h2>
        ${mine.length ? h`<ul className="of-rows">${mine.map(function (o) { return h`<${Row} key=${o.id} offer=${o} onSaved=${done} onMake=${function (x) { setDraft({ from: x }); }} bump=${bump} />`; })}</ul>` : h`<p className="of-note" id="of-none">${legacy.length ? 'No offer of your own yet. The ' + legacy.length + ' below are settings on older campaigns: convert each in one click to give it codes, dates and limits.' : 'None yet. An offer says what is given, to whom, for how long, with what limits and which codes.'}</p>`}
      </section>
      ${legacy.length ? h`<section aria-labelledby="of-old-title">
        <h2 className="of-h2" id="of-old-title">Used by older campaigns <span className="of-count num">${legacy.length}</span></h2>
        <ul className="of-rows">${legacy.map(function (o) { return h`<${Row} key=${o.id} offer=${o} onSaved=${done} onMake=${function (x) { setDraft({ from: x }); }} bump=${bump} />`; })}</ul>
      </section>` : null}
      ${/* Phase 4b lane G (D6): what each discount depth gives away and adds */ MC.ui.OfferCalc ? h`<${MC.ui.Details} id="of-calc" summary="How deep a discount? Margin given away against extra orders, with your floor marked"><${MC.ui.OfferCalc} /><//>` : null}
      <${MC.ui.Details} id="of-calendar" summary="Offer calendar"><${OfferCalendar} /><//>
      <${MC.ui.Details} id="of-stackrule" summary="Stacking rule"><${StackRule} key=${MC.offers.stacking(w)} /><//>
      <${MC.ui.Details} id="of-guard" summary="Margin guardrail and costs"><${Guardrail} key=${JSON.stringify(MC.offers.settings(w))} /><//>
    </div>`;
  }
  MC.views.offers = OffersView;
})();
