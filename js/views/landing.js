/* Marketing Cloud - Landing pages (Content → Landing pages). MC.views.landingPages, mounted by js/views/content.js.
   One plain sentence, one primary action: an agent has drafted a page for a campaign that has none; use it, edit it, publish it.
   Links and tracking (the links table, the link check, the UTM rules) and the channels that are not connected yet sit under Details.
   All changes are catalog actions (landing/*, links/setConvention). Blocks are edited in local state and saved explicitly. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.views = MC.views || {};

  var DOT = '·', ELL = '…';
  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function LD() { return MC.landing; }
  function LK() { return MC.links; }
  function world() { return MC.store.getState(); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function dispatch(type, payload) {
    try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; }
    catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function Btn(p) { var B = MC.ui && MC.ui.Button; return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function Pill(p) { var C = MC.ui && MC.ui.StatusPill; return C ? h`<${C} tone=${p.tone}>${p.children}<//>` : h`<span>${p.children}</span>`; }
  function money(n) { return MC.fmt && MC.fmt.money ? MC.fmt.money(n) : '$' + n; }

  var memo = { sel: null, dismissed: {} };
  var NEW_BLOCK = {
    hero: function () { return { type: 'hero', headline: 'A new headline', sub: '', cta: { label: 'Shop now', href: '' } }; },
    products: function (w) { var p = ((w.catalog && w.catalog.products) || [])[0]; return { type: 'products', title: 'Featured', items: p ? [{ productId: p.id, name: p.name, price: p.price, href: '' }] : [] }; },
    offer: function () { return { type: 'offer', text: 'Say what the offer is.', code: '', ends: '' }; },
    faq: function () { return { type: 'faq', title: 'Good to know', items: [{ q: 'A question', a: 'Its answer' }] }; },
    signoff: function () { return { type: 'signoff', text: 'From the crew.' }; },
    form: function (w) { var f = MC.forms && MC.forms.forms(w).filter(function (x) { return x.status === 'live'; })[0] || (MC.forms && MC.forms.forms(w)[0]); return { type: 'form', formId: f ? f.id : '', slug: f ? f.slug : '', title: 'Get the guide' }; }   /* P8-C */
  };

  /* ---------------- the page, as a visitor sees it ---------------- */
  function safeHref(u) { return typeof u === 'string' && /^https:\/\//.test(u) ? u : undefined; }
  function PagePreview(p) {
    var pg = p.page;
    return h`<article className="lp-page" aria-label=${'Preview of ' + (pg.title || 'page')}>${pg.blocks.map(function (b) {
      if (b.type === 'hero') return h`<section key=${b.id} className="lp-p-hero"><h2>${b.headline}</h2>${b.sub ? h`<p>${b.sub}</p>` : null}
        ${b.cta && b.cta.label ? h`<span className="lp-p-btn">${b.cta.label}</span>` : null}</section>`;
      if (b.type === 'products') return h`<section key=${b.id} className="lp-p-sec">${b.title ? h`<h3>${b.title}</h3>` : null}
        <ul className="lp-p-grid">${b.items.map(function (i, k) { return h`<li key=${k}><span>${i.name}</span><span className="lp-p-price">${money(i.price)}</span></li>`; })}</ul></section>`;
      if (b.type === 'offer') return h`<section key=${b.id} className="lp-p-sec"><div className="lp-p-offer"><strong>${b.text}</strong>${b.code ? h`<span> Use code <span className="lp-p-code">${b.code}</span></span>` : null}${b.ends ? h`<span> ${b.ends}</span>` : null}</div></section>`;
      if (b.type === 'faq') return h`<section key=${b.id} className="lp-p-sec">${b.title ? h`<h3>${b.title}</h3>` : null}<dl>${b.items.map(function (i, k) { return h`<div key=${k}><dt>${i.q}</dt><dd>${i.a}</dd></div>`; })}</dl></section>`;
      if (b.type === 'form') return h`<section key=${b.id} className="lp-p-sec">${b.title ? h`<h3>${b.title}</h3>` : null}<p className="lp-p-offer">A form is shown here: ${b.slug || 'none chosen'}</p></section>`;   /* P8-C */
      return h`<section key=${b.id} className="lp-p-sec"><p className="lp-p-sign">${b.text}</p></section>`;
    })}</article>`;
  }

  /* ---------------- block editors ---------------- */
  function Field(p) {
    return h`<label className="lp-f"><span>${p.label}</span>${p.area
      ? h`<textarea className="lp-in" rows="2" value=${p.value} maxLength=${p.max} onChange=${function (e) { p.onChange(e.target.value); }}></textarea>`
      : h`<input className="lp-in" type=${p.type || 'text'} value=${p.value} maxLength=${p.max} placeholder=${p.placeholder} onChange=${function (e) { p.onChange(e.target.value); }} />`}</label>`;
  }
  function BlockEditor(p) {
    var b = p.block, LM = LD().LIMITS;
    function set(patch) { p.onChange(Object.assign({}, b, patch)); }
    function setItem(i, patch) { set({ items: b.items.map(function (x, k) { return k === i ? Object.assign({}, x, patch) : x; }) }); }
    function dropItem(i) { set({ items: b.items.filter(function (x, k) { return k !== i; }) }); }
    var body = null;
    if (b.type === 'hero') body = h`<div className="lp-fs"><${Field} label="Headline" value=${b.headline} max=${LM.headline} onChange=${function (v) { set({ headline: v }); }} />
      <${Field} label="Text under it" area=${true} value=${b.sub} max=${LM.sub} onChange=${function (v) { set({ sub: v }); }} />
      <${Field} label="Button label" value=${b.cta.label} max=${LM.cta} onChange=${function (v) { set({ cta: Object.assign({}, b.cta, { label: v }) }); }} />
      <${Field} label="Button link (https://)" value=${b.cta.href} max=${LM.href} onChange=${function (v) { set({ cta: Object.assign({}, b.cta, { href: v }) }); }} /></div>`;
    else if (b.type === 'products') {
      var all = (p.world.catalog && p.world.catalog.products) || [];
      body = h`<div className="lp-fs"><${Field} label="Title" value=${b.title} max=${LM.title} onChange=${function (v) { set({ title: v }); }} />
        <ul className="lp-items">${b.items.map(function (it, i) {
          return h`<li key=${i}><span className="lp-item-name">${it.name} ${DOT} ${money(it.price)}</span>
            <${Field} label="Link (https://)" value=${it.href} max=${LM.href} onChange=${function (v) { setItem(i, { href: v }); }} />
            <${Btn} kind="ghost" size="sm" onClick=${function () { dropItem(i); }}>Remove ${it.name}<//></li>`;
        })}</ul>
        ${b.items.length < LM.items && all.length ? h`<label className="lp-f"><span>Add a product</span><select className="lp-in" value="" onChange=${function (e) {
          var pr = all.filter(function (x) { return x.id === e.target.value; })[0]; if (!pr) return;
          var d = LK() && LK().domain(p.world);
          set({ items: b.items.concat([{ productId: pr.id, name: pr.name, price: pr.price, href: d ? 'https://' + d + '/' + LD().productSlug(pr) : '' }]) });
        }}><option value="">Choose a product${ELL}</option>${all.map(function (x) { return h`<option key=${x.id} value=${x.id}>${x.name}</option>`; })}</select></label>` : null}</div>`;
    } else if (b.type === 'offer') body = h`<div className="lp-fs"><${Field} label="Offer" value=${b.text} max=${LM.offer} onChange=${function (v) { set({ text: v }); }} />
      <${Field} label="Code (optional)" value=${b.code} max=${LM.code} onChange=${function (v) { set({ code: v }); }} />
      <${Field} label="When it ends (optional)" value=${b.ends} max=${LM.ends} onChange=${function (v) { set({ ends: v }); }} /></div>`;
    else if (b.type === 'faq') body = h`<div className="lp-fs"><${Field} label="Title" value=${b.title} max=${LM.title} onChange=${function (v) { set({ title: v }); }} />
      <ul className="lp-items">${b.items.map(function (it, i) {
        return h`<li key=${i}><${Field} label="Question" value=${it.q} max=${LM.q} onChange=${function (v) { setItem(i, { q: v }); }} />
          <${Field} label="Answer" area=${true} value=${it.a} max=${LM.a} onChange=${function (v) { setItem(i, { a: v }); }} />
          <${Btn} kind="ghost" size="sm" onClick=${function () { dropItem(i); }}>Remove question<//></li>`;
      })}</ul>
      ${b.items.length < LM.items ? h`<${Btn} size="sm" onClick=${function () { set({ items: b.items.concat([{ q: 'A question', a: 'Its answer' }]) }); }}>Add a question<//>` : null}</div>`;
    else if (b.type === 'form') {   /* P8-C */
      var fl = (MC.forms && MC.forms.forms(p.world)) || [];
      body = h`<div className="lp-fs"><${Field} label="Heading above the form" value=${b.title || ''} max=${LM.title} onChange=${function (v) { set({ title: v }); }} />
        <label className="lp-f"><span>Form to show</span><select className="lp-in" value=${b.formId || ''} onChange=${function (e) { var f = fl.filter(function (x) { return x.id === e.target.value; })[0]; set({ formId: f ? f.id : '', slug: f ? f.slug : '' }); }}><option value="">Choose a form…</option>${fl.map(function (x) { return h`<option key=${x.id} value=${x.id}>${x.name}${x.status === 'live' ? '' : ' (not live yet)'}</option>`; })}</select></label></div>`;
    } else body = h`<div className="lp-fs"><${Field} label="Sign-off" value=${b.text} max=${LM.signoff} onChange=${function (v) { set({ text: v }); }} /></div>`;
    return h`<li className="lp-block"><div className="lp-block-head"><span className="lp-block-name">${LD().BLOCK_LABEL[b.type]}</span>
      <span className="lp-block-tools"><${Btn} kind="ghost" size="sm" disabled=${p.first} onClick=${p.onUp} aria-label=${'Move ' + LD().BLOCK_LABEL[b.type] + ' up'}>Up<//>
      <${Btn} kind="ghost" size="sm" disabled=${p.last} onClick=${p.onDown} aria-label=${'Move ' + LD().BLOCK_LABEL[b.type] + ' down'}>Down<//>
      <${Btn} kind="ghost" size="sm" onClick=${p.onRemove} aria-label=${'Remove ' + LD().BLOCK_LABEL[b.type]}>Remove<//></span></div>${body}</li>`;
  }

  /* ---------------- one page: preview, edit, publish ---------------- */
  function PageEditor(p) {
    var React = R(), w = p.world, pg = p.page, LM = LD().LIMITS;
    var bs = React.useState(function () { return clone(pg.blocks); }), blocks = bs[0], setBlocks = bs[1];
    var ts = React.useState(pg.title), title = ts[0], setTitle = ts[1];
    var ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    var es = React.useState(false), editing = es[0], setEditing = es[1];
    var addS = React.useState('hero'), addType = addS[0], setAddType = addS[1];
    React.useEffect(function () { setBlocks(clone(pg.blocks)); setTitle(pg.title); setMsg(''); }, [pg.id, pg.ver]);
    var dirty = JSON.stringify(blocks) !== JSON.stringify(pg.blocks) || title.trim() !== pg.title;
    var live = LD().isPublished(pg), changed = LD().changedSincePublish(pg) || (live && dirty);
    var url = LD().publicUrl(w, pg), preview = LD().isPreviewOnly(w);
    function save() {
      var r = { ok: true };
      if (title.trim() !== pg.title) r = dispatch('landing/update', { id: pg.id, patch: { title: title } });
      if (r.ok && JSON.stringify(blocks) !== JSON.stringify(pg.blocks)) r = dispatch('landing/setBlocks', { id: pg.id, blocks: blocks });
      setMsg(r.ok ? '' : r.error); return r.ok;
    }
    function publish() {
      if (dirty && !save()) return;
      var r = dispatch('landing/publish', LD().publishPayload(world(), pg.id));
      setMsg(r.ok ? '' : r.error);
    }
    function move(i, d) { var n = blocks.slice(), j = i + d; if (j < 0 || j >= n.length) return; var t = n[i]; n[i] = n[j]; n[j] = t; setBlocks(n); }
    var camp = pg.campaignId && w.campaigns.byId[pg.campaignId];
    return h`<section className="lp-editor" aria-label=${'Page ' + pg.title}>
      <header className="lp-ed-head"><div><h3 className="lp-h3">${pg.title}</h3>${/* one agent channel */ MC.ui && MC.ui.PageAgent && MC.pageAgents ? h`<${MC.ui.PageAgent} id="landing" route="content" part="landing" object=${{ kind: 'landing', id: pg.id }} label=${'the page “' + pg.title + '”'} roleId="designer" entry="Ask about this page" intro=${function (w2) { return MC.pageAgents.intro.landing(w2, pg.id); }} />` : null}
        <p className="lp-meta">${camp ? 'For ' + camp.name : 'Not tied to a campaign'}${pg.author && String(pg.author).indexOf('agent:') === 0 ? ' ' + DOT + ' drafted by Copy Drafter' : ''}</p></div>
        <${Pill} tone=${live ? (changed ? 'warn' : 'good') : 'neutral'}>${live ? (changed ? 'Live, with unpublished changes' : 'Published') : 'Draft'}<//></header>
      <div className="lp-cols">
        <div className="lp-prev"><${PagePreview} page=${{ title: title, blocks: blocks }} /></div>
        <div className="lp-side">
          ${live ? h`<p className="lp-addr"><span className="lp-k">${preview ? 'Preview address (sample)' : 'Public address'}</span><br /><code>${url}</code></p>` : h`<p className="lp-meta">${preview ? 'Publishing a page in the sample shows it at an example address. In your own workspace it goes live at a public address.' : 'Publishing gives this page a public address.'}</p>`}
          <div className="lp-actions">
            ${!live || changed ? h`<${Btn} kind="primary" onClick=${publish}>${live ? 'Publish changes' : 'Publish page'}<//>` : null}
            ${live ? h`<${Btn} onClick=${function () { var r = dispatch('landing/unpublish', LD().unpublishPayload(world(), pg.id)); setMsg(r.ok ? '' : r.error); }}>Take down<//>` : null}
            ${MC.ui && MC.ui.PreviewButton ? h`<${MC.ui.PreviewButton} id="lp-preview-devices" kind="default" size="md" pageId=${pg.id} label="Preview on devices" />` : null}
            ${MC.ui && MC.ui.DesignButton ? h`<${MC.ui.DesignButton} id="lp-design" kind="page" pageId=${pg.id} name=${pg.title} label="Design" />` : null}
            <${Btn} kind="ghost" onClick=${function () { setEditing(!editing); }} aria-expanded=${editing ? 'true' : 'false'}>${editing ? 'Close editor' : 'Edit page'}<//>
          </div>
          ${msg ? h`<p className="lp-err" role="alert">${msg}</p>` : null}
        </div>
      </div>
      ${editing ? h`<div className="lp-edit">
        <${Field} label="Page title" value=${title} max=${LM.pageTitle} onChange=${setTitle} />
        <ol className="lp-blocks">${blocks.map(function (b, i) {
          return h`<${BlockEditor} key=${b.id} block=${b} world=${w} first=${i === 0} last=${i === blocks.length - 1}
            onChange=${function (nb) { setBlocks(blocks.map(function (x, k) { return k === i ? nb : x; })); }}
            onUp=${function () { move(i, -1); }} onDown=${function () { move(i, 1); }} onRemove=${function () { setBlocks(blocks.filter(function (x, k) { return k !== i; })); }} />`;
        })}</ol>
        <div className="lp-actions">
          <label className="lp-f lp-f-inline"><span>Add a block</span><select className="lp-in" value=${addType} onChange=${function (e) { setAddType(e.target.value); }}>${LD().BLOCK_TYPES.map(function (t) { return h`<option key=${t} value=${t}>${LD().BLOCK_LABEL[t]}</option>`; })}</select></label>
          <${Btn} size="sm" disabled=${blocks.length >= LM.blocks} onClick=${function () { setBlocks(blocks.concat([NEW_BLOCK[addType](w)])); }}>Add<//>
          <${Btn} kind="primary" disabled=${!dirty} onClick=${save}>Save changes<//>
          <${Btn} kind="ghost" disabled=${!dirty} onClick=${function () { setBlocks(clone(pg.blocks)); setTitle(pg.title); setMsg(''); }}>Discard<//>
          ${!live ? h`<${Btn} kind="ghost" onClick=${function () { var r = dispatch('landing/remove', { id: pg.id }); if (r.ok) memo.sel = null; else setMsg(r.error); }}>Delete page<//>` : null}
        </div></div>` : null}
    </section>`;
  }

  /* ---------------- the agent's draft: one decision ---------------- */
  function DraftCard(p) {
    var s = p.s, d = p.draft, msgS = R().useState(''), msg = msgS[0], setMsg = msgS[1];
    var kinds = d.blocks.map(function (b) { return LD().BLOCK_LABEL[b.type].toLowerCase(); });
    var products = d.blocks.filter(function (b) { return b.type === 'products'; }).map(function (b) { return b.items.length; })[0] || 0;
    return h`<section className="lp-draft" aria-label=${'Drafted page for ' + s.campaignName}>
      <p className="lp-draft-line"><strong>Copy Drafter</strong> wrote a page for <strong>${s.campaignName}</strong> to match its message: ${kinds.join(', ')}${products ? ' (' + products + ' products)' : ''}.</p>
      <div className="lp-prev lp-prev-sm"><${PagePreview} page=${d} /></div>
      ${d.notes.length ? h`<ul className="lp-notes">${d.notes.map(function (n, i) { return h`<li key=${i}>${n}</li>`; })}</ul>` : null}
      <div className="lp-actions"><${Btn} kind="primary" onClick=${function () {
        var r = dispatch('landing/create', { page: { title: d.title, slug: d.slug, messageId: d.messageId, campaignId: d.campaignId, blocks: d.blocks } });
        if (r.ok) { memo.sel = (r.created && r.created[0]) || null; p.onDone(); } else setMsg(r.error);
      }}>Use this draft<//><${Btn} kind="ghost" onClick=${function () { memo.dismissed[s.campaignId] = true; p.onDone(); }}>Not now<//></div>
      ${msg ? h`<p className="lp-err" role="alert">${msg}</p>` : null}
    </section>`;
  }

  /* ---------------- links and tracking ---------------- */
  function LinksPanel(p) {
    var React = R(), w = p.world, cids = w.campaigns.order.filter(function (id) { return w.campaigns.byId[id]; });
    var cs = React.useState(p.campaignId || memo.camp || cids[0] || ''), cid = cs[0], setCid = cs[1];
    var conv = LK().convention(w);
    var ds = React.useState(conv.domain || ''), dom = ds[0], setDom = ds[1];
    var ms = React.useState(''), msg = ms[0], setMsg = ms[1];
    React.useEffect(function () { setDom(conv.domain || ''); }, [conv.domain]);
    var res = cid ? LK().check(w, cid) : null;
    function rule(patch) { var r = dispatch('links/setConvention', { patch: patch }); setMsg(r.ok ? '' : r.error); }
    return h`<div className="lp-links">
      <label className="lp-f lp-f-inline"><span>Campaign</span><select className="lp-in" value=${cid} onChange=${function (e) { memo.camp = e.target.value; setCid(e.target.value); }}>
        ${cids.map(function (id) { return h`<option key=${id} value=${id}>${w.campaigns.byId[id].name}</option>`; })}</select></label>
      ${res ? h`<p className="lp-check"><${Pill} tone=${res.ok ? 'good' : 'warn'}>${res.ok ? 'Checked' : 'Needs attention'}<//> ${res.summary}${res.ok ? '' : ' ' + res.evidence}</p>` : null}
      ${res && res.rows.length ? h`<div className="lp-tw"><table className="lp-table"><caption className="lp-sr">Links in this campaign, with their tracking tags</caption>
        <thead><tr><th scope="col">Message</th><th scope="col">Goes to</th><th scope="col">Tracking tags</th><th scope="col">Check</th></tr></thead>
        <tbody>${res.rows.map(function (r) {
          return h`<tr key=${r.variantId}><th scope="row">${r.channelLabel} ${r.name}</th><td>${r.destination || 'No link'}</td>
            <td><code className="lp-utm">${r.url ? 'source=' + r.utm.source + ' medium=' + r.utm.medium + ' campaign=' + r.utm.campaign + (r.utm.content ? ' content=' + r.utm.content : '') : 'None'}</code></td>
            <td>${r.ok ? h`<${Pill} tone="good">OK<//>` : h`<${Pill} tone="warn">${r.note || 'Fix'}<//>`}</td></tr>`;
        })}</tbody></table></div>` : (res ? h`<p className="lp-meta">This campaign has no messages yet.</p>` : null)}
      <h4 className="lp-h4">Link rules</h4>
      <p className="lp-meta">Every message link is tagged the same way, so reports can tell campaigns, channels and versions apart.</p>
      <div className="lp-rules">
        <label className="lp-f"><span>Name campaigns by</span><select className="lp-in" value=${conv.campaign} onChange=${function (e) { rule({ campaign: e.target.value }); }}><option value="name">Campaign name</option><option value="id">Campaign id</option></select></label>
        <label className="lp-f"><span>Content tag</span><select className="lp-in" value=${conv.content} onChange=${function (e) { rule({ content: e.target.value }); }}><option value="variant">Version (A, B, C)</option><option value="message">Message</option><option value="none">None</option></select></label>
        <label className="lp-f"><span>Store address</span><input className="lp-in" value=${dom} placeholder=${w.meta && w.meta.real ? 'shop.example.com' : 'fernway.co (sample)'} onChange=${function (e) { setDom(e.target.value); }} /></label>
        <${Btn} size="sm" disabled=${(dom || '') === (conv.domain || '')} onClick=${function () { rule({ domain: dom }); }}>Save address<//>
      </div>
      ${msg ? h`<p className="lp-err" role="alert">${msg}</p>` : null}
    </div>`;
  }

  function ChannelsPanel() {
    var list = LK().channels(world());
    return h`<div><p className="lp-meta">Channels you can plan with. The ones marked “Connect to use” are not connected yet, so agents will not spend or send there.</p>
      <ul className="lp-ch">${list.map(function (c) {
        return h`<li key=${c.id}><span>${c.label}</span><${Pill} tone=${c.connected ? 'good' : 'neutral'}>${c.connected ? 'Connected' : 'Connect to use'}<//></li>`;
      })}</ul>
      <${Btn} size="sm" onClick=${function () { MC.nav.go('settings', 'connections'); }}>Open Connections<//></div>`;
  }

  /* ---------------- tab ---------------- */
  function LandingPages() {
    var React = R();
    var content = MC.hooks.useSelect(function (x) { return x && x.content; }), w = content ? world() : null;
    MC.hooks.useSelect(function (x) { return x && x.campaigns; });
    var ks = React.useState(0), setKick = ks[1];
    if (!w || !content) return h`<p className="lp-meta">Loading${ELL}</p>`;
    var Det = MC.ui && MC.ui.Details;
    var pages = LD().pages(w), sugg = LD().suggestions(w).filter(function (s) { return !memo.dismissed[s.campaignId]; });
    var sel = pages.filter(function (x) { return x.id === memo.sel; })[0] || pages[0] || null;
    var top = sugg[0] ? { s: sugg[0], d: LD().draftFor(w, sugg[0].messageId, sugg[0].campaignId) } : null;
    var live = pages.filter(function (x) { return x.published; }).length;
    var sentence = pages.length ? live + ' of ' + pages.length + ' page' + (pages.length === 1 ? ' is' : 's are') + ' live. A page is where a message sends people, so the link lands on something that matches it.'
      : 'A landing page is where a message sends people. Your agents draft one to match each campaign, and you decide.';
    return h`<div className="lp">
      <p className="lp-sentence" id="lp-sentence">${sentence}</p>
      ${top && top.d ? h`<${DraftCard} key=${top.s.campaignId} s=${top.s} draft=${top.d} onDone=${function () { setKick(function (k) { return k + 1; }); }} />` : null}
      ${pages.length ? h`<div className="lp-list" role="list" aria-label="Pages">${pages.map(function (x) {
        var on = sel && sel.id === x.id;
        return h`<button key=${x.id} type="button" role="listitem" className=${cx('lp-row', on && 'is-on')} aria-current=${on ? 'true' : null} onClick=${function () { memo.sel = x.id; setKick(function (k) { return k + 1; }); }}>
          <span className="lp-row-t">${x.title}</span><span className="lp-row-s">${x.published ? 'Published' : 'Draft'}</span></button>`;
      })}</div>` : (!top ? h`<p className="lp-meta">Nothing to draft right now. Every unfinished campaign already has a page.</p>` : null)}
      ${sel ? h`<${PageEditor} key=${sel.id} world=${w} page=${sel} />` : null}
      ${/* Phase 5 lane K (D8): who changed this page, with restore */ ''}
      ${sel && MC.views.History ? h`<${MC.views.History} kind="page" id=${sel.id} label="Version history" />` : null}
      ${/* P8-B: links and tracking moved to each campaign's readiness; the channel catalogue moved to Data */ ''}
      <p className="lp-meta" id="lp-moved">Link tags are checked in each campaign’s readiness. The list of channels you can connect is in <button type="button" className="ct-link" onClick=${function () { MC.nav.go('data', { tab: 'sources' }); }}>Data</button>.</p>
    </div>`;
  }

  LandingPages.select = function (id) { memo.sel = id; };   // P8-B: the Content Library opens a page by id
  MC.views.landingPages = LandingPages;
  MC.views.linksAndTracking = function LinksAndTracking(p) { var w = MC.hooks.useSelect(function (x) { return x; }); return w && w.campaigns ? h`<${LinksPanel} world=${w} campaignId=${p.campaignId} />` : null; };   // P8-B
})();
