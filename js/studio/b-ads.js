/* Marketing Cloud - the ad builders (lane B of "builders for every content type"). Registers two specs with MC.studio.builders
   (js/studio/builder.js):
     'ad-search'  Google search ad: a results page with the ad on it that steps through combinations deterministically (pinned lines stay put),
                  up to 15 headlines and 4 descriptions with pins and counters, display path, final URL, sitelinks, callouts, ad strength with reasons.
     'ad-display' Meta ad: feed, Stories and Reels frames, carousel cards (each with its headline and link), primary text with the fold,
                  headline, description, the button, and the words on the picture that you drag inside the safe area.
   Limits and lint come from MC.channels (js/core/channels.js). Uses the shared pieces b-social.js exports as MC.studio.bkit. Nothing is sent. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var React = window.React;
  if (!React || !MC.html) return;
  var h = MC.html, DOT = String.fromCharCode(183), ELL = String.fromCharCode(8230), TIMES = String.fromCharCode(215), CRUMB = String.fromCharCode(8250);
  function CH() { return MC.channels; }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function len(s) { return Array.from(str(s)).length; }
  function arr(x) { return Array.isArray(x) ? x : []; }
  function K() { return S.bkit; }
  function Icon(p) { var I = MC.ui && MC.ui.Icon; return I ? h`<${I} name=${p.name} size=${p.size || 16} />` : null; }
  function Btn(p) { var B = MC.ui && MC.ui.Button; return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function host(u) { return str(u).replace(/^https?:\/\//i, '').replace(/[\/?#].*$/, '') || 'example.com'; }
  function stop(e) { e.stopPropagation(); }
  var ROOT = 'ad';

  /* ======================= Google search ad ======================= */
  var RL = function () { return CH().LIMITS.rsa; };
  function trunc(s, n) { s = str(s).trim(); return Array.from(s).length > n ? Array.from(s).slice(0, n - 1).join('') + ELL : s; }
  function newItem(f, key, extra) { var o = Object.assign({}, f); o[key] = arr(f[key]).concat([extra]); return o; }
  function sIndex(id, pre) { var m = new RegExp('^' + pre + '(\\d+)$').exec(id || ''); return m ? +m[1] : -1; }

  // An asset shown inside the ad: the words, or an input with its live counter when it is the selected part.
  function Asset(p) {
    var sel = p.selected, over = len(p.text) > p.max, K0 = K();
    if (!sel) return h`<${K0.Part} id=${p.id} tag="span" label=${p.label + ': ' + (p.text || 'empty') + (p.pin ? '. Pinned to position ' + p.pin : '')} className=${cx('bx-as', p.cls, !str(p.text).trim() && 'is-empty')} selected=${false} onSelect=${p.onSelect}>${p.text || p.empty}${p.pin ? h`<sup className="bx-pin" aria-hidden="true">${p.pin}</sup>` : null}<//>`;
    return h`<${K0.Part} id=${p.id} tag="span" tab=${false} label=${p.label} className=${cx('bx-as', p.cls, 'is-editing')} selected=${true} onSelect=${p.onSelect}>
      <input className=${cx('bx-in', over && 'is-over')} aria-label=${p.label} aria-invalid=${over ? 'true' : 'false'} value=${str(p.text)} placeholder=${p.empty} readOnly=${!!p.readOnly} style=${{ width: Math.max(6, Math.min(p.max + 2, len(p.text) + 2)) + 'ch' }}
        ref=${function (el) { if (el && K0.focusNext) { K0.focusNext = false; el.focus(); } }} onClick=${stop} onChange=${function (e) { p.onChange(e.target.value); }} />
      <span className=${cx('bx-cnt', over && 'is-over')} role="status">${CH().adWidth(p.text)}/${p.max}</span><//>`;
  }
  function Strength(p) {
    var i = p.info, steps = ['Poor', 'Average', 'Good', 'Excellent'], at = steps.indexOf(i.strength), tone = at < 0 ? 'none' : (at <= 0 ? 'poor' : (at === 1 ? 'avg' : 'good'));
    return h`<section className="bx-strength" id=${p.reasons ? 'ch-rsa-reasons' : 'ch-rsa-strength'} aria-label="Ad strength">
      ${p.reasons ? null : h`<div className="bx-sh"><b>Ad strength: ${i.strength}</b><span className="ch-count">${i.combinations ? 'up to ' + i.combinations.toLocaleString() + ' ways to read' : ''}</span></div>`}
      ${p.reasons ? h`<p className="ch-note"><b>To raise the ad strength (${i.strength}):</b></p>` : null}
      <div hidden=${!!p.reasons} className=${cx('bx-meter', 'is-' + tone)} role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow=${at < 0 ? 0 : i.score} aria-label="Ad strength">${steps.map(function (s, k) { return h`<i key=${s} className=${k <= at ? 'on' : ''}></i>`; })}</div>
      ${p.reasons ? h`<ul className="bx-reasons">${i.reasons.slice(0, 4).map(function (r) { return h`<li key=${r.id}>${r.text}${r.add && p.onAdd ? h` <button type="button" className="ct-link" onClick=${function () { p.onAdd(r.add); }}>Add one</button>` : null}</li>`; })}</ul>` : null}
    </section>`;
  }
  function SearchFrame(p) {
    var f = p.fields || {}, sel = p.selectedId, world = MC.hooks.useSelect(function (x) { return x; }), role = K().useRole(), L = RL(), ri = CH().rsaInfo(f), dev = p.platform === 'mobile' ? 'mobile' : 'desktop';
    var ks = React.useState(0), k = ks[0], setK = ks[1], N = Math.max(1, ri.combinations || 1), hs = arr(f.headlines), ds = arr(f.descriptions);
    var combo = CH().rsaCombo(f, k), brand = CH().brandName(world), lastSel = React.useRef(null);
    var hi = sIndex(sel, 'h'), di = sIndex(sel, 'd');
    // selecting a headline or description that this combination does not show steps to one that does (still deterministic)
    React.useEffect(function () {
      if (lastSel.current === sel) return; lastSel.current = sel;
      if (!combo || (hi < 0 && di < 0)) return;
      var has = function (c) { return c && (hi >= 0 ? c.picks.some(function (x) { return x.index === hi; }) : c.descs.some(function (x) { return x.index === di; })); };
      if (has(combo)) return;
      for (var j = 0; j < Math.min(N, 120); j++) { if (has(CH().rsaCombo(f, j))) { setK(j); return; } }
    }, [sel]);
    function setH(i, v) { p.onEditText('h' + i, v); }
    function setD(i, v) { p.onEditText('d' + i, v); }
    var shownH = combo ? combo.picks : [], shownD = combo ? combo.descs : [];
    var editing = (hi >= 0 && hs[hi] && !shownH.some(function (x) { return x.index === hi; })) || (di >= 0 && ds[di] && !shownD.some(function (x) { return x.index === di; }));
    var url = host(f.finalUrl), pathBits = [f.path1, f.path2].filter(function (x) { return str(x).trim(); });
    var sl = arr(f.sitelinks).map(function (x, i) { return { x: x, i: i }; }).filter(function (r) { return str(r.x.text).trim() || sel === 's' + r.i; }).slice(0, dev === 'mobile' ? 4 : 6);
    var co = arr(f.callouts).map(function (x, i) { return { x: x, i: i }; }).filter(function (r) { return str(r.x.text).trim() || sel === 'c' + r.i; }).slice(0, 4);
    var KP = K().Part;
    return h`<div className=${cx('bx-frame', 'bx-search', 'is-' + dev, p.dark && 'is-dark')} onClick=${function () { p.onSelect(ROOT); }}>
      <div className="bx-serp">
        <div className="bx-sbar" aria-hidden="true"><span className="bx-g">G</span><span className="bx-sin">${pathBits.length ? pathBits.join(' ') : brand.toLowerCase()}</span><${Icon} name="search" size=${16} /></div>
        <article className="bx-ad" aria-label="Google search ad, simulated">
          <p className="bx-ad-url"><span className="bx-fav" aria-hidden="true">${K().initial(brand)}</span>
            <span className="bx-ad-site"><b>${brand}</b>
              <small><b>Sponsored</b> ${DOT} <${KP} id="url" tag="span" label=${'Final URL: ' + (f.finalUrl || 'none yet')} className="bx-u" selected=${sel === 'url'} onSelect=${p.onSelect}>${url}<//>${pathBits.length || sel === 'path' ? h`<${KP} id="path" tag="span" label="Display path" className="bx-u" selected=${sel === 'path'} onSelect=${p.onSelect}>${sel === 'path'
                ? h` ${CRUMB} <input className="bx-in bx-path" aria-label="Path 1" value=${str(f.path1)} placeholder="path" style=${{ width: '9ch' }} ref=${function (el) { if (el && K().focusNext) { K().focusNext = false; el.focus(); } }} onClick=${stop} onChange=${function (e) { p.onEditText('path1', e.target.value); }} /> ${CRUMB} <input className="bx-in bx-path" aria-label="Path 2" value=${str(f.path2)} placeholder="path" style=${{ width: '9ch' }} onClick=${stop} onChange=${function (e) { p.onEditText('path2', e.target.value); }} />`
                : pathBits.map(function (b, j) { return h` ${CRUMB} ${b}`; })}<//>` : h`<${KP} id="path" tag="span" label="Display path: add one" className="bx-u is-empty" selected=${false} onSelect=${p.onSelect}> ${CRUMB} path<//>`}</small></span></p>
          ${combo ? h`<h3 className="bx-ad-h" id="bx-ad-h">${shownH.map(function (x, j) {
            return h`<span key=${x.index + '-' + j}>${j ? h`<span className="bx-sep" aria-hidden="true"> | </span>` : null}<${Asset} id=${'h' + x.index} label=${'Headline ' + (x.index + 1)} text=${x.text} pin=${x.pin} max=${L.headlineLen} selected=${sel === 'h' + x.index} readOnly=${!role.edit || false} empty="Headline" onSelect=${p.onSelect} onChange=${function (v) { setH(x.index, v); }} />
              </span>`; })}</h3>
            <p className="bx-ad-d" id="bx-ad-d">${shownD.map(function (x, j) {
              return h`<span key=${x.index + '-' + j}>${j ? ' ' : null}<${Asset} id=${'d' + x.index} label=${'Description ' + (x.index + 1)} text=${x.text} pin=${x.pin} max=${L.descriptionLen} selected=${sel === 'd' + x.index} empty="Description" onSelect=${p.onSelect} onChange=${function (v) { setD(x.index, v); }} /></span>`; })}</p>`
            : h`<p className="bx-ad-empty">Add at least ${L.headlineMin} headlines and ${L.descriptionMin} descriptions and the ad appears here, the way Google can show it.</p>`}
          ${sl.length ? h`<ul className="bx-sls" aria-label="Sitelinks">${sl.map(function (r) {
            return h`<li key=${r.i}><${KP} id=${'s' + r.i} tag="div" label=${'Sitelink ' + (r.i + 1) + ': ' + (r.x.text || 'empty')} className="bx-sl" selected=${sel === 's' + r.i} onSelect=${p.onSelect}><b>${r.x.text || 'Sitelink'}</b>${dev === 'desktop' && (r.x.d1 || r.x.d2) ? h`<small>${[r.x.d1, r.x.d2].filter(Boolean).join(' ')}</small>` : null}<//></li>`; })}</ul>` : null}
          ${co.length ? h`<p className="bx-cos" aria-label="Callouts">${co.map(function (r, j) { return h`<span key=${r.i}>${j ? ' ' + DOT + ' ' : ''}<${KP} id=${'c' + r.i} tag="span" label=${'Callout ' + (r.i + 1) + ': ' + (r.x.text || 'empty')} className="bx-co" selected=${sel === 'c' + r.i} onSelect=${p.onSelect}>${r.x.text || 'Callout'}<//></span>`; })}</p>` : null}
        </article>
        <div className="bx-org" aria-hidden="true"><i></i><i></i><i className="is-s"></i><br /><i></i><i></i><i className="is-s"></i></div>
      </div>
      ${editing ? h`<p className="bx-editline" role="status">${hi >= 0 ? 'Headline ' + (hi + 1) : 'Description ' + (di + 1)}, not in this combination: <input className="st-in" aria-label=${hi >= 0 ? 'Headline ' + (hi + 1) : 'Description ' + (di + 1)} value=${hi >= 0 ? str(hs[hi].text) : str(ds[di].text)} onClick=${stop} onChange=${function (e) { if (hi >= 0) setH(hi, e.target.value); else setD(di, e.target.value); }} /></p>` : null}
      <div className="bx-combo" onClick=${stop}>
        <${Btn} size="sm" kind="secondary" id="bx-next-combo" disabled=${!combo || N < 2} onClick=${function () { setK((k + 1) % N); }}>Show next combination<//>
        <span className="ch-count" id="bx-combo-n" role="status">${combo ? 'Combination ' + ((k % N) + 1) + ' of ' + N.toLocaleString() : 'No combinations yet'}</span>
        <span className="ch-count">${ri.pinnedH + ri.pinnedD ? DOT + ' pinned lines stay where you put them' : ''}</span>
      </div>
      <div onClick=${stop}><${Strength} info=${ri} /></div>
      <p className="bx-foot">A simulated results page: Google picks the combination for each search, so these are examples. Nothing runs from here.</p>
    </div>`;
  }

  function AssetRows(p) {
    var list = p.list, L = RL(), role = K().useRole(), id0 = p.kind === 'headlines' ? 'h' : 'd', selI = sIndex(p.selectedId, id0);
    function upd(i, patch) { p.onChange(list.map(function (x, k) { return k === i ? Object.assign({}, x, patch) : x; })); }
    var textRo = p.lock !== 'editable' && !role.brand;
    return h`<div className="ch-field is-wide" id=${'ch-' + p.kind}><div className="ch-field-h"><span>${p.title}</span><${K().Counter} id=${'ch-' + p.kind + '-count'} over=${list.length > p.max}>${list.filter(function (x) { return str(x.text).trim(); }).length}/${p.max}<//></div>
      ${p.lock !== 'editable' ? h`<p className="ch-note">${K().lockNote(p.lock)}</p>` : null}
      ${list.map(function (a, i) {
        var w = CH().adWidth(a.text), bad = w > p.len;
        return h`<div className=${cx('ch-row ch-asset', i === selI && 'is-cur')} key=${i}>
          <input id=${'ch-' + p.kind + '-' + i} aria-label=${p.single + ' ' + (i + 1)} aria-invalid=${bad ? 'true' : 'false'} className=${cx('st-in', bad && 'is-bad')} value=${a.text} readOnly=${textRo} onChange=${function (e) { upd(i, { text: e.target.value }); }} />
          <span className=${cx('ch-count', bad && 'is-over')} id=${'ch-' + p.kind + '-len-' + i}>${w}/${p.len}</span>
          <select aria-label=${p.single + ' ' + (i + 1) + ' pin'} className="st-in ch-pin" value=${a.pin || 0} onChange=${function (e) { upd(i, { pin: +e.target.value }); }}><option value="0">Anywhere</option>${p.pins.map(function (n) { return h`<option key=${n} value=${n}>Position ${n}</option>`; })}</select>
          <button type="button" className="ch-x" aria-label=${'Remove ' + p.single.toLowerCase() + ' ' + (i + 1)} disabled=${textRo} onClick=${function () { p.onChange(list.filter(function (x, k) { return k !== i; })); }}>${TIMES}</button></div>`; })}
      ${list.length < p.max && !textRo ? h`<button type="button" className="ct-link" id=${'ch-' + p.kind + '-add'} onClick=${function () { p.onChange(list.concat([{ text: '', pin: 0 }])); }}>Add ${p.single.toLowerCase()}</button>` : null}</div>`;
  }
  // keywords: one a line; "phrase" and [exact] markers say how each matches, anything else is broad
  var KW_MAX = 20, KW_LEN = 80;
  function kwList(text) {
    return str(text).split('\n').map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
      var m = /^\[(.*)\]$/.exec(l), q = /^"(.*)"$/.exec(l);
      return m ? { text: m[1].trim(), match: 'exact' } : (q ? { text: q[1].trim(), match: 'phrase' } : { text: l, match: 'broad' });
    }).filter(function (k) { return k.text; });
  }
  function SearchInspector(p) {
    var f = p.fields || {}, set = p.set, id = p.selectedId, L = RL(), ri = CH().rsaInfo(f), world = p.world;
    var hi = sIndex(id, 'h'), di = sIndex(id, 'd'), si = sIndex(id, 's'), ci = sIndex(id, 'c');
    var lh = CH().lockOf(world, 'ad-search', 'headlines'), ld = CH().lockOf(world, 'ad-search', 'descriptions');
    if (hi >= 0 || di >= 0) {
      var isH = hi >= 0, pins = isH ? [1, 2, 3] : [1, 2];
      return h`<div className="ch-form bx-insp" data-part=${id}>
        <p className="ch-note">${isH ? 'Up to ' + L.headlineLen + ' characters. Pin a headline only when it must always show, such as the brand name.' : 'Up to ' + L.descriptionLen + ' characters. Google shows one or two.'}</p>
        ${isH ? h`<${AssetRows} kind="headlines" title="Headlines" single="Headline" list=${arr(f.headlines)} max=${L.headlines} len=${L.headlineLen} pins=${pins} lock=${lh} selectedId=${id} onChange=${function (v) { set({ headlines: v }); }} />`
          : h`<${AssetRows} kind="descriptions" title="Descriptions" single="Description" list=${arr(f.descriptions)} max=${L.descriptions} len=${L.descriptionLen} pins=${pins} lock=${ld} selectedId=${id} onChange=${function (v) { set({ descriptions: v }); }} />`}
      </div>`;
    }
    if (id === 'path' || id === 'url') {
      return h`<div className="ch-form bx-insp" data-part=${id}>
        <${K().Field} id="ch-rsa-url" label="Final URL" wide=${true} note="The page people land on. Always https."><input id="ch-rsa-url" className="st-in" value=${f.finalUrl} placeholder="https://" onChange=${function (e) { set({ finalUrl: e.target.value }); }} /><//>
        <${K().Field} id="ch-rsa-p1" label="Path 1" count=${h`<${K().Counter} over=${CH().adWidth(f.path1) > L.pathLen}>${CH().adWidth(f.path1)}/${L.pathLen}<//>`}><input id="ch-rsa-p1" className="st-in" value=${f.path1} onChange=${function (e) { set({ path1: e.target.value }); }} /><//>
        <${K().Field} id="ch-rsa-p2" label="Path 2" count=${h`<${K().Counter} over=${CH().adWidth(f.path2) > L.pathLen}>${CH().adWidth(f.path2)}/${L.pathLen}<//>`}><input id="ch-rsa-p2" className="st-in" value=${f.path2} onChange=${function (e) { set({ path2: e.target.value }); }} /><//>
        <p className="ch-note">The path is only for show. It does not change where the ad goes.</p>
      </div>`;
    }
    if (si >= 0) {
      var s = arr(f.sitelinks)[si] || {}, setS = function (patch) { set({ sitelinks: arr(f.sitelinks).map(function (x, k) { return k === si ? Object.assign({}, x, patch) : x; }) }); };
      var fld = function (k, label, max, ph) { return h`<${K().Field} id=${'ch-rsa-sl-' + k} label=${label} count=${h`<${K().Counter} over=${CH().adWidth(s[k]) > max}>${CH().adWidth(s[k])}/${max}<//>`}><input id=${'ch-rsa-sl-' + k} className="st-in" value=${str(s[k])} placeholder=${ph || ''} onChange=${function (e) { var o = {}; o[k] = e.target.value; setS(o); }} /><//>`; };
      return h`<div className="ch-form bx-insp" data-part=${id}>
        ${fld('text', 'Link text', L.sitelinkText)}${fld('d1', 'Description line 1', L.sitelinkDesc)}${fld('d2', 'Description line 2', L.sitelinkDesc)}
        <${K().Field} id="ch-rsa-sl-url" label="Link to" wide=${true}><input id="ch-rsa-sl-url" className="st-in" value=${str(s.url)} placeholder="https://" onChange=${function (e) { setS({ url: e.target.value }); }} /><//>
        <p className="ch-note">Sitelinks show on desktop with both lines. On a phone only the link text shows.</p>
      </div>`;
    }
    if (ci >= 0) {
      var cl = arr(f.callouts);
      return h`<div className="ch-form bx-insp" data-part=${id}>
        <p className="ch-note">Short extras under the ad, such as free returns. Up to ${L.calloutLen} characters each. Four show.</p>
        ${cl.map(function (c, k) { var w = CH().adWidth(c.text), bad = w > L.calloutLen; return h`<div key=${k} className=${cx('ch-row ch-asset', k === ci && 'is-cur')}><input id=${'ch-rsa-co-' + k} aria-label=${'Callout ' + (k + 1)} className=${cx('st-in', bad && 'is-bad')} value=${str(c.text)} onChange=${function (e) { set({ callouts: cl.map(function (x, j) { return j === k ? { text: e.target.value } : x; }) }); }} /><span className=${cx('ch-count', bad && 'is-over')}>${w}/${L.calloutLen}</span><button type="button" className="ch-x" aria-label=${'Remove callout ' + (k + 1)} onClick=${function () { set({ callouts: cl.filter(function (x, j) { return j !== k; }) }); }}>${TIMES}</button></div>`; })}
      </div>`;
    }
    if (id === 'kw') {
      var kws = kwList(f.keywords);
      return h`<div className="ch-form bx-insp" data-part=${id}>
        <${K().Field} id="ch-rsa-kw" label="Keywords" wide=${true} count=${h`<${K().Counter} over=${kws.length > KW_MAX}>${kws.length}/${KW_MAX}<//>`} note="The searches this ad is for, one a line. Put a phrase in quotes and an exact match in square brackets.">
          <textarea id="ch-rsa-kw" className="st-in ch-ta" rows="6" value=${str(f.keywords)} placeholder=${'winter jackets\n"rain jacket"\n[waterproof shell]'} onChange=${function (e) { set({ keywords: e.target.value }); }}></textarea><//>
        ${kws.length ? h`<ul className="ch-kw-l" id="ch-rsa-kw-list" aria-label="How each keyword matches">${kws.map(function (k, i) { return h`<li key=${i}><span>${k.text}</span> <small>${k.match}${k.text.length > KW_LEN ? ', too long' : ''}</small></li>`; })}</ul>` : null}
        ${kws.length && !kws.some(function (k) { return arr(f.headlines).some(function (x) { return str(x.text).toLowerCase().indexOf(k.text.toLowerCase().split(/\s+/)[0]) >= 0; }); }) ? h`<p className="ch-note" id="ch-rsa-kw-note">None of your headlines uses a word from these keywords. Ads that echo the search tend to be shown more.</p>` : null}
      </div>`;
    }
    // nothing selected: the ad as a whole
    return h`<div className="ch-form bx-insp" data-part="ad">
      <${Strength} info=${ri} reasons=${true} onAdd=${function (what) { set(addFor(f, what)); }} />
      <p className="ch-note">Select a headline, a description, the address line, a sitelink or a callout in the ad to edit it. Pin only what must always appear.</p>
    </div>`;
  }
  function addFor(f, what) {
    if (what === 'headline') return { headlines: arr(f.headlines).concat([{ text: '', pin: 0 }]) };
    if (what === 'description') return { descriptions: arr(f.descriptions).concat([{ text: '', pin: 0 }]) };
    if (what === 'sitelink') return { sitelinks: arr(f.sitelinks).concat([{ text: '', d1: '', d2: '', url: '' }]) };
    return { callouts: arr(f.callouts).concat([{ text: '' }]) };
  }
  var SEARCH = {
    kind: 'ad-search', label: 'Search ad', noun: 'ad', defaultSelected: 'h0', platformLabel: 'Device',
    fieldPart: function (field) { return { headlines: 'h0', descriptions: 'd0', path1: 'url', path2: 'url', finalUrl: 'url', sitelinks: 's0', callouts: 'c0' }[field] || null; },
    fieldLabels: { headlines: 'headlines', descriptions: 'descriptions', path1: 'path 1', path2: 'path 2', finalUrl: 'final URL', sitelinks: 'sitelinks', callouts: 'callouts' },
    companion: { name: 'search ad', role: 'copy' },
    askHint: 'Describe the offer and the agent drafts the headlines and descriptions: “winter jackets, 20% off this weekend”…',
    platforms: [{ id: 'desktop', label: 'Desktop' }, { id: 'mobile', label: 'Mobile' }], defaultPlatform: 'desktop',
    structure: function (f) {
      var L = RL(), out = [{ id: ROOT, label: 'Search ad', icon: 'ads', removable: false, movable: false }];
      arr(f.headlines).forEach(function (x, i) { out.push({ id: 'h' + i, label: 'Headline ' + (i + 1) + (x.pin ? ' (pin ' + x.pin + ')' : '') + (str(x.text).trim() ? ': ' + trunc(x.text, 22) : ': empty'), icon: 'edit', removable: true, movable: true }); });
      arr(f.descriptions).forEach(function (x, i) { out.push({ id: 'd' + i, label: 'Description ' + (i + 1) + (x.pin ? ' (pin ' + x.pin + ')' : '') + (str(x.text).trim() ? ': ' + trunc(x.text, 20) : ': empty'), icon: 'edit', removable: true, movable: true }); });
      out.push({ id: 'url', label: 'Address and path', icon: 'external', removable: false, movable: false });
      out.push({ id: 'kw', label: 'Keywords' + (kwList(f.keywords).length ? ' (' + kwList(f.keywords).length + ')' : ''), icon: 'target', removable: false, movable: false });
      arr(f.sitelinks).forEach(function (x, i) { out.push({ id: 's' + i, label: 'Sitelink ' + (i + 1) + (str(x.text).trim() ? ': ' + trunc(x.text, 18) : ': empty'), icon: 'external', removable: true, movable: true }); });
      arr(f.callouts).forEach(function (x, i) { out.push({ id: 'c' + i, label: 'Callout ' + (i + 1) + (str(x.text).trim() ? ': ' + trunc(x.text, 18) : ': empty'), icon: 'check', removable: true, movable: true }); });
      return out;
    },
    palette: function (f) {
      var L = RL(), nh = arr(f.headlines).length, nd = arr(f.descriptions).length, ns = arr(f.sitelinks).length, nc = arr(f.callouts).length;
      return [
        { id: 'headline', label: 'Headline', icon: 'edit', note: nh + ' of ' + L.headlines, disabled: nh >= L.headlines ? 'A search ad holds at most ' + L.headlines + ' headlines.' : '', add: function (x) { return Object.assign({}, x, addFor(x, 'headline')); } },
        { id: 'description', label: 'Description', icon: 'edit', note: nd + ' of ' + L.descriptions, disabled: nd >= L.descriptions ? 'A search ad holds at most ' + L.descriptions + ' descriptions.' : '', add: function (x) { return Object.assign({}, x, addFor(x, 'description')); } },
        { id: 'sitelink', label: 'Sitelink', icon: 'external', note: ns + ' of ' + L.sitelinks, disabled: ns >= L.sitelinks ? 'A search ad holds at most ' + L.sitelinks + ' sitelinks.' : '', add: function (x) { return Object.assign({}, x, addFor(x, 'sitelink')); } },
        { id: 'callout', label: 'Callout', icon: 'check', note: nc + ' of ' + L.callouts, disabled: nc >= L.callouts ? 'A search ad holds at most ' + L.callouts + ' callouts.' : '', add: function (x) { return Object.assign({}, x, addFor(x, 'callout')); } }
      ];
    },
    move: function (f, id, dir) {
      var key = { h: 'headlines', d: 'descriptions', s: 'sitelinks', c: 'callouts' }[(id || '').charAt(0)], i = sIndex(id, (id || '').charAt(0));
      if (!key || i < 0) return f;
      var list = arr(f[key]).slice(), j = i + (dir < 0 ? -1 : 1);
      if (j < 0 || j >= list.length) return f;
      var t = list[i]; list[i] = list[j]; list[j] = t;
      var o = Object.assign({}, f); o[key] = list; return o;
    },
    remove: function (f, id) {
      var key = { h: 'headlines', d: 'descriptions', s: 'sitelinks', c: 'callouts' }[(id || '').charAt(0)], i = sIndex(id, (id || '').charAt(0));
      if (!key || i < 0) return f;
      var o = Object.assign({}, f); o[key] = arr(f[key]).filter(function (x, j) { return j !== i; }); return o;
    },
    setText: function (f, id, text) {
      var o = Object.assign({}, f), i;
      if ((i = sIndex(id, 'h')) >= 0) o.headlines = arr(f.headlines).map(function (x, j) { return j === i ? Object.assign({}, x, { text: text }) : x; });
      else if ((i = sIndex(id, 'd')) >= 0) o.descriptions = arr(f.descriptions).map(function (x, j) { return j === i ? Object.assign({}, x, { text: text }) : x; });
      else if (id === 'path1') o.path1 = text;
      else if (id === 'path2') o.path2 = text;
      return o;
    },
    Frame: SearchFrame, Inspector: SearchInspector
  };

  /* ======================= Meta display ad ======================= */
  var PLACES = [{ id: 'feed', label: 'Feed' }, { id: 'story', label: 'Story' }, { id: 'reels', label: 'Reels' }];
  function place(f) { return f && (f.placement === 'story' || f.placement === 'reels') ? f.placement : 'feed'; }
  function mcards(f) { var c = arr(f.cards).filter(function (x) { return x && typeof x === 'object'; }); return c.length >= 2 ? c : null; }
  function mpics(f) { var c = mcards(f); return c || (str(f.imageId) ? [{ imageId: str(f.imageId), headline: str(f.headline), description: str(f.description), url: str(f.url) }] : []); }
  function putMCards(f, cards) {
    var o = {};
    if (cards.length >= 2) { o.cards = cards; o.imageId = cards[0].imageId; }
    else { o.cards = []; o.imageId = cards.length ? cards[0].imageId : ''; }
    return Object.assign({}, f, o);
  }
  function setPlacement(f, id) {
    var tall = id !== 'feed', o = { placement: id };
    o.ratio = tall ? '9:16' : (f.ratio === '9:16' ? '4:5' : f.ratio);
    return o;
  }
  function overlayOn(f) { var o = f.overlay || {}; return !!(str(o.text).trim() || f.overlayOn); }
  var GL = function () { return K().GL; };

  // The words on the picture: drag the band up and down (the safe areas shade where Stories and Reels cover), or use the arrow keys.
  function Overlay(p) {
    var f = p.f, o = f.overlay || { text: '', y0: 14, y1: 40 }, st = React.useState(null), drag = st[0], setDrag = st[1], ref = React.useRef(null), K0 = K();
    var y0 = drag ? drag.y0 : (+o.y0 || 0), y1 = drag ? drag.y1 : (+o.y1 || 0), mi = CH().metaInfo(Object.assign({}, f, { overlay: Object.assign({}, o, { y0: y0, y1: y1 }) }));
    var sel = p.selected;
    function put(a, b) { p.put({ overlay: Object.assign({}, o, { y0: Math.round(a), y1: Math.round(b) }) }); }
    function start(e, mode) {
      if (!p.role.edit) return;
      e.stopPropagation(); K0.focusNext = false; p.onSelect('overlay');
      var box = ref.current && ref.current.parentNode.getBoundingClientRect(); if (!box || !box.height) return;
      var s = { y: e.clientY, y0: +o.y0 || 0, y1: +o.y1 || 0, mode: mode, hgt: box.height, moved: false };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch (x) { /* synthetic pointer */ }
      p.dragRef.current = s; setDrag({ y0: s.y0, y1: s.y1 });
    }
    function mv(e) {
      var s = p.dragRef.current; if (!s) return;
      var d = (e.clientY - s.y) / s.hgt * 100, a = s.y0, b = s.y1, hh = s.y1 - s.y0;
      if (Math.abs(e.clientY - s.y) > 2) s.moved = true;
      if (s.mode === 'move') { a = Math.max(0, Math.min(100 - hh, s.y0 + d)); b = a + hh; }
      else if (s.mode === 'top') { a = Math.max(0, Math.min(s.y1 - 6, s.y0 + d)); }
      else { b = Math.min(100, Math.max(s.y0 + 6, s.y1 + d)); }
      s.cur = { y0: a, y1: b }; setDrag({ y0: a, y1: b });
    }
    function end() { var s = p.dragRef.current; p.dragRef.current = null; if (s && s.moved && s.cur) put(s.cur.y0, s.cur.y1); setDrag(null); }
    function key(e) {
      if (e.target !== e.currentTarget || !p.role.edit) return;
      var step = e.altKey ? 0 : 1; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); K0.focusNext = true; p.onSelect('overlay'); return; }
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      if (e.altKey) return;   // Alt+Arrow belongs to the Structure list
      e.preventDefault(); e.stopPropagation();
      var dir = e.key === 'ArrowUp' ? -1 : 1, n = e.shiftKey ? 5 : 1, hh = y1 - y0;
      if (e.ctrlKey || e.metaKey) { put(y0, Math.min(100, Math.max(y0 + 6, y1 + dir * n))); }
      else { var a = Math.max(0, Math.min(100 - hh, y0 + dir * n)); put(a, a + hh); }
    }
    return h`<div className=${cx('bx-ov', sel && 'is-sel', mi.unsafe && 'is-bad', drag && 'is-drag')} ref=${ref} data-bid="overlay" role="slider" tabIndex="0" aria-label=${'Words on the picture. Arrow keys move them; Control and arrows resize. Starts ' + Math.round(y0) + ' percent from the top.'}
      aria-valuemin="0" aria-valuemax="100" aria-valuenow=${Math.round(y0)} aria-valuetext=${Math.round(y0) + '% to ' + Math.round(y1) + '% from the top'} style=${{ top: y0 + '%', height: Math.max(6, y1 - y0) + '%' }}
      onPointerDown=${function (e) { start(e, 'move'); }} onPointerMove=${mv} onPointerUp=${end} onPointerCancel=${end} onKeyDown=${key} onClick=${function (e) { e.stopPropagation(); p.onSelect('overlay'); }}>
      <span className="bx-ov-h is-top" aria-hidden="true" onPointerDown=${function (e) { start(e, 'top'); }}></span>
      ${sel && p.role.edit ? h`<input className="bx-ov-in" aria-label="Words on the picture" value=${str(o.text)} placeholder="Words on the picture" onPointerDown=${stop} onClick=${stop} onChange=${function (e) { p.edit('overlay', e.target.value); }} />` : h`<span className="bx-ov-t">${o.text || 'Words on the picture'}</span>`}
      <span className="bx-ov-h is-bot" aria-hidden="true" onPointerDown=${function (e) { start(e, 'bot'); }}></span></div>`;
  }
  function Zones(p) {
    var mi = CH().metaInfo(p.f), S0 = mi.safe;
    if (!p.show || !mi.tall) return null;
    return h`<span className="ch-safe is-top" style=${{ height: S0.top + '%' }} aria-hidden="true"></span><span className="ch-safe is-bottom" style=${{ height: S0.bottom + '%' }} aria-hidden="true"></span>`;
  }
  function Pic(p) {
    var f = p.f, c = p.card, ratio = CH().RATIO[f.ratio] || 0.8;
    return h`<${K().Part} id=${p.id} label=${p.label} className=${cx('bx-media', p.cls)} style=${{ aspectRatio: String(ratio) }} selected=${p.selected} onSelect=${p.onSelect}><${K().Scene} imageId=${c ? c.imageId : ''} title=${p.label} />${p.children}<//>`;
  }
  function CtaBtn(p) { return h`<${K().Part} id="cta" tag="span" label=${'Button: ' + (p.f.cta || 'none')} className="bx-cta" selected=${p.selected} onSelect=${p.onSelect}>${p.f.cta || 'Shop now'}<//>`; }
  function Primary(p) {
    var f = p.f, mi = CH().metaInfo(f), sel = p.selected, lk = CH().lockOf(p.world, 'ad-display', 'primaryText'), ro = lk !== 'editable' && !p.role.brand, K0 = K(), txt = str(f.primaryText);
    var cut = len(txt) > mi.primaryShown;
    return h`<div className="bx-prim"><${K0.Part} id="primary" tab=${!sel} label=${'Primary text. ' + mi.primary + ' characters.'} className=${cx('bx-cap', !txt.trim() && 'is-empty')} selected=${sel} onSelect=${p.onSelect}>
      ${sel ? h`<${K0.HlText} id="bx-primary-text" label="Primary text" ghostBid="primary" value=${txt} fold=${mi.primaryShown} readOnly=${ro} placeholder="Primary text" onChange=${function (v) { p.edit('primary', v); }} />`
        : (cut ? [Array.from(txt).slice(0, mi.primaryShown).join(''), h`<span key="m" className="bx-more"> ${ELL} See more</span>`] : (txt || 'Primary text'))}<//>
      ${sel ? h`<p className="bx-live" role="status"><span id="bx-primary-count" className=${cx('ch-count', cut && 'is-warn')}>${mi.primary} ${DOT} first ${mi.primaryShown} show</span></p>` : null}</div>`;
  }
  function FeedFrame(p) {
    var f = p.f, pics = mpics(f), car = mcards(f), sel = p.selectedId, G = GL(), mk = function (d) { return h`<${K().Glyph} d=${d} size=${16} />`; }, dom = host(f.url || '');
    var stripRef = React.useRef(null);
    React.useEffect(function () { var el = stripRef.current && /^card-\d+$/.test(sel || '') ? stripRef.current.querySelector('[data-bid="' + sel + '"]') : null; if (el && el.scrollIntoView) { try { el.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { /* older engines */ } } }, [sel]);
    var ovBox = function (children) { return children; };
    return h`<article className="bx-post bx-mf" aria-label="Facebook and Instagram feed ad, simulated">
      <header className="bx-hd"><span className="bx-av" aria-hidden="true">${K().initial(p.brand)}</span><span className="bx-who2"><b>${p.brand}</b><small>Sponsored ${DOT} ${mk(G.globe)}</small></span><span className="bx-sp"></span>${mk(G.more)}</header>
      <${Primary} ...${p} selected=${sel === 'primary'} />
      ${car ? h`<div className="bx-carousel"><div className="bx-strip" ref=${stripRef} role="group" aria-label=${'Carousel of ' + car.length + ' cards'}>${car.map(function (c, i) {
        return h`<div key=${i} className="bx-ccard"><${Pic} f=${f} card=${c} id=${'card-' + i} label=${'Card ' + (i + 1) + ' of ' + car.length} selected=${sel === 'card-' + i} onSelect=${p.onSelect}><span className="bx-n" aria-hidden="true">${i + 1}/${car.length}</span><//>
          <div className="bx-cbar"><span><b>${c.headline || 'Card headline'}</b><small>${c.description || dom}</small></span></div></div>`; })}</div></div>
        <div className="bx-lbar is-car"><span className="bx-dom">${dom}</span><${CtaBtn} f=${f} selected=${sel === 'cta'} onSelect=${p.onSelect} /></div>`
      : h`<${Pic} f=${f} card=${pics[0]} id=${'card-0'} label=${pics.length ? 'Picture' : 'Picture: none yet'} selected=${sel === 'card-0'} onSelect=${p.onSelect}>
          ${overlayOn(f) ? h`<${Overlay} ...${p} selected=${sel === 'overlay'} />` : null}<//>
        <div className="bx-lbar"><span className="bx-lt"><small className="bx-dom">${dom}</small>
          <${K().Part} id="headline" tab=${sel !== 'headline'} label=${'Headline. ' + len(f.headline) + ' characters.'} className=${cx('bx-hl2', !str(f.headline).trim() && 'is-empty')} selected=${sel === 'headline'} onSelect=${p.onSelect}>
            ${sel === 'headline' ? h`<input className="bx-in" aria-label="Headline" value=${str(f.headline)} placeholder="Headline" ref=${function (el) { if (el && K().focusNext) { K().focusNext = false; el.focus(); } }} onClick=${stop} onChange=${function (e) { p.edit('headline', e.target.value); }} /><span className=${cx('bx-cnt', len(f.headline) > CH().LIMITS.meta.headline && 'is-over')} role="status">${len(f.headline)}/${CH().LIMITS.meta.headline}</span>` : (f.headline || 'Headline')}<//>
          <${K().Part} id="description" tab=${sel !== 'description'} label="Description" className=${cx('bx-ds', !str(f.description).trim() && 'is-empty')} selected=${sel === 'description'} onSelect=${p.onSelect}>
            ${sel === 'description' ? h`<input className="bx-in" aria-label="Description" value=${str(f.description)} placeholder="Description" ref=${function (el) { if (el && K().focusNext) { K().focusNext = false; el.focus(); } }} onClick=${stop} onChange=${function (e) { p.edit('description', e.target.value); }} /><span className=${cx('bx-cnt', len(f.description) > CH().LIMITS.meta.description && 'is-over')} role="status">${len(f.description)}/${CH().LIMITS.meta.description}</span>` : (f.description || 'Description')}<//></span>
          <${CtaBtn} f=${f} selected=${sel === 'cta'} onSelect=${p.onSelect} /></div>`}
      <div className="bx-acts is-bar" aria-hidden="true"><span>${mk(G.like)} Like</span><span>${mk(G.comment)} Comment</span><span>${mk(G.share)} Share</span></div>
    </article>`;
  }
  function TallFrame(p) {
    var f = p.f, pl = place(f), sel = p.selectedId, pics = mpics(f), pic = pics[0], car = mcards(f), G = GL(), mk = function (d, s) { return h`<${K().Glyph} d=${d} size=${s || 20} />`; }, mi = CH().metaInfo(f);
    var cardIdx = /^card-(\d+)$/.exec(sel || ''), cur = car && cardIdx ? car[+cardIdx[1]] || car[0] : (car ? car[0] : pic);
    return h`<div className=${cx('bx-phone', 'is-' + pl)} aria-label=${(pl === 'story' ? 'Stories' : 'Reels') + ' ad, simulated'}>
      <div className="bx-screen" style=${{ aspectRatio: '9 / 16' }}>
        <${K().Part} id=${'card-0'} tab=${false} label="Picture" className="bx-full" selected=${sel === 'card-0' || (car && /^card-/.test(sel || ''))} onSelect=${p.onSelect}><${K().Scene} imageId=${cur ? cur.imageId : ''} /><//>
        <${Zones} f=${f} show=${p.safe} />
        ${pl === 'story' ? h`<div className="bx-st-top" aria-hidden="true"><span className="bx-bars"><i className="on"></i><i></i><i></i></span><span className="bx-st-who"><span className="bx-av is-sm">${K().initial(p.brand)}</span><b>${K().handle(p.brand)}</b><small>Sponsored</small></span><span className="bx-sp"></span><span>${TIMES}</span></div>`
          : h`<div className="bx-st-top" aria-hidden="true"><b>Reels</b><span className="bx-sp"></span>${mk('M4 7h4l2-3h4l2 3h4v12H4z', 20)}</div><div className="bx-rail" aria-hidden="true">${mk(G.heart, 24)}${mk(G.comment, 24)}${mk(G.send, 24)}${mk(G.more, 24)}</div>`}
        ${overlayOn(f) ? h`<${Overlay} ...${p} selected=${sel === 'overlay'} />` : null}
        <div className=${cx('bx-st-bot', 'is-' + pl)}>
          ${pl === 'reels' ? h`<span className="bx-st-who"><span className="bx-av is-sm" aria-hidden="true">${K().initial(p.brand)}</span><b>${K().handle(p.brand)}</b><small>Sponsored</small></span>` : null}
          <${Primary} ...${p} selected=${sel === 'primary'} />
          ${car ? h`<div className="bx-dots" aria-hidden="true">${car.map(function (c, i) { return h`<i key=${i} className=${sel === 'card-' + i ? 'is-on' : ''}></i>`; })}</div>` : null}
          <${K().Part} id="headline" tab=${sel !== 'headline'} label="Headline" className=${cx('bx-hl2', !str(f.headline).trim() && 'is-empty')} selected=${sel === 'headline'} onSelect=${p.onSelect}>
            ${sel === 'headline' ? h`<input className="bx-in" aria-label="Headline" value=${str(f.headline)} placeholder="Headline" ref=${function (el) { if (el && K().focusNext) { K().focusNext = false; el.focus(); } }} onClick=${stop} onChange=${function (e) { p.edit('headline', e.target.value); }} />` : (f.headline || 'Headline')}<//>
          <${CtaBtn} f=${f} selected=${sel === 'cta'} onSelect=${p.onSelect} />
        </div>
      </div>
      ${car ? h`<div className="bx-cthumbs" role="group" aria-label="Carousel cards">${car.map(function (c, i) { return h`<${K().Part} key=${i} id=${'card-' + i} label=${'Card ' + (i + 1) + ' of ' + car.length + ': ' + (c.headline || 'no headline')} className="bx-cth" selected=${sel === 'card-' + i} onSelect=${p.onSelect}><${K().Scene} imageId=${c.imageId} /><//>`; })}</div>` : null}
    </div>`;
  }
  function DisplayFrame(p) {
    var f = p.fields || {}, world = MC.hooks.useSelect(function (x) { return x; }), role = K().useRole(), pl = place(f), mi = CH().metaInfo(f);
    var sf = React.useState(true), safe = sf[0], setSafe = sf[1], dragRef = React.useRef(null);
    var put = function (patch) { p.set(patch); };
    var q = { f: f, brand: CH().brandName(world), world: world, role: role, selectedId: p.selectedId, onSelect: p.onSelect, edit: p.onEditText, put: put, dragRef: dragRef, safe: safe };
    return h`<div className=${cx('bx-frame', 'bx-display', 'is-' + pl, p.dark && 'is-dark')} onClick=${function () { p.onSelect(ROOT); }}>
      <div className="bx-netsw" onClick=${stop}><${K().Seg} label="Where it runs" value=${pl} items=${PLACES} onPick=${function (k) { p.set(setPlacement(f, k)); }} /></div>
      ${mi.tall ? h`<label className="ch-check bx-safe" onClick=${stop}><input type="checkbox" id="ch-safe-toggle" checked=${safe} onChange=${function (e) { setSafe(e.target.checked); }} /> Show the areas ${pl === 'story' ? 'Stories' : 'Reels'} cover</label>` : null}
      ${mi.tall ? h`<${TallFrame} ...${q} />` : h`<${FeedFrame} ...${q} />`}
      <p className="bx-live bx-ad-meta" role="status" onClick=${stop}><span className=${cx('ch-count', mi.primary > mi.primaryShown && 'is-warn')}>Primary text: ${mi.primary} ${DOT} first ${mi.primaryShown} show</span>
        <span className=${cx('ch-count', mi.headline > mi.headlineMax && 'is-warn')}>${DOT} headline ${mi.headline}/${mi.headlineMax}</span>
        ${mi.tall ? h`<span className=${cx('ch-count', mi.unsafe && 'is-over')}>${DOT} ${mi.unsafe ? 'words sit under the ' + (mi.unsafe === 'top' ? 'top' : 'bottom') + ' bar' : 'words are in the safe area'}</span>` : null}</p>
      <p className="bx-foot">${mi.tall ? 'Safe areas are third-party figures (top ' + mi.safe.top + '%, bottom ' + mi.safe.bottom + '%). Check Meta’s own guide before you rely on them. ' : ''}A simulated preview: nothing is published from here.</p>
    </div>`;
  }

  function DisplayInspector(p) {
    var f = p.fields || {}, set = p.set, world = p.world, id = p.selectedId, role = K().useRole(), mi = CH().metaInfo(f), ML = CH().LIMITS.meta, pl = place(f), images = React.useMemo(function () { return K().images(world); }, [world && world.assets]);
    var o = f.overlay || { text: '', y0: 14, y1: 40 }, lp = CH().lockOf(world, 'ad-display', 'primaryText'), lh = CH().lockOf(world, 'ad-display', 'headline');
    function setO(patch) { set({ overlay: Object.assign({}, o, patch) }); }
    var K0 = K(), cm = /^card-(\d+)$/.exec(id || ''), ci = cm ? +cm[1] : -1, pics = mpics(f), car = mcards(f);
    if (ci >= 0) {
      var c = pics[ci] || null;
      function setCard(patch) { if (car) set(putMCards(f, car.map(function (x, j) { return j === ci ? Object.assign({}, x, patch) : x; }))); else { var o2 = {}; if (patch.imageId !== undefined) o2.imageId = patch.imageId; if (patch.headline !== undefined) o2.headline = patch.headline; if (patch.description !== undefined) o2.description = patch.description; if (patch.url !== undefined) o2.url = patch.url; set(o2); } }
      return h`<div className="ch-form bx-insp" data-part=${id}>
        <${K0.Field} id="ch-ad-img" label="Choose a picture" wide=${true}><${K0.Thumbs} images=${images} value=${c ? c.imageId : ''} disabled=${!role.edit} onPick=${function (im) { if (c) setCard({ imageId: im.id }); else set({ imageId: im.id }); }} /><//>
        ${car ? h`<${K0.Field} id="ch-ad-card-h" label="Card headline" count=${h`<${K0.Counter} over=${len(c.headline) > ML.cardHeadline} warn=${len(c.headline) > ML.cardHeadline}>${len(c.headline)}/${ML.cardHeadline}<//>`}><input id="ch-ad-card-h" className="st-in" value=${str(c.headline)} onChange=${function (e) { setCard({ headline: e.target.value }); }} /><//>
          <${K0.Field} id="ch-ad-card-d" label="Card description" note="A price or a short line under the headline."><input id="ch-ad-card-d" className="st-in" value=${str(c.description)} onChange=${function (e) { setCard({ description: e.target.value }); }} /><//>
          <${K0.Field} id="ch-ad-card-u" label="Card links to" wide=${true}><input id="ch-ad-card-u" className="st-in" value=${str(c.url)} placeholder="https://" onChange=${function (e) { setCard({ url: e.target.value }); }} /><//>` : null}
        ${pl === 'feed' ? h`<${K0.Field} id="ch-ad-ratio" label="Picture shape" wide=${true}><select id="ch-ad-ratio" className="st-in" value=${f.ratio} onChange=${function (e) { set({ ratio: e.target.value }); }}>${['4:5', '1:1', '9:16'].map(function (k) { return h`<option key=${k} value=${k}>${k}${k === '9:16' ? ' (tall)' : ''}</option>`; })}</select><//>` : h`<p className="ch-note">Stories and Reels use 9:16.</p>`}
      </div>`;
    }
    if (id === 'primary') {
      return h`<div className="ch-form bx-insp" data-part="primary">
        <${K0.Field} id="ch-ad-primary" label="Text above the picture" wide=${true} note=${K0.lockNote(lp) || 'The first ' + ML.primaryShown + ' characters show; the rest sits behind “See more”. The tinted words in the ad are past it.'} count=${h`<${K0.Counter} id="ch-ad-primary-count" warn=${mi.primary > mi.primaryShown}>${mi.primary} ${DOT} first ${mi.primaryShown} show<//>`}>
          <textarea id="ch-ad-primary" className="st-in ch-ta" rows="4" value=${f.primaryText} readOnly=${lp !== 'editable' && !role.brand} onChange=${function (e) { set({ primaryText: e.target.value }); }}></textarea><//></div>`;
    }
    if (id === 'headline' || id === 'description') {
      return h`<div className="ch-form bx-insp" data-part=${id}>
        ${id === 'headline' ? h`<${K0.Field} id="ch-ad-headline" label="Headline" note=${K0.lockNote(lh) || 'Bold, under the picture. About ' + ML.headline + ' characters show.'} count=${h`<${K0.Counter} warn=${mi.headline > mi.headlineMax}>${mi.headline}/${mi.headlineMax}<//>`}><input id="ch-ad-headline" className="st-in" value=${f.headline} readOnly=${lh !== 'editable' && !role.brand} onChange=${function (e) { set({ headline: e.target.value }); }} /><//>`
          : h`<${K0.Field} id="ch-ad-desc" label="Description" note="Often hidden on phones. Keep it optional." count=${h`<${K0.Counter} warn=${mi.description > mi.descriptionMax}>${mi.description}/${mi.descriptionMax}<//>`}><input id="ch-ad-desc" className="st-in" value=${f.description} onChange=${function (e) { set({ description: e.target.value }); }} /><//>`}</div>`;
    }
    if (id === 'cta') {
      return h`<div className="ch-form bx-insp" data-part="cta">
        <${K0.Field} id="ch-ad-cta" label="Button" note="Meta offers a fixed set of buttons."><select id="ch-ad-cta" className="st-in" value=${f.cta} onChange=${function (e) { set({ cta: e.target.value }); }}>${CH().CTAS.concat(CH().CTAS.indexOf(str(f.cta)) < 0 && str(f.cta) ? [str(f.cta)] : []).map(function (k) { return h`<option key=${k} value=${k}>${k}</option>`; })}</select><//>
        <${K0.Field} id="ch-ad-url" label="Link" wide=${true} note="The page the button opens. Always https."><input id="ch-ad-url" className="st-in" value=${str(f.url)} placeholder="https://" onChange=${function (e) { set({ url: e.target.value }); }} /><//></div>`;
    }
    if (id === 'overlay') {
      return h`<div className="ch-form bx-insp" data-part="overlay">
        <${K0.Field} id="ch-ad-ov-text" label="Words" wide=${true} note=${mi.tall ? 'Drag the words in the ad, or use the arrow keys when they are focused. Keep them out of the shaded areas.' : 'Drag the words in the ad to place them.'}><input id="ch-ad-ov-text" className="st-in" value=${o.text} onChange=${function (e) { setO({ text: e.target.value }); }} /><//>
        <${K0.Field} id="ch-ad-ov-y0" label=${'Text starts ' + (+o.y0 || 0) + '% from the top'}><input id="ch-ad-ov-y0" type="range" min="0" max="90" step="1" value=${+o.y0 || 0} onChange=${function (e) { var v = +e.target.value; setO({ y0: v, y1: Math.max(+o.y1 || 0, v + 6) }); }} /><//>
        <${K0.Field} id="ch-ad-ov-y1" label=${'Text ends ' + (+o.y1 || 0) + '% from the top'}><input id="ch-ad-ov-y1" type="range" min="6" max="100" step="1" value=${+o.y1 || 0} onChange=${function (e) { var v = +e.target.value; setO({ y1: v, y0: Math.min(+o.y0 || 0, v - 6) }); }} /><//></div>`;
    }
    return h`<div className="ch-form bx-insp" data-part="ad">
      <${K0.Field} id="ch-ad-place" label="Where it runs" wide=${true}><select id="ch-ad-place" className="st-in" value=${pl} onChange=${function (e) { set(setPlacement(f, e.target.value)); }}><option value="feed">Feed (4:5 or 1:1)</option><option value="story">Stories (9:16)</option><option value="reels">Reels (9:16)</option></select><//>
      <p className="ch-note">${car ? plural(car.length, 'card') + ' in a carousel. ' : ''}Select the picture, the text, the headline or the button in the ad to change it.</p></div>`;
  }
  var DISPLAY = {
    kind: 'ad-display', label: 'Display ad', noun: 'ad', platforms: [], defaultSelected: ROOT,
    fieldPart: function (field) { return { primaryText: 'primary', headline: 'headline', description: 'description', cta: 'cta', url: 'cta', imageId: 'card-0', cards: 'card-0', ratio: 'card-0', overlay: 'overlay', placement: 'ad' }[field] || null; },
    fieldLabels: { primaryText: 'primary text', headline: 'headline', description: 'description', cta: 'button', url: 'link', imageId: 'picture', cards: 'cards', placement: 'placement', ratio: 'picture shape' },
    companion: { name: 'display ad', role: 'copy' },
    askHint: 'Describe the ad and the agent drafts it: “winter jackets, free returns, speak to hikers”…',
    structure: function (f) {
      var pics = mpics(f), car = mcards(f), out = [{ id: ROOT, label: 'Ad', icon: 'ads', removable: false, movable: false }];
      if (!pics.length) out.push({ id: 'card-0', label: 'Picture', icon: 'image', removable: false, movable: false });
      else pics.forEach(function (c, i) { out.push({ id: 'card-' + i, label: car ? 'Card ' + (i + 1) + (str(c.headline).trim() ? ': ' + trunc(c.headline, 16) : '') : 'Picture', icon: 'image', removable: !!car || !!pics.length, movable: !!car }); });
      if (overlayOn(f)) out.push({ id: 'overlay', label: 'Words on the picture', icon: 'edit', removable: true, movable: false });
      out.push({ id: 'primary', label: 'Primary text', icon: 'edit', removable: false, movable: false });
      out.push({ id: 'headline', label: 'Headline', icon: 'edit', removable: false, movable: false });
      out.push({ id: 'description', label: 'Description', icon: 'edit', removable: false, movable: false });
      out.push({ id: 'cta', label: 'Button and link', icon: 'external', removable: false, movable: false });
      return out;
    },
    palette: function (f) {
      var mi = CH().metaInfo(f), pics = mpics(f);
      return [
        { id: 'card', label: pics.length < 2 ? 'Card (make a carousel)' : 'Another card', icon: 'image', note: mi.cards ? mi.cards + ' of ' + mi.maxCards : 'Each card has its own link', disabled: mi.cards >= mi.maxCards ? 'A carousel holds at most ' + mi.maxCards + ' cards.' : '', add: function (x) {
          var cs = mpics(x).map(function (c) { return { imageId: c.imageId, headline: str(c.headline), description: str(c.description), url: str(c.url) || str(x.url) }; }), id = K().nextImage(cs.map(function (c) { return c.imageId; }));
          if (!cs.length) cs.push({ imageId: K().nextImage([]), headline: str(x.headline), description: str(x.description), url: str(x.url) }), id = K().nextImage(cs.map(function (c) { return c.imageId; }));
          cs.push({ imageId: id, headline: '', description: '', url: str(x.url) }); return putMCards(x, cs); } },
        { id: 'overlay', label: 'Words on the picture', icon: 'edit', note: 'Drag them into place', disabled: overlayOn(f) ? 'Already on the ad.' : '', add: function (x) { var o = x.overlay || {}; return Object.assign({}, x, { overlayOn: true, overlay: { text: str(o.text) || str(x.headline) || 'Your words here', y0: +o.y0 || (CH().metaTall(x) ? 24 : 14), y1: +o.y1 || (CH().metaTall(x) ? 46 : 40) } }); } }
      ];
    },
    move: function (f, id, dir) {
      var m = /^card-(\d+)$/.exec(id || ''), cs = mcards(f);
      if (!m || !cs) return f;
      var a = +m[1], b = a + (dir < 0 ? -1 : 1);
      if (b < 0 || b >= cs.length) return f;
      var next = cs.slice(); next[a] = cs[b]; next[b] = cs[a]; return putMCards(f, next);
    },
    remove: function (f, id) {
      var m = /^card-(\d+)$/.exec(id || '');
      if (m) { var pics = mpics(f).filter(function (c, j) { return j !== +m[1]; }); return putMCards(f, pics); }
      if (id === 'overlay') return Object.assign({}, f, { overlayOn: false, overlay: Object.assign({}, f.overlay || {}, { text: '' }) });
      return f;
    },
    setText: function (f, id, text) {
      var o = Object.assign({}, f);
      if (id === 'primary') o.primaryText = text;
      else if (id === 'headline') o.headline = text;
      else if (id === 'description') o.description = text;
      else if (id === 'overlay') o.overlay = Object.assign({}, f.overlay || { y0: 14, y1: 40 }, { text: text });
      return o;
    },
    Frame: DisplayFrame, Inspector: DisplayInspector
  };
  S.bads = { search: SEARCH, display: DISPLAY, putMCards: putMCards, setPlacement: setPlacement };
  function reg() { if (S.builders && S.builders.register) { S.builders.register('ad-search', SEARCH); S.builders.register('ad-display', DISPLAY); return true; } return false; }
  if (!reg()) { var tries = 0, t = setInterval(function () { if (reg() || ++tries > 200) clearInterval(t); }, 50); }
})();
