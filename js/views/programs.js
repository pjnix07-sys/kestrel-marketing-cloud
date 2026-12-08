/* Marketing Cloud - Always-on programs: MC.views.programs, mounted as the "Always-on" tab of Campaigns (js/views/campaigns.js).
   One plain sentence and one action. The page leads with the lifecycle coverage map (the customer's moments in order, which program
   covers each, how it is doing, and the gaps with a one-click draft); below it each program with its rules as real fields and an
   audience preview, and a library of templates. Reads MC.programs (js/core/programs.js); every change is the logged action
   campaign/setProgram or campaign/create, so it can be undone. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};
  var R = function () { return window.React; };
  function h() { return MC.html.apply(null, arguments); }
  function ui(n) { return MC.ui && MC.ui[n]; }
  function num(n) { return MC.fmt ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function pct(x) { return x == null ? '–' : MC.fmt.pct(x, 0); }
  function plural(n, a, b) { return num(n) + ' ' + (n === 1 ? a : b); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function world() { return MC.store.getState(); }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } }
  function openCampaign(id, extra) { try { MC.uiStore.setFocus('campaigns', Object.assign({ mode: 'detail', id: id, tab: 'overview' }, extra || {})); } catch (e) { /* noop */ } }
  function openApprovals() { try { MC.uiStore.set({ drawer: 'approvals' }); } catch (e) { /* noop */ } }
  function Btn(p) { var B = ui('Button'); return h`<${B} ...${p}>${p.children}<//>`; }

  var STATUS = { live: 'On', paused: 'Paused', scheduled: 'Scheduled', draft: 'Draft' };

  /* ---------------- the coverage map ---------------- */
  function Stop(p) {
    var m = p.m, state = m.state, prog = m.programs[0];
    var healthy = state === 'covered';
    return h`<li className=${cx('pg-stop', 'is-' + state)} id=${'pg-moment-' + m.id}>
      <span className="pg-dot" aria-hidden="true"></span>
      <div className="pg-stop-body">
        <h3 className="pg-stop-name">${m.label}</h3>
        ${healthy ? h`<p className="pg-stop-prog"><button type="button" className="pg-link" onClick=${function () { p.onOpen(prog.id); }}>${prog.name}</button>${m.programs.length > 1 ? ' +' + (m.programs.length - 1) : ''}</p>
          <p className="pg-stop-health num">${m.entering ? plural(m.entering, 'person', 'people') + ' this week' : 'Nobody this week'}${m.rate != null ? ', ' + pct(m.rate) + ' ordered' : ''}</p>`
          : state === 'draft' ? h`<p className="pg-stop-prog"><button type="button" className="pg-link" onClick=${function () { p.onOpen(prog.id); }}>${prog.name}</button></p><p className="pg-stop-health">Drafted, not on yet</p>`
          : h`<p className="pg-stop-gap">${m.size.n ? m.size.text + '.' : m.hint}</p>`}
        ${state === 'gap' ? (m.pending
          ? h`<${Btn} kind="secondary" size="sm" onClick=${openApprovals}>Review the draft<//>`
          : h`<${Btn} kind="secondary" size="sm" id=${'pg-draft-' + m.id} onClick=${function () { p.onDraft(m); }}>Draft one<//>`) : null}
      </div>
    </li>`;
  }
  function CoverageMap(p) {
    var cov = p.cov, path = cov.moments.filter(function (m) { return m.group === 'path'; }), any = cov.moments.filter(function (m) { return m.group === 'any'; });
    var first = cov.moments.filter(function (m) { return m.state === 'gap' && m.size.n > 0; }).sort(function (a, b) { return b.size.n - a.size.n; })[0];
    return h`<section className="pg-map-wrap" aria-labelledby="pg-map-title">
      <h2 className="pg-h2" id="pg-map-title">Customer moments</h2>
      <p className="pg-muted">Each stop is a moment in a customer's life with you. Filled means a program covers it. Open means nobody is looking after it.</p>
      ${first ? h`<p className="pg-ask" id="pg-ask"><strong>${first.label}:</strong> ${MC.programs.gapText(first)}</p>` : null}
      <ol className="pg-map" aria-label="Customer lifecycle in order">${path.map(function (m) { return h`<${Stop} key=${m.id} m=${m} onOpen=${p.onOpen} onDraft=${p.onDraft} />`; })}</ol>
      <ol className="pg-map pg-map-any" aria-label="Moments that can happen any time">${any.map(function (m) { return h`<${Stop} key=${m.id} m=${m} onOpen=${p.onOpen} onDraft=${p.onDraft} />`; })}</ol>
    </section>`;
  }

  /* ---------------- one program ---------------- */
  function draftOf(c) {
    var p = MC.programs.norm(c.program);
    return { type: p.trigger.type, hours: p.trigger.hours, days: p.trigger.days, category: p.trigger.category || '', segmentId: c.segmentId || '', mode: p.reentry.mode,
      reentryDays: p.reentry.days || 90, priority: p.priority, onConflict: p.onConflict, onOrder: p.exit.onOrder, cap: c.cap && typeof c.cap.perDay === 'number' ? c.cap.perDay : '',
      holdout: typeof c.holdoutPct === 'number' ? c.holdoutPct : 10 };
  }
  function triggerOf(d) {
    var def = MC.programs.TRIGGERS[d.type], t = { type: d.type };
    if (def.unit === 'hours') t.hours = Math.max(0, Math.round(+d.hours || 0)); else t.days = Math.max(1, Math.round(+d.days || 1));
    if (def.category) t.category = d.category || null;
    return t;
  }
  function Field(p) { var F = ui('Field'); return h`<${F} id=${p.id} label=${p.label} hint=${p.hint}>${p.children}<//>`; }

  function Editor(p) {
    var c = p.c, PR = MC.programs, st = R().useState(function () { return draftOf(c); }), d = st[0], setD = st[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var Select = ui('Select'), NumberInput = ui('NumberInput');
    function set(k, v) { var o = Object.assign({}, d); o[k] = v; setD(o); setMsg(null); }
    var w = world(), def = PR.TRIGGERS[d.type], segs = (w.segments.order || []).map(function (id) { return w.segments.byId[id]; }).filter(Boolean);
    var spec = { program: { trigger: triggerOf(d) }, segmentId: d.segmentId || null, include: c.include, suppress: c.suppress, channels: c.channels };
    var pv = PR.preview(w, spec, 30);
    var dirty = JSON.stringify(d) !== JSON.stringify(draftOf(c));
    function save() {
      var patch = { trigger: triggerOf(d), reentry: { mode: d.mode, days: d.mode === 'days' ? Math.round(+d.reentryDays || 1) : 0 }, priority: Math.round(+d.priority || 5), onConflict: d.onConflict, exit: { onOrder: !!d.onOrder },
        holdoutPct: Math.round(+d.holdout || 0), capPerDay: d.cap === '' || d.cap == null ? null : Math.round(+d.cap) };
      if (d.segmentId && d.segmentId !== c.segmentId) patch.segmentId = d.segmentId;
      var r = dispatch('campaign/setProgram', { id: c.id, patch: patch });
      setMsg(r.ok ? { tone: 'good', text: c.status === 'live' ? 'Saved. It applies to people who qualify from now on; people already in the journey carry on.' : 'Saved.' } : { tone: 'crit', text: r.error });
    }
    var tOpts = PR.TRIGGER_ORDER.map(function (k) { return { value: k, label: PR.TRIGGERS[k].label }; });
    var hr = def.unit === 'hours';
    return h`<div className="pg-editor">
      ${/* AV2-A4 */ MC.ui && MC.ui.AskButton ? h`<${MC.ui.AskButton} object=${{ kind: 'campaign', id: c.id }} label="Ask about this program" />` : null}
      ${/* Lane R: walk a real customer through the program before it goes live */ MC.ui && MC.ui.PageAgent && MC.pageAgents ? h`<${MC.ui.PageAgent} id="journey" route="campaigns" part="journey" object=${{ kind: 'campaign', id: c.id }} label=${'the program “' + c.name + '”'} roleId="lifecycle" entry="Walk me through a customer"
        intro=${function (w) { return MC.pageAgents.intro.journey(w, w.campaigns.byId[c.id]); }} />` : null}
      ${/* Phase 7 N5 (F13): entry, re-entry, exit and goal in one plain panel, with a labelled estimate of recent matches */ MC.views.EntryPanel ? h`<${MC.views.EntryPanel} campaign=${c} />` : null}
      <div className="pg-grid">
        <${Field} id=${'pg-t-' + c.id} label="Starts when">
          <${Select} id=${'pg-t-' + c.id} value=${d.type} options=${tOpts} onChange=${function (v) { var o = Object.assign({}, d, { type: v }); o.hours = PR.TRIGGERS[v].unit === 'hours' ? PR.TRIGGERS[v].def : o.hours; o.days = PR.TRIGGERS[v].unit === 'days' ? PR.TRIGGERS[v].def : o.days; setD(o); setMsg(null); }} />
        <//>
        ${d.type !== 'birthday' && d.type !== 'vip' || hr ? h`<${Field} id=${'pg-w-' + c.id} label=${hr ? 'Wait (hours)' : 'Days'} hint=${d.type === 'no_order' ? 'Days since their last order.' : (hr ? 'How long after it happens.' : 'How long after the order.')}>
          <${NumberInput} id=${'pg-w-' + c.id} value=${hr ? d.hours : d.days} min=${hr ? 0 : 1} max=${hr ? 720 : 730} onChange=${function (v) { set(hr ? 'hours' : 'days', v); }} />
        <//>` : null}
        ${def.category ? h`<${Field} id=${'pg-c-' + c.id} label="Order of">
          <${Select} id=${'pg-c-' + c.id} value=${d.category} options=${[{ value: '', label: 'Any category' }].concat(PR.CATS.map(function (k) { return { value: k, label: PR.CAT_LABEL[k] }; }))} onChange=${function (v) { set('category', v); }} />
        <//>` : null}
        <${Field} id=${'pg-s-' + c.id} label="Who can enter">
          <${Select} id=${'pg-s-' + c.id} value=${d.segmentId} options=${segs.map(function (s) { return { value: s.id, label: s.name }; })} onChange=${function (v) { set('segmentId', v); }} />
        <//>
        <${Field} id=${'pg-r-' + c.id} label="Coming back">
          <${Select} id=${'pg-r-' + c.id} value=${d.mode} options=${[{ value: 'never', label: 'Never again' }, { value: 'days', label: 'After some days' }, { value: 'always', label: 'Every time it happens' }]} onChange=${function (v) { set('mode', v); }} />
        <//>
        ${d.mode === 'days' ? h`<${Field} id=${'pg-rd-' + c.id} label="Days before they can re-enter">
          <${NumberInput} id=${'pg-rd-' + c.id} value=${d.reentryDays} min=${1} max=${730} onChange=${function (v) { set('reentryDays', v); }} /><//>` : null}
        <${Field} id=${'pg-e-' + c.id} label="Leaves">
          <${Select} id=${'pg-e-' + c.id} value=${d.onOrder ? 'order' : 'end'} options=${[{ value: 'order', label: 'When they order' }, { value: 'end', label: 'When the journey ends' }]} onChange=${function (v) { set('onOrder', v === 'order'); }} />
        <//>
      </div>
      <${MC.ui.Details} id=${'pg-adv-' + c.id} summary="Priority, daily cap and holdout">
        <div className="pg-grid">
          <${Field} id=${'pg-p-' + c.id} label="Priority (1 to 9)" hint="When someone qualifies for two programs, the higher number wins.">
            <${NumberInput} id=${'pg-p-' + c.id} value=${d.priority} min=${1} max=${9} onChange=${function (v) { set('priority', v); }} /><//>
          <${Field} id=${'pg-oc-' + c.id} label="If a stronger program has them">
            <${Select} id=${'pg-oc-' + c.id} value=${d.onConflict} options=${[{ value: 'wait', label: 'Wait up to 3 days' }, { value: 'skip', label: 'Skip them' }]} onChange=${function (v) { set('onConflict', v); }} /><//>
          <${Field} id=${'pg-cap-' + c.id} label="Most messages a person gets a day" hint="Leave empty to follow the workspace cap.">
            <${NumberInput} id=${'pg-cap-' + c.id} value=${d.cap} min=${0} max=${10} onChange=${function (v) { set('cap', v == null ? '' : v); }} /><//>
          <${Field} id=${'pg-h-' + c.id} label="Holdout (%)" hint="People kept out of the messages so we can measure the difference.">
            <${NumberInput} id=${'pg-h-' + c.id} value=${d.holdout} min=${0} max=${50} onChange=${function (v) { set('holdout', v == null ? 0 : v); }} /><//>
        </div>
      <//>
      ${/* P7B-W3: frequency rule, who comes back, simulation on last month */ MC.ui.ProgramDepth ? h`<${MC.ui.ProgramDepth} campaign=${c} />` : null}
      ${MC.views.PublishGuard ? h`<${MC.ui.Details} id=${'pg-guard-' + c.id} summary="Before it goes live: checks on the journey"><${MC.views.PublishGuard} campaign=${c} /><//>` : null}
      <p className="pg-preview" id=${'pg-pv-' + c.id}>In the last 30 days this would have taken in <strong className="num">${num(pv.entered)}</strong> ${pv.entered === 1 ? 'person' : 'people'}, <span className="num">${num(pv.reachable)}</span> they can message, about <span className="num">${num(pv.perWeek)}</span> a week.</p>
      ${/* Phase 4b (lane E): who would be sent this program's messages (js/views/eligibility.js) */ ''}
      ${MC.eligibility ? h`<${MC.ui.Details} id=${'pg-elig-' + c.id} summary="Who can get these messages"><${MC.eligibility.Mount} part="Funnel" bare=${true} spec=${{ programId: c.id }} /><//>` : null}
      <div className="pg-actions">
        <${Btn} kind="primary" id=${'pg-save-' + c.id} disabled=${!dirty} onClick=${save}>Save changes<//>
        <${Btn} kind="secondary" onClick=${function () { openCampaign(c.id, { tab: 'journey' }); }}>Edit the journey<//>
        ${dirty ? h`<${Btn} kind="secondary" onClick=${function () { setD(draftOf(c)); setMsg(null); }}>Discard<//>` : null}
      </div>
      ${msg ? h`<p className=${cx('pg-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}
      ${/* Phase 4b lane G (D4): test a person against this program's journey */ MC.ui.JourneyTest ? h`<${MC.ui.Details} id=${'pg-test-' + c.id} summary="Test a person: walk someone through this program">
        <${MC.ui.JourneyTest} campaign=${c} id=${'pg-test-body-' + c.id} /><//>` : null}
      ${/* Phase 5 lane K (D8): who changed this program or its journey, with restore */ ''}
      <${HistoryMount} id=${c.id} />
    </div>`;
  }

  // Phase 7 N2: comments sit with the version history on a program.
  function HistoryMount(p) { return h`<div>${MC.views.Comments ? h`<${MC.views.Comments} kind="campaign" id=${p.id} />` : null}${MC.views.History ? h`<${MC.views.History} kind="campaign" id=${p.id} label="Version history" />` : null}</div>`; }

  function ProgramRow(p) {
    var c = p.c, PR = MC.programs, w = world(), st = PR.stats(w, c), dsc = PR.describe(c.program), open = R().useState(!!p.open), isOpen = open[0], setOpen = open[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    function turnOn() {
      var r = dispatch('campaign/setProgram', { id: c.id, patch: { startNow: true } });
      if (!r.ok) { setMsg(r.error); return; }
      r = dispatch('campaign/setStatus', { id: c.id, status: 'scheduled' });
      setMsg(r.ok ? null : r.error);
    }
    function toggle() { var r = dispatch('campaign/setStatus', { id: c.id, status: c.status === 'live' ? 'paused' : 'live' }); setMsg(r.ok ? null : r.error); }
    var ends = c.endTick - c.startTick < 300 * 24 ? 'Runs until ' + MC.fmt.date(c.endTick) : null;
    return h`<li className=${cx('pg-row', 'is-' + c.status)} id=${'pg-prog-' + c.id}>
      <div className="pg-row-head">
        ${p.pick ? h`<${MC.ui.BulkPick} checked=${p.pick.has(c.id)} label=${'Select ' + c.name} onChange=${function (on) { p.pick.toggle(c.id, on); }} />` : null}
        <div className="pg-row-main">
          <h3 className="pg-row-name"><button type="button" className="pg-link" aria-expanded=${isOpen} onClick=${function () { setOpen(!isOpen); }}>${c.name}</button></h3>
          <p className="pg-row-when">${dsc.trigger}${p.tags && p.tags.length ? h` <${MC.ui.BulkTags} tags=${p.tags} />` : null}</p>
          <p className="pg-row-meta num">${STATUS[c.status] || c.status}${c.status === 'draft' ? '' : ' · ' + plural(st.week, 'person', 'people') + ' this week · ' + plural(st.active, 'person', 'people') + ' in it now' + (st.rate != null ? ' · ' + pct(st.rate) + ' ordered' : '')}${ends ? ' · ' + ends : ''}</p>
        </div>
        <div className="pg-row-act">
          ${c.status === 'draft' ? h`<${Btn} kind="primary" size="sm" id=${'pg-on-' + c.id} onClick=${turnOn}>Turn on<//>` : null}
          ${c.status === 'live' || c.status === 'paused' ? h`<${Btn} kind="secondary" size="sm" onClick=${toggle}>${c.status === 'live' ? 'Pause' : 'Resume'}<//>` : null}
          <${Btn} kind="secondary" size="sm" onClick=${function () { setOpen(!isOpen); }}>${isOpen ? 'Close' : 'Rules'}<//>
        </div>
      </div>
      ${msg ? h`<p className="pg-msg is-crit" role="alert">${msg} <button type="button" className="pg-link" onClick=${function () { openCampaign(c.id, { schedule: true }); }}>Open the checklist</button></p>` : null}
      ${isOpen ? h`<${Editor} c=${c} key=${c.id + ':' + c.ver} />` : null}
    </li>`;
  }

  /* ---------------- library ---------------- */
  function Library(p) {
    var w = world(), PR = MC.programs;
    return h`<section className="pg-lib" aria-labelledby="pg-lib-title">
      <h2 className="pg-h2" id="pg-lib-title">Start from a template</h2>
      <p className="pg-muted">Each one arrives as a draft with its messages and journey. Nothing sends until you finish the checklist and turn it on.</p>
      <ul className="pg-lib-grid">
        ${PR.TEMPLATES.map(function (t) {
          var pv = PR.preview(w, { program: t.program, channels: t.channels, segmentId: null }, 30), have = PR.list(w).some(function (c) { return c.program.template === t.id; });
          return h`<li key=${t.id} className="pg-tpl">
            <h3 className="pg-tpl-name">${t.name}</h3>
            <p className="pg-tpl-blurb">${t.blurb}</p>
            <p className="pg-tpl-when">${PR.describe(t.program).trigger}</p>
            <p className="pg-muted num">About ${num(pv.perWeek)} people a week would have entered.</p>
            <${Btn} kind="secondary" size="sm" id=${'pg-new-' + t.id} onClick=${function () { p.onCreate(t.id); }}>${have ? 'Add another' : 'Create draft'}<//>
          </li>`;
        })}
      </ul>
    </section>`;
  }

  /* ---------------- page ---------------- */
  function ProgramsView() {
    var tick = MC.hooks.useSelect(function (w) { return w && w.meta ? w.meta.tick : 0; });
    var camps = MC.hooks.useSelect(function (w) { return w && w.campaigns; });
    var lib = R().useState(false), showLib = lib[0], setLib = lib[1];
    var ms = R().useState(null), msg = ms[0], setMsg = ms[1];
    var BK = MC.bulk, bsel = BK ? BK.useSelection('program') : null, bshow = BK ? BK.useShowArchived('program') : [false, function () {}];
    var w = world();
    if (!w || !MC.programs) return null;
    var cov = R().useMemo(function () { return MC.programs.coverage(world()); }, [Math.floor(tick / 6), camps]);
    /* Phase 7 N4 bulk: pick several programs, pause / resume / archive / tag them, one undo for the batch (js/core/bulk.js) */
    var progs = MC.programs.list(w).filter(function (c) { return !BK || BK.visible(w, 'campaign', c.id, bshow[0]); });
    function create(id) {
      var pl = MC.programs.draft(world(), id);
      var r = dispatch('campaign/create', pl);
      if (!r.ok) { setMsg({ tone: 'crit', text: r.error }); return; }
      var all = world().campaigns.order, made = all[all.length - 1];
      setMsg({ tone: 'good', text: 'Draft created. Review the rules and messages, then turn it on.' });
      setLib(false);
      setTimeout(function () { var el = document.getElementById('pg-prog-' + made); if (el) { el.scrollIntoView({ block: 'center' }); var b = el.querySelector('button'); if (b) b.focus(); } }, 50);
    }
    function draftGap(m) { create(m.template); }
    var live = progs.filter(function (c) { return c.status === 'live'; }).length;
    var sentence = (live ? plural(live, 'program', 'programs') + ' run all the time. ' : 'No program is running yet. ') +
      (cov.gaps ? plural(cov.gaps, 'customer moment has', 'customer moments have') + ' no flow.' : 'Every customer moment has a flow.');
    return h`<div className="pg" id="pg-root">
      <header className="pg-head">
        <p className="pg-sentence" id="pg-sentence">${sentence}</p>
        <${Btn} kind="primary" id="pg-new" icon="plus" onClick=${function () { setLib(!showLib); }}>${showLib ? 'Hide templates' : 'New program'}<//>
      </header>
      ${msg ? h`<p className=${cx('pg-msg', 'is-' + msg.tone)} role="status">${msg.text}</p>` : null}
      <${CoverageMap} cov=${cov} onOpen=${function (id) { var el = document.getElementById('pg-prog-' + id); if (el) { el.scrollIntoView({ block: 'center' }); var b = el.querySelector('button'); if (b) b.focus(); } }} onDraft=${draftGap} />
      ${showLib ? h`<${Library} onCreate=${create} />` : null}
      <section className="pg-progs" aria-labelledby="pg-progs-title">
        <h2 className="pg-h2" id="pg-progs-title">Programs <span className="pg-count num">${progs.length}</span></h2>
        ${BK && MC.ui.BulkBar ? h`<label className="bk-showarch"><input type="checkbox" id="pg-show-archived" checked=${bshow[0]} onChange=${function (e) { bshow[1](e.target.checked); }} /> Show archived</label>
          <${MC.ui.BulkBar} kind="program" ids=${bsel.ids} onClear=${bsel.clear} />` : null}
        ${progs.length ? h`<ul className="pg-rows">${progs.map(function (c) { return h`<${ProgramRow} key=${c.id} c=${c} pick=${bsel} tags=${BK ? BK.labelsOf(w, 'campaign', c.id) : null} />`; })}</ul>`
          : h`<p className="pg-muted">None yet. Pick a template to start.</p>`}
      </section>
    </div>`;
  }

  MC.views.programs = ProgramsView;
})();
