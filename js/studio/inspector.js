/* Marketing Cloud - MC.studio.Inspector: the right-hand panel. Only the controls of the selected block show; colours and fonts are
   bound to the brand tokens (a custom value is allowed and says "not on brand"); on tablet and phone a switch makes the edits apply
   to that device only. With nothing selected it shows the design itself: name, size and the brand tokens.
   Props: doc, device, node (raw selected node or null), locked, canBrand, world, moduleInfo, onPatch(id, patch, device, key),
   onDocPatch(patch, key), onClearOverrides(id, device), onAction(name, id), onPickImage(id, imageId). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  function Mo() { return S.model; }
  function h() { return MC.html.apply(null, arguments); }
  function R() { return window.React; }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function Btn(p) { var B = MC.ui && MC.ui.Button; return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick}>${p.children}</button>`; }

  function pad(v) {
    if (typeof v === 'number') return [v, v, v, v];
    var a = str(v).replace(/px/g, '').trim().split(/\s+/).map(Number).filter(function (x) { return !isNaN(x); });
    if (!a.length) return [0, 0, 0, 0];
    if (a.length === 1) return [a[0], a[0], a[0], a[0]];
    if (a.length === 2) return [a[0], a[1], a[0], a[1]];
    if (a.length === 3) return [a[0], a[1], a[2], a[1]];
    return a.slice(0, 4);
  }
  var LONG = { padding: 'Padding', margin: 'Margin' };

  function Field(p) { return h`<div className=${cx('st-f', p.wide && 'st-f--wide')}><label className="st-f-l" htmlFor=${p.id}>${p.label}${p.dot ? h`<i className="st-dot" title="Different on this device"></i>` : null}</label>${p.children}${p.note ? h`<p className="st-f-note">${p.note}</p>` : null}</div>`; }
  function Num(p) {
    return h`<input id=${p.id} className="st-in st-in--num num" type="number" value=${p.value === undefined || p.value === null ? '' : p.value} min=${p.min} max=${p.max} step=${p.step || 1} disabled=${p.disabled} aria-label=${p.label}
      onChange=${function (e) { var v = e.target.value; p.onChange(v === '' ? null : Number(v)); }} />`;
  }
  function Section(p) { return h`<section className="st-sec" aria-label=${p.title}><h3 className="st-sec-h">${p.title}</h3>${p.children}</section>`; }

  function Colour(p) {
    var t = p.doc.tokens, cols = t.colors, v = str(p.value), on = Mo().onBrand(p.doc, 'color', v), id = p.id;
    var names = Object.keys(cols);
    return h`<div className="st-col" role="group" aria-label=${p.label}>
      <div className="st-sw">${names.map(function (k) {
        return h`<button key=${k} type="button" className=${cx('st-swatch', v.toLowerCase() === cols[k].toLowerCase() && 'is-on')} style=${{ background: cols[k] }} disabled=${p.disabled}
          aria-label=${(Mo().COLOR_LABEL[k] || k) + ' ' + cols[k]} aria-pressed=${v.toLowerCase() === cols[k].toLowerCase() ? 'true' : 'false'} title=${(Mo().COLOR_LABEL[k] || k) + ' ' + cols[k]}
          onClick=${function () { p.onChange(cols[k], 'colors.' + k); }}></button>`;
      })}${p.clearable && v ? h`<button type="button" className="st-swatch st-swatch--none" aria-label="No colour" title="No colour" disabled=${p.disabled} onClick=${function () { p.onChange(null, null); }}>×</button>` : null}</div>
      <input id=${id} className="st-in st-in--hex num" value=${v} placeholder="#RRGGBB" aria-label=${p.label + ' hex'} disabled=${p.disabled} maxLength="7"
        onChange=${function (e) { var x = e.target.value.trim(); if (/^#[0-9a-f]{6}$/i.test(x)) p.onChange(x.toUpperCase(), null); else if (x === '' && p.clearable) p.onChange(null, null); else e.target.value = v; }} />
      ${v && !on.on && !p.noNote ? h`<p className="st-warn">Not on brand. Pick a swatch to follow the brand colours.</p>` : (on.on && on.token ? h`<p className="st-f-note">Follows the brand ${(Mo().COLOR_LABEL[on.token.split('.')[1]] || '').toLowerCase()} colour.</p>` : null)}
    </div>`;
  }
  function FontSel(p) {
    var f = p.doc.tokens.fonts, cur = str(p.value), opts = [{ v: f.heading, l: 'Brand heading font', b: 'fonts.heading' }, { v: f.body, l: 'Brand body font', b: 'fonts.body' }];
    Mo().FONTS.forEach(function (x) { if (x.stack !== f.heading && x.stack !== f.body) opts.push({ v: x.stack, l: x.label + ' (not on brand)', b: null }); });
    var idx = opts.findIndex(function (o) { return o.v === cur; }), bound = p.bind;
    if (bound === 'fonts.body' || (bound !== 'fonts.heading' && idx === 1)) idx = 1; else if (bound === 'fonts.heading') idx = 0;
    if (idx < 0 && cur) { opts.push({ v: cur, l: 'Custom font (not on brand)', b: null }); idx = opts.length - 1; }
    return h`<select id=${p.id} className="st-in" value=${idx < 0 ? '' : String(idx)} disabled=${p.disabled} aria-label=${p.label} onChange=${function (e) { var o = opts[Number(e.target.value)]; if (o) p.onChange(o.v, o.b); }}>${idx < 0 ? h`<option value="">Default</option>` : null}${opts.map(function (o, i) { return h`<option key=${i} value=${String(i)}>${o.l}</option>`; })}</select>`;
  }

  function StackSel(p) {
    var list = Mo().FONTS.slice(), cur = str(p.value);
    if (cur && !list.some(function (f) { return f.stack === cur; })) list.push({ stack: cur, label: 'Current font' });
    return h`<select id=${p.id} className="st-in" aria-label=${p.label} value=${cur} onChange=${function (e) { p.onChange(e.target.value); }}>${list.map(function (f) { return h`<option key=${f.stack} value=${f.stack}>${f.label}</option>`; })}</select>`;
  }
  function DocPanel(p) {
    var doc = p.doc, t = doc.tokens, M = Mo();
    function tok(g, k, v) { var o = { tokens: {} }; o.tokens[g] = {}; o.tokens[g][k] = v; p.onDocPatch(o, 'tok:' + g + k); }
    return h`<div className="st-insp-body">
      <h2 className="st-insp-h">${M.KIND_LABEL[doc.kind]}</h2>
      <p className="st-insp-sub">Click anything on the canvas to edit it. These settings apply to the whole design.</p>
      <${Section} title="Design">
        <${Field} id="st-d-name" label="Name"><input id="st-d-name" className="st-in" value=${doc.name} maxLength="80" placeholder="Untitled design" onChange=${function (e) { p.onDocPatch({ name: e.target.value }, 'name'); }} /><//>
        <${Field} id="st-d-w" label="Width (px)"><${Num} id="st-d-w" label="Width" value=${doc.settings.width} min=${240} max=${1600} onChange=${function (v) { if (v) p.onDocPatch({ settings: { width: v } }, 'width'); }} /><//>
        <${Field} id="st-d-bg" label="Page background" wide=${true}><${Colour} id="st-d-bg" label="Page background" noNote=${true} doc=${doc} value=${doc.settings.background} onChange=${function (v) { p.onDocPatch({ settings: { background: v } }, 'bg'); }} /><//>
        ${doc.kind === 'email' ? h`<${Field} id="st-d-pre" label="Preheader" wide=${true} note="The grey line after the subject in the inbox."><input id="st-d-pre" className="st-in" value=${str(doc.settings.preheader)} maxLength="140" onChange=${function (e) { p.onDocPatch({ settings: { preheader: e.target.value } }, 'pre'); }} /><//>` : null}
      <//>
      <${Section} title="Brand colours">
        ${Object.keys(t.colors).map(function (k) {
          return h`<${Field} key=${k} id=${'st-t-' + k} label=${M.COLOR_LABEL[k] || k}><span className="st-tokrow"><input type="color" className="st-colorpick" aria-label=${(M.COLOR_LABEL[k] || k) + ' colour picker'} value=${t.colors[k]} onChange=${function (e) { tok('colors', k, e.target.value.toUpperCase()); }} />
            <input id=${'st-t-' + k} className="st-in st-in--hex num" value=${t.colors[k]} maxLength="7" onChange=${function (e) { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) tok('colors', k, e.target.value.toUpperCase()); else e.target.value = t.colors[k]; }} /></span><//>`;
        })}
        <p className="st-f-note">Blocks that follow a brand colour change with it.</p>
      <//>
      <${Section} title="Brand type and shape">
        <${Field} id="st-t-fh" label="Headings"><${StackSel} id="st-t-fh" label="Heading font" value=${t.fonts.heading} onChange=${function (v) { tok('fonts', 'heading', v); }} /><//>
        <${Field} id="st-t-fb" label="Body"><${StackSel} id="st-t-fb" label="Body font" value=${t.fonts.body} onChange=${function (v) { tok('fonts', 'body', v); }} /><//>
        <${Field} id="st-t-r" label="Corner radius (px)"><${Num} id="st-t-r" label="Corner radius" value=${t.radius} min=${0} max=${40} onChange=${function (v) { if (v !== null) p.onDocPatch({ tokens: { radius: v } }, 'radius'); }} /><//>
      <//>
    </div>`;
  }

  function Inspector(p) {
    var React = R(), doc = p.doc, M = Mo(), n = p.node, device = p.device, world = p.world;
    var ps = React.useState(false), picking = ps[0], setPicking = ps[1];
    if (!n) return h`<${DocPanel} ...${p} />`;
    var dev = device !== 'desktop', ov = M.hasOverride(n, device), diffOn = dev && (ov || p.diffOn), eff = M.find(M.resolve(doc, device, { keepHidden: true }), n.id) || n;
    var st = eff.style || {}, pr = eff.props || {}, ro = !!p.locked, ovS = (n.overrides && n.overrides[device] && n.overrides[device].style) || {}, ovP = (n.overrides && n.overrides[device] && n.overrides[device].props) || {};
    function setStyle(k, v, bind) {
      var s = {}; s[k] = v;
      if (diffOn) p.onPatch(n.id, { style: s }, device, n.id + k);
      else { var b = {}; if (bind) b[k] = bind; p.onPatch(n.id, { style: s, bind: b }, null, n.id + k); }
    }
    function setProp(k, v) { var o = {}; o[k] = v; p.onPatch(n.id, { props: o }, diffOn ? device : null, n.id + 'p' + k); }
    function setPad(key, i, v) { var cur = pad(st[key]); cur[i] = v === null ? 0 : v; setStyle(key, cur.join('px ') + 'px'); }
    var t = n.type, text = t === 'heading' || t === 'text' || t === 'button' || t === 'offer', box = t === 'section' || t === 'column' || t === 'columns' || t === 'button' || t === 'image' || t === 'offer' || t === 'text' || t === 'heading' || t === 'product' || t === 'divider';
    var mi = p.moduleInfo;
    var recs = t === 'image' && picking && MC.assets && MC.assets.list ? MC.assets.list(world) : [];
    var A = MC.assets;
    return h`<div className="st-insp-body" aria-label=${'Settings for ' + M.label(n)}>
      <h2 className="st-insp-h">${M.TYPES[t].label}</h2>
      ${n.id !== 'root' ? h`<p className="st-insp-sub">${M.label(n)}</p>` : null}
      ${ro ? h`<p className="st-note"><b>Locked.</b> ${n.lock === 'brand' || (mi && mi.module && mi.module.brandLocked) ? 'This part is locked by the brand. The Legal and brand approver can change it.' : 'Unlock it in the layers panel to edit.'}</p>` : null}
      ${mi && mi.module ? h`<div className="st-note st-note--mod" role="status"><b>Saved section “${mi.module.name}”.</b> Used in ${mi.uses} ${mi.uses === 1 ? 'design' : 'designs'}${mi.dirty ? '. This copy has changed.' : '.'}
        ${mi.dirty && !ro ? h`<div className="st-note-acts"><${Btn} size="sm" kind="primary" id="st-mod-update" onClick=${function () { p.onAction('moduleUpdate', mi.instanceId); }}>Update everywhere (${mi.uses})<//>
          <${Btn} size="sm" id="st-mod-detach" onClick=${function () { p.onAction('moduleDetach', mi.instanceId); }}>Detach this copy<//></div>` : null}</div>` : null}
      ${dev ? h`<label className="st-switch"><input type="checkbox" id="st-diff" checked=${!!diffOn} disabled=${ro} onChange=${function (e) { if (e.target.checked) p.onSetDiff(true); else { p.onSetDiff(false); if (ov) p.onClearOverrides(n.id, device); } }} />
        <span><b>Different on ${device}</b><small>${diffOn ? 'Changes here only affect ' + device + '.' : 'Changes affect every device. Turn on to change only ' + device + '.'}</small></span></label>` : null}
      ${(t === 'heading' || t === 'text' || t === 'button' || t === 'offer') ? h`<p className="st-f-note st-hint">Double-click it on the canvas to type.</p>` : null}
      <${Section} title="Content">
        ${t === 'heading' ? h`<${Field} id="st-p-level" label="Level" dot=${ovP.level !== undefined}><select id="st-p-level" className="st-in" disabled=${ro} value=${pr.level || 2} onChange=${function (e) { setProp('level', Number(e.target.value)); }}>
          ${[1, 2, 3, 4].map(function (l) { return h`<option key=${l} value=${l}>${l === 1 ? 'Main heading (1)' : 'Heading ' + l}</option>`; })}</select><//>` : null}
        ${t === 'button' ? h`<${Field} id="st-p-label" label="Words on the button"><input id="st-p-label" className="st-in" disabled=${ro} value=${str(pr.label)} maxLength="60" onChange=${function (e) { setProp('label', e.target.value); }} /><//>
          <${Field} id="st-p-href" label="Goes to" note="A web address, or {link} for the tracked link." wide=${true}><input id="st-p-href" className="st-in" disabled=${ro} value=${str(pr.href)} placeholder="https://" onChange=${function (e) { setProp('href', e.target.value); }} /><//>` : null}
        ${t === 'offer' ? h`<${Field} id="st-p-offer" label="The offer" wide=${true}><input id="st-p-offer" className="st-in" disabled=${ro} value=${str(pr.text)} maxLength="140" onChange=${function (e) { setProp('text', e.target.value); }} /><//>
          <${Field} id="st-p-code" label="Code"><input id="st-p-code" className="st-in" disabled=${ro} value=${str(pr.code)} maxLength="30" onChange=${function (e) { setProp('code', e.target.value); }} /><//>` : null}
        ${t === 'image' ? h`<${Field} id="st-p-pick" label="Picture" wide=${true}>
            <${Btn} id="st-p-pick" size="sm" disabled=${ro} onClick=${function () { setPicking(!picking); }}>${picking ? 'Close the library' : (pr.imageId ? 'Change picture' : 'Choose picture')}<//>
            ${picking ? h`<div className="st-pics" role="listbox" aria-label="Image library">${recs.map(function (r) {
              return h`<button type="button" key=${r.id} role="option" aria-selected=${pr.imageId === r.id ? 'true' : 'false'} className=${cx('st-pic', pr.imageId === r.id && 'is-on')} title=${r.name} onClick=${function () { p.onPickImage(n.id, r); setPicking(false); }}>${MC.ui && MC.ui.Scene ? h`<${MC.ui.Scene} imageId=${r.id} title=${r.name} style=${{ width: '100%', height: 56, borderRadius: 4 }} />` : r.name}</button>`; })}</div>` : null}<//>
          <${Field} id="st-p-alt" label="Description for people who can’t see it" wide=${true} note=${!str(pr.alt).trim() ? 'Missing. Screen readers and blocked images need it.' : null}><input id="st-p-alt" className=${cx('st-in', !str(pr.alt).trim() && 'is-bad')} disabled=${ro} value=${str(pr.alt)} maxLength="200" onChange=${function (e) { setProp('alt', e.target.value); }} /><//>
          <${Field} id="st-p-link" label="Click goes to" wide=${true}><input id="st-p-link" className="st-in" disabled=${ro} value=${str(pr.href)} placeholder="https://" onChange=${function (e) { setProp('href', e.target.value); }} /><//>` : null}
        ${t === 'spacer' ? h`<${Field} id="st-p-h" label="Height (px)" dot=${ovP.height !== undefined}><${Num} id="st-p-h" label="Height" min=${0} max=${400} disabled=${ro} value=${pr.height} onChange=${function (v) { if (v !== null) setProp('height', v); }} /><//>` : null}
        ${t === 'columns' ? h`<${Field} id="st-p-gap" label="Gap (px)" dot=${ovP.gap !== undefined}><${Num} id="st-p-gap" label="Gap" min=${0} max=${80} disabled=${ro} value=${pr.gap} onChange=${function (v) { if (v !== null) setProp('gap', v); }} /><//>
          <${Field} id="st-p-stack" label="Stack on" dot=${ovP.stack !== undefined}><select id="st-p-stack" className="st-in" disabled=${ro} value=${pr.stack || 'phone'} onChange=${function (e) { setProp('stack', e.target.value); }}><option value="phone">Phone</option><option value="tablet">Tablet and phone</option><option value="never">Never</option></select><//>` : null}
        ${t === 'product' ? h`<${Field} id="st-p-prod" label="Product" wide=${true}><select id="st-p-prod" className="st-in" disabled=${ro} value=${str(pr.productId)} onChange=${function (e) { setProp('productId', e.target.value); }}><option value="">Choose a product</option>
          ${((MC.data && MC.data.PRODUCTS) || []).map(function (x) { return h`<option key=${x.id} value=${x.id}>${x.name}</option>`; })}</select><//>` : null}
        ${t === 'form' && S.onsite && S.onsite.FormInspector ? h`<${S.onsite.FormInspector} formId=${str(pr.formId)} world=${world} ro=${ro} onPick=${function (id) { setProp('formId', id); }} />` : null}
        ${t === 'block' ? h`<${Field} id="st-p-blk" label="Library block" wide=${true}><select id="st-p-blk" className="st-in" disabled=${ro} value=${str(pr.blockId)} onChange=${function (e) { setProp('blockId', e.target.value); }}><option value="">Choose a block</option>
          ${MC.content && MC.content.blocks ? MC.content.blocks(world).filter(function (b) { return !b.archived && !b.retired; }).slice(0, 80).map(function (b) { return h`<option key=${b.id} value=${b.id}>${MC.content.KIND_LABEL[b.kind]}: ${MC.content.textOf(b).slice(0, 48)}</option>`; }) : null}</select>
          <p className="st-f-note">Editing the block in the library changes it everywhere it is used.</p><//>` : null}
        ${t === 'html' ? h`<${Field} id="st-p-html" label="HTML" wide=${true} note="Runs only in a sandbox. Open Code to edit it with highlighting."><textarea id="st-p-html" className="st-in st-in--code" rows="6" disabled=${ro} value=${str(pr.html)} spellCheck="false" onChange=${function (e) { setProp('html', e.target.value); }}></textarea><//>` : null}
        ${t === 'section' || t === 'column' || t === 'divider' ? h`<p className="st-f-note">${t === 'divider' ? 'A thin line between blocks.' : 'Drop blocks inside, or click a block in the left panel to add one here.'}</p>` : null}
      <//>
      ${text ? h`<${Section} title="Text">
        <${Field} id="st-s-color" label="Colour" wide=${true} dot=${ovS.color !== undefined}><${Colour} id="st-s-color" label="Text colour" doc=${doc} value=${st.color} disabled=${ro} onChange=${function (v, b) { setStyle('color', v, b); }} /><//>
        <${Field} id="st-s-font" label="Font" wide=${true} dot=${ovS.fontFamily !== undefined}><${FontSel} id="st-s-font" label="Font" doc=${doc} value=${st.fontFamily} bind=${n.bind && n.bind.fontFamily} disabled=${ro} onChange=${function (v, b) { setStyle('fontFamily', v, b); }} /><//>
        <${Field} id="st-s-size" label="Size (px)" dot=${ovS.fontSize !== undefined}><${Num} id="st-s-size" label="Text size" min=${8} max=${96} disabled=${ro} value=${st.fontSize} onChange=${function (v) { if (v) setStyle('fontSize', v); }} /><//>
        <${Field} id="st-s-weight" label="Weight" dot=${ovS.fontWeight !== undefined}><select id="st-s-weight" className="st-in" disabled=${ro} value=${st.fontWeight || 400} onChange=${function (e) { setStyle('fontWeight', Number(e.target.value)); }}><option value="400">Regular</option><option value="600">Semibold</option><option value="700">Bold</option></select><//>
        <${Field} id="st-s-lh" label="Line height" dot=${ovS.lineHeight !== undefined}><${Num} id="st-s-lh" label="Line height" min=${1} max=${3} step=${0.1} disabled=${ro} value=${st.lineHeight} onChange=${function (v) { if (v) setStyle('lineHeight', v); }} /><//>
      <//>` : null}
      ${(text || t === 'image' || t === 'divider') && t !== 'divider' ? h`<${Section} title="Alignment"><div className="st-seg" role="radiogroup" aria-label="Alignment">${['left', 'center', 'right'].map(function (a) {
        return h`<button key=${a} type="button" role="radio" aria-checked=${(st.align || 'left') === a ? 'true' : 'false'} disabled=${ro} className=${cx('st-seg-b', (st.align || 'left') === a && 'is-on')} onClick=${function () { setStyle('align', a); }}>${a[0].toUpperCase() + a.slice(1)}</button>`; })}${ovS.align !== undefined ? h`<i className="st-dot"></i>` : null}</div><//>` : null}
      ${box ? h`<${Section} title="Box">
        ${t !== 'text' && t !== 'heading' && t !== 'image' && t !== 'divider' || t === 'button' ? h`<${Field} id="st-s-bg" label="Background" wide=${true} dot=${ovS.background !== undefined}><${Colour} id="st-s-bg" label="Background" doc=${doc} clearable=${true} value=${st.background} disabled=${ro} onChange=${function (v, b) { setStyle('background', v, b); }} /><//>` : null}
        ${t === 'divider' ? h`<${Field} id="st-s-line" label="Line colour" wide=${true}><${Colour} id="st-s-line" label="Line colour" doc=${doc} value=${st.color} disabled=${ro} onChange=${function (v, b) { setStyle('color', v, b); }} /><//>` : null}
        ${['padding', 'margin'].map(function (k) {
          if (k === 'margin' && t !== 'section' && t !== 'columns') return null;
          var v = pad(st[k]);
          return h`<div key=${k} className="st-f st-f--wide"><span className="st-f-l" id=${'st-lab-' + k}>${LONG[k]} (px)${ovS[k] !== undefined ? h`<i className="st-dot"></i>` : null}</span><div className="st-quad" role="group" aria-labelledby=${'st-lab-' + k}>${['Top', 'Right', 'Bottom', 'Left'].map(function (side, i) {
            return h`<label key=${side} className="st-quad-c"><span>${side}</span><${Num} id=${'st-' + k + i} label=${LONG[k] + ' ' + side.toLowerCase()} min=${0} max=${200} disabled=${ro} value=${v[i]} onChange=${function (x) { setPad(k, i, x); }} /></label>`; })}</div></div>`;
        })}
        ${t === 'button' || t === 'image' || t === 'offer' || t === 'section' ? h`<${Field} id="st-s-rad" label="Corner radius (px)" dot=${ovS.borderRadius !== undefined}><${Num} id="st-s-rad" label="Corner radius" min=${0} max=${60} disabled=${ro} value=${st.borderRadius} onChange=${function (v) { setStyle('borderRadius', v === null ? 0 : v, null); }} /><//>` : null}
        ${t === 'image' || t === 'column' ? h`<${Field} id="st-s-w" label="Width" dot=${ovS.width !== undefined}><input id="st-s-w" className="st-in" disabled=${ro} value=${st.width === undefined ? '' : String(st.width)} placeholder="100%" onChange=${function (e) { var x = e.target.value.trim(); setStyle('width', /^\d+$/.test(x) ? Number(x) : (x || null)); }} /><//>` : null}
      <//>` : null}
      <${Section} title="Show">
        <label className="st-check"><input type="checkbox" id="st-hide" disabled=${ro && !eff.hidden} checked=${!!eff.hidden} onChange=${function (e) { p.onPatch(n.id, { hidden: e.target.checked }, dev ? device : null, n.id + 'hid'); }} /><span>Hide ${dev ? 'on ' + device : 'this block'}</span></label>
        ${dev && ov ? h`<${Btn} size="sm" id="st-reset-dev" onClick=${function () { p.onClearOverrides(n.id, device); }}>Reset ${device} to match desktop<//>` : null}
      <//>
      ${n.id !== 'root' && !ro ? h`<div className="st-insp-acts">
        ${t === 'section' && !(mi && mi.module) ? h`<${Btn} size="sm" id="st-save-mod" onClick=${function () { p.onAction('moduleSave', n.id); }}>Save as a reusable section<//>` : null}
        <${Btn} size="sm" onClick=${function () { p.onAction('duplicate', n.id); }}>Duplicate<//>
        <${Btn} size="sm" kind="danger" id="st-delete" onClick=${function () { p.onAction('delete', n.id); }}>Delete<//></div>` : null}
    </div>`;
  }
  S.Inspector = Inspector;
})();
