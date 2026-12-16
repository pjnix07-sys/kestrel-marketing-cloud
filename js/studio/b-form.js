/* Marketing Cloud - the form builder (builders for every content type, lane C). MC.studio.openForm({ formId, onClose(go) }) opens a full-screen
   studio with the same three panes as the email studio: Add and Structure (with pages) on the left, the live brand-styled form frame in the
   centre (phone or desktop; click a question to select it, edit its words in place, drag or Alt+Arrow to reorder), and an inspector for the
   selected question on the right (words, validation, prefill, saved-to field, Show if). Form-level: pages with a progress bar, the thank-you
   screen or redirect, spam protection, permission to message. The top bar has undo and redo, "Ask the agent" (the existing draft-from-a-sentence
   path, MC.forms.fromBrief, shown as a proposal you accept) and the way to Responses, Integrations, Embed and Share.
   The model is js/core/forms.js (MC.formlogic cleans every change); Save is the same logged form/update action as before. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var React = window.React;
  var DOT = '·';
  function h() { return MC.html.apply(null, arguments); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function FM() { return MC.forms; }
  function FL() { return MC.formlogic; }
  function world() { return MC.store.getState(); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function Icon(p) { var I = MC.ui && MC.ui.Icon; return I ? h`<${I} name=${p.name} size=${p.size || 16} />` : null; }
  function Btn(p) { var B = MC.ui && MC.ui.Button; return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } }
  function P() { return (MC.views && MC.views.formsParts) || {}; }
  function editing(el) { return !!el && (el.isContentEditable || /^(input|textarea)$/i.test(el.tagName)); }
  // Prefill as people get it: on for a mapped question unless it was turned off.
  function effPrefill(f) { return f.prefill === undefined ? !!f.map : (f.prefill && !!f.map); }
  function label(f) { return f.label || FL().TYPE_LABEL[f.type]; }

  /* ---------------- the palette: what you can add, grouped by kind ---------------- */
  var GROUPS = [
    { id: 'contact', label: 'Contact', items: [['email', 'Email'], ['phone', 'Phone'], ['name', 'Name'], ['address', 'Address']] },
    { id: 'choice', label: 'Choice', items: [['radio', 'Single choice'], ['checkboxes', 'Multiple choice'], ['select', 'Dropdown']] },
    { id: 'text', label: 'Text', items: [['text', 'Short text'], ['textarea', 'Long text']] },
    { id: 'when', label: 'Date and number', items: [['date', 'Date'], ['time', 'Time'], ['number', 'Number'], ['rating', 'Rating'], ['slider', 'Slider'], ['scale', 'Scale']] },
    { id: 'consent', label: 'Consent', items: [['consent', 'Marketing consent'], ['checkbox', 'Legal consent box']] },
    { id: 'more', label: 'More', items: [['hidden', 'Hidden field'], ['file', 'File upload'], ['signature', 'Signature'], ['table', 'Input table'], ['heading', 'Heading'], ['paragraph', 'Paragraph'], ['pagebreak', 'Page break']] }
  ];
  S.formPalette = GROUPS;

  function nextFieldId(fields) { var n = 1, used = {}; fields.forEach(function (x) { used[x.id] = 1; }); while (used['f' + n]) n++; return 'f' + n; }
  // A new, clean field of this kind (unique id and name).
  function newField(d, type) {
    var L = FL(), base = { type: type, id: nextFieldId(d.fields), label: L.DISPLAY[type] ? (type === 'heading' ? 'A heading' : (type === 'pagebreak' ? '' : 'Some text')) : 'New question' };
    if (type === 'checkbox') { base.label = 'I agree to the terms'; base.required = true; }
    if (type === 'email') { base.label = 'Email'; base.map = 'email'; base.required = true; }
    if (type === 'phone') { base.label = 'Phone'; base.map = 'phone'; }
    if (type === 'name') base.label = 'Your name';
    if (type === 'address') base.label = 'Address';
    if (!L.DISPLAY[type] && type !== 'hidden') base.prefill = !!base.map;   // on for mapped contact fields, off otherwise (an explicit value, so it never depends on a default)
    var nf = L.cleanField(base, {}, {}), names = {};
    d.fields.forEach(function (x) { names[x.name] = 1; }); var nm = nf.name, n = 2; while (names[nm]) nm = nf.name.slice(0, 36) + '_' + (n++); nf.name = nm;
    return nf;
  }
  function pageIndexOf(d, id) { var n = 0; for (var i = 0; i < d.fields.length; i++) { if (d.fields[i].type === 'pagebreak') n++; if (d.fields[i].id === id) return n; } return 0; }
  function removeField(d, id) {
    return Object.assign({}, d, { fields: d.fields.filter(function (y) { return y.id !== id; }),
      rules: d.rules.filter(function (r) { return r.conds.every(function (q) { return q.field !== id; }) && r.then.every(function (q) { return q.target !== id; }); }) });
  }
  function moveField(d, id, dir) {
    var i = -1; d.fields.forEach(function (x, k) { if (x.id === id) i = k; }); var j = i + dir;
    if (i < 0 || j < 0 || j >= d.fields.length) return null;
    var fields = d.fields.slice(), t = fields[i]; fields[i] = fields[j]; fields[j] = t; return Object.assign({}, d, { fields: fields });
  }
  // The "Show if" rule that gates one question: the first rule whose only job is to show it.
  function showRule(d, id) { for (var i = 0; i < d.rules.length; i++) { var r = d.rules[i]; if (r.then.length === 1 && r.then[0].do === 'show' && r.then[0].target === id) return i; } return -1; }
  function condText(d, r) {
    var c = r.conds[0], q = d.fields.filter(function (x) { return x.id === c.field; })[0], L = FL();
    return (q ? label(q) : 'a question') + ' ' + L.OP_LABEL[c.op] + (c.op === 'filled' || c.op === 'empty' ? '' : ' “' + c.value + '”');
  }

  /* ---------------- history (undo and redo over the draft) ---------------- */
  function hist(st, a) {
    if (a.type === 'commit') {
      if (a.doc === st.present) return st;
      var now = Date.now(), co = a.key && a.key === st.key && now - st.at < 1200;
      return { past: co ? st.past : st.past.concat([st.present]).slice(-100), present: a.doc, future: [], key: a.key || null, at: now };
    }
    if (a.type === 'undo') return st.past.length ? { past: st.past.slice(0, -1), present: st.past[st.past.length - 1], future: [st.present].concat(st.future), key: null, at: 0 } : st;
    if (a.type === 'redo') return st.future.length ? { past: st.past.concat([st.present]), present: st.future[0], future: st.future.slice(1), key: null, at: 0 } : st;
    if (a.type === 'reset') return { past: [], present: a.doc, future: [], key: null, at: 0 };
    return st;
  }

  /* ---------------- small inputs ---------------- */
  function Inp(p) { var X = P().Inp; return h`<${X} ...${p} />`; }
  // the help-text box, with ghost text (shared path): faint words below the box that finish the sentence; Tab adds them, Escape drops them
  function HelpInp(p) {
    var fs = React.useState(false), focused = fs[0], setFocused = fs[1], UG = S.builders && S.builders.useGhost;
    var gh = UG ? UG(p.bid, p.value, focused, null, 'line') : { text: '', accept: function () { return false; }, dismiss: function () { return false; } };
    var q = Object.assign({}, p); delete q.bid;
    return h`<div onFocus=${function () { setFocused(true); }} onBlur=${function () { setFocused(false); }}
      onKeyDown=${function (e) {
        if (e.key === 'Tab' && !e.shiftKey && gh.text) { e.preventDefault(); gh.accept(function (t) { p.onChange(p.max ? t.slice(0, p.max) : t); }); return; }
        if (e.key === 'Escape' && gh.dismiss()) { e.preventDefault(); e.stopPropagation(); }
      }}><${Inp} ...${q} />${gh.text ? h`<p className="bf-ghost-hint" role="status">Press Tab to add: “${gh.text}”. Escape drops it.</p>` : null}</div>`;
  }
  function Sel(p) { var X = P().Sel; return h`<${X} ...${p} />`; }
  function Chk(p) { var X = P().Chk; return h`<${X} ...${p} />`; }
  function Sec(p) { return h`<section className="bf-sec" aria-label=${p.title}><h4 className="st-sec-h">${p.title}</h4>${p.children}</section>`; }

  /* ---------------- the frame: the form as people see it ---------------- */
  function FakeControl(p) {
    var f = p.f, L = FL(), opts = f.options || [], t = f.type, ph = f.placeholder;
    if (t === 'textarea') return h`<div className="fm-in bf-fake bf-tall" aria-hidden="true">${ph}</div>`;
    if (t === 'select') return h`<div className="fm-in bf-fake bf-select" aria-hidden="true">${ph || 'Choose…'}<span>▾</span></div>`;
    if (t === 'radio' || t === 'checkboxes') return h`<ul className="bf-opts" aria-hidden="true">${opts.slice(0, 6).map(function (o) { return h`<li key=${o.value}><span className=${t === 'radio' ? 'bf-dot' : 'bf-box'}></span>${o.label}</li>`; })}${opts.length > 6 ? h`<li className="bf-more">${'+' + (opts.length - 6) + ' more'}</li>` : null}</ul>`;
    if (t === 'checkbox') return null;
    if (t === 'rating') { var n = f.max || 5, a = []; for (var i = 0; i < n; i++) a.push(i); return h`<div className="bf-stars" aria-hidden="true">${a.map(function (i) { return h`<span key=${i}>★</span>`; })}</div>`; }
    if (t === 'scale' || t === 'slider') return h`<div className="bf-range" aria-hidden="true"><span></span><small>${f.min} to ${f.max}</small></div>`;
    if (t === 'name') return h`<div className="bf-two" aria-hidden="true"><div className="fm-in bf-fake">First name</div><div className="fm-in bf-fake">Last name</div></div>`;
    if (t === 'address') return h`<div className="bf-addr" aria-hidden="true"><div className="fm-in bf-fake">Street address</div><div className="bf-two"><div className="fm-in bf-fake">City</div><div className="fm-in bf-fake">Postcode</div></div></div>`;
    if (t === 'file') return h`<div className="fm-in bf-fake bf-file" aria-hidden="true">Choose a file${f.accept ? ' (' + f.accept + ')' : ''}</div>`;
    if (t === 'signature') return h`<div className="fm-in bf-fake bf-tall" aria-hidden="true">Sign here</div>`;
    if (t === 'table') return h`<div className="fm-in bf-fake" aria-hidden="true">${(f.columns || []).join('  |  ')}</div>`;
    if (t === 'date' || t === 'time') return h`<div className="fm-in bf-fake" aria-hidden="true">${ph || (t === 'date' ? 'dd / mm / yyyy' : '--:--')}</div>`;
    return h`<div className="fm-in bf-fake" aria-hidden="true">${ph || ({ email: 'name@example.com', phone: '+1 555 010 0199', number: '0' }[t] || '')}</div>`;
  }

  /* An in-place text edit on the frame: a plain-text editable span (not an input, so it reads as the form itself). One commit per change; Enter or Escape leaves it. */
  function Ed(p) {
    var ref = React.useRef(null), fs = React.useState(false), focused = fs[0], setFocused = fs[1], B0 = S.builders, UG = B0 && B0.useGhost;
    // ghost text (shared with the other builders): only the question and heading wording of a labelled row, only while it has focus, only with Claude on
    var gh = UG ? UG(p.bid, p.value, focused && !p.noGhost, function () { return ref.current; }) : { text: '', accept: function () { return false; }, dismiss: function () { return false; } };
    React.useLayoutEffect(function () { var el = ref.current; if (el && el.textContent !== p.value && document.activeElement !== el) el.textContent = p.value; });
    function place(el) { try { var r = document.createRange(); r.selectNodeContents(el); r.collapse(false); var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); } catch (e) { /* ignore */ } }
    return h`<span ref=${ref} role="textbox" aria-multiline=${p.multi ? 'true' : 'false'} aria-label=${p.label} contentEditable="true" suppressContentEditableWarning=${true} spellCheck="true" tabIndex="0" data-ph=${p.placeholder || ''} id=${p.id} data-ghost=${gh.text || undefined}
      aria-description=${gh.text ? 'Suggestion: ' + gh.text + '. Press Tab to accept, Escape to dismiss.' : undefined} onFocus=${function () { setFocused(true); }} onBlurCapture=${function () { setFocused(false); }}
      className=${cx('bf-lab-in', p.className)} onClick=${function (e) { if (p.onPick) p.onPick(e); }}
      onInput=${function (e) { var el = e.currentTarget, t = el.textContent; if (p.max && t.length > p.max) { t = t.slice(0, p.max); el.textContent = t; place(el); } p.onChange(t); }}
      onPaste=${function (e) { e.preventDefault(); var t = ''; try { t = (e.clipboardData || window.clipboardData).getData('text/plain'); } catch (z) { /* none */ } if (!p.multi) t = t.replace(/\s+/g, ' '); document.execCommand('insertText', false, t); }}
      onKeyDown=${function (e) {
        if (e.key === 'Tab' && !e.shiftKey && gh.text) { e.preventDefault(); var el = ref.current; gh.accept(function (t) { if (p.max) t = t.slice(0, p.max); if (el) { el.textContent = t; place(el); } p.onChange(t); }); return; }
        if (e.key === 'Escape' && gh.dismiss()) { e.preventDefault(); e.stopPropagation(); return; }
        if ((e.key === 'Enter' && !p.multi) || e.key === 'Escape') { e.preventDefault(); e.currentTarget.blur(); if (p.rowId) { var r = document.getElementById(p.rowId); if (r) r.focus(); } } }}></span>`;
  }

  function Row(p) {
    var f = p.f, d = p.d, L = FL(), on = p.sel === f.id, sr = showRule(d, f.id), mapErr = FM().mappingError(world(), f);
    var display = f.type === 'heading' || f.type === 'paragraph';
    function key(e) {
      if (e.target !== e.currentTarget && !(e.target.classList && e.target.classList.contains('bf-lab-in'))) return;
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); p.onMove(f.id, e.key === 'ArrowUp' ? -1 : 1); return; }
      if (e.target === e.currentTarget) {
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); p.onRemove(f.id); }
        else if (e.key === 'Enter') { e.preventDefault(); var i = e.currentTarget.querySelector('.bf-lab-in'); if (i) i.focus(); }
      } else if (e.key === 'Escape') { e.preventDefault(); e.target.blur(); var row = document.getElementById('bf-q-' + f.id); if (row) row.focus(); }
    }
    var inner;
    if (f.type === 'hidden') inner = h`<p className="fm-meta bf-hid">Hidden field “${f.name}”, filled from ${f.source}. Visitors do not see it.</p>`;
    else if (f.type === 'heading') inner = h`<${Ed} className="bf-h" noGhost=${true} label="Heading text" value=${f.label} max=${120} placeholder="Heading" rowId=${'bf-q-' + f.id} onChange=${function (v) { p.onLabel(f.id, v); }} />`;
    else if (f.type === 'paragraph') inner = h`<${Ed} className="bf-p" multi=${true} label="Paragraph text" value=${f.label} max=${400} placeholder="Some text" rowId=${'bf-q-' + f.id} onChange=${function (v) { p.onLabel(f.id, v); }} />`;
    else if (f.type === 'checkbox') inner = h`<label className="fm-opt bf-chk"><span className="bf-box" aria-hidden="true"></span><${Ed} label="Checkbox wording" value=${f.label} max=${120} placeholder="Wording" rowId=${'bf-q-' + f.id} onPick=${function () {}} onChange=${function (v) { p.onLabel(f.id, v); }} /></label>`;
    else inner = h`<${React.Fragment}><div className="bf-lab"><${Ed} bid=${f.id} label=${'Question: ' + L.TYPE_LABEL[f.type]} value=${f.label} max=${120} placeholder="Type the question" rowId=${'bf-q-' + f.id} onChange=${function (v) { p.onLabel(f.id, v); }} />${f.required ? null : h`<span className="fm-meta"> (optional)</span>`}</div>
      <${FakeControl} f=${f} />${f.help ? h`<p className="fm-meta">${f.help}</p>` : null}<//>`;
    return h`<div id=${'bf-q-' + f.id} data-bid=${f.id} tabIndex="0" role="group" aria-label=${(on ? 'Selected. ' : '') + L.TYPE_LABEL[f.type] + ': ' + (f.label || 'no words yet') + '. Alt and arrow keys move it, Delete removes it.'}
      className=${cx('bf-q', 'w-' + f.width, on && 'is-sel', p.dropAt === f.id && 'is-drop', p.dragging === f.id && 'is-drag')} onClick=${function (e) { e.stopPropagation(); p.onSelect(f.id); }} onFocus=${function () { p.onSelect(f.id); }}
      onKeyDown=${key} onDragOver=${function (e) { if (p.dragging) { e.preventDefault(); p.onOver(f.id); } }} onDrop=${function (e) { e.preventDefault(); e.stopPropagation(); p.onDrop(f.id); }}>
      <span className="bf-grip" role="presentation" draggable="true" title="Drag to move" onDragStart=${function (e) { try { e.dataTransfer.setData('text/plain', f.id); e.dataTransfer.effectAllowed = 'move'; } catch (z) { /* ignore */ } p.onDragStart(f.id); }} onDragEnd=${p.onDragEnd}><${Icon} name="menu" size=${14} /></span>
      ${inner}
      ${sr >= 0 ? h`<p className="bf-cond">Shows if ${condText(d, d.rules[sr])}</p>` : null}
      ${mapErr ? h`<p className="fm-err" role="alert">${mapErr}</p>` : null}
      ${on ? h`<span className="bf-tools"><button type="button" className="st-tool" aria-label=${'Move ' + label(f) + ' up'} title="Move up (Alt+Up)" onClick=${function (e) { e.stopPropagation(); p.onMove(f.id, -1); }}><${Icon} name="arrow-up" /></button>
        <button type="button" className="st-tool" aria-label=${'Move ' + label(f) + ' down'} title="Move down (Alt+Down)" onClick=${function (e) { e.stopPropagation(); p.onMove(f.id, 1); }}><${Icon} name="arrow-down" /></button>
        <button type="button" className="st-tool" aria-label=${'Remove ' + label(f)} title="Remove (Delete)" onClick=${function (e) { e.stopPropagation(); p.onRemove(f.id); }}><${Icon} name="trash" /></button></span>` : null}
    </div>`;
  }

  function PageBreak(p) {
    var f = p.f, on = p.sel === f.id;
    return h`<div id=${'bf-q-' + f.id} data-bid=${f.id} tabIndex="0" role="group" aria-label=${'Page break. Page ' + p.n + ' starts here. Alt and arrow keys move it, Delete removes it.'} className=${cx('bf-q', 'bf-pb', on && 'is-sel')}
      onClick=${function (e) { e.stopPropagation(); p.onSelect(f.id); }} onFocus=${function (e) { if (e.target === e.currentTarget) p.onSelect(f.id); }}
      onKeyDown=${function (e) { if (e.target !== e.currentTarget) return; if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); p.onMove(f.id, e.key === 'ArrowUp' ? -1 : 1); } else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); p.onRemove(f.id); } }}
      onDragOver=${function (e) { if (p.dragging) { e.preventDefault(); p.onOver(f.id); } }} onDrop=${function (e) { e.preventDefault(); e.stopPropagation(); p.onDrop(f.id); }}>
      <span className="bf-pb-l">${'Page ' + p.n}</span><${Ed} label=${'Title of page ' + p.n} value=${f.label} max=${120} placeholder="Page title (optional)" rowId=${'bf-q-' + f.id} onChange=${function (v) { p.onLabel(f.id, v); }} />
      ${on ? h`<button type="button" className="st-tool" aria-label=${'Remove the break before page ' + p.n} onClick=${function (e) { e.stopPropagation(); p.onRemove(f.id); }}><${Icon} name="trash" /></button>` : null}</div>`;
  }

  function Frame(p) {
    var d = p.d, L = FL(), pages = L.pages(d), multi = pages.length > 1, sel = p.sel;
    var rows = [], n = 1;
    d.fields.forEach(function (f) {
      if (f.type === 'pagebreak') { n++; rows.push(h`<${PageBreak} key=${f.id} f=${f} n=${n} sel=${sel} onSelect=${p.onSelect} onLabel=${p.onLabel} onRemove=${p.onRemove} onMove=${p.onMove} dragging=${p.drag} onOver=${p.onOver} onDrop=${p.onDrop} />`); }
      else rows.push(h`<${Row} key=${f.id} f=${f} d=${d} sel=${sel} onSelect=${p.onSelect} onLabel=${p.onLabel} onRemove=${p.onRemove} onMove=${p.onMove} dragging=${p.drag} dropAt=${p.dropAt}
        onOver=${p.onOver} onDrop=${p.onDrop} onDragStart=${p.onDragStart} onDragEnd=${p.onDragEnd} />`);
    });
    var cs = d.consent;
    return h`<div className=${cx('fm-vis', 'bf-frame', p.phone && 'is-phone')} style=${P().themeVars(d.theme)} id="bf-frame" data-device=${p.phone ? 'phone' : 'desktop'}
        onClick=${function () { p.onSelect(null); }} onDragOver=${function (e) { if (p.drag) e.preventDefault(); }} onDrop=${function (e) { e.preventDefault(); p.onDrop(null); }}>
      ${multi && d.settings.progress !== 'none' ? h`<div className="bf-prog"><div className="fm-bar" role="progressbar" aria-valuemin="1" aria-valuemax=${pages.length} aria-valuenow="1" aria-label="Progress"><span style=${{ width: Math.round(100 / pages.length) + '%' }}></span></div><p className="fm-meta">${'Page 1 of ' + pages.length + (pages[0].title ? ' ' + DOT + ' ' + pages[0].title : '')}</p></div>` : null}
      <${Ed} className="bf-title" id="bf-title" label="Form title" value=${d.title} max=${80} placeholder="Form title" onPick=${function (e) { e.stopPropagation(); p.onSelect(null); }} onChange=${p.onTitle} />
      <${Ed} className="bf-intro" label="Short intro" value=${d.intro} max=${300} placeholder="A sentence under the title (optional)" onPick=${function (e) { e.stopPropagation(); p.onSelect(null); }} onChange=${p.onIntro} />
      <div className="bf-items" role="group" aria-label="Questions">${rows}${d.fields.length ? null : h`<p className="st-empty">Nothing here yet. Add a question from the left, or ask the agent to draft the form.</p>`}</div>
      ${cs.enabled ? h`<div id="bf-consent" data-bid="consent" tabIndex="0" role="button" className=${cx('fm-consent', 'bf-q', 'bf-block', sel === 'consent' && 'is-sel')} onClick=${function (e) { e.stopPropagation(); p.onSelect('consent'); }} onFocus=${function (e) { if (e.target === e.currentTarget) p.onSelect('consent'); }}>
        <span className="ch-sr">Permission to message. Select to edit the wording. </span>
        <p className="fm-opt"><span className="bf-box" aria-hidden="true"></span> <span>${cs.text || L.DEFAULT_CONSENT_TEXT}</span></p>
        ${cs.channels.indexOf('sms') >= 0 ? h`<p className="fm-opt"><span className="bf-box" aria-hidden="true"></span> <span>${cs.smsText || L.DEFAULT_SMS_TEXT}</span></p>` : null}
        <p className="fm-meta">${cs.sender ? 'From ' + cs.sender + '. ' : ''}${cs.privacyUrl ? 'Privacy policy link shown.' : 'No privacy link yet.'}</p></div>` : null}
      <span id="bf-submit" data-bid="submit" tabIndex="0" role="button" aria-label=${'Button: ' + d.settings.submitLabel + '. Select to edit'} className=${cx('fm-sub', 'bf-q', 'bf-sub', sel === 'submit' && 'is-sel')} onClick=${function (e) { e.stopPropagation(); p.onSelect('submit'); }} onFocus=${function (e) { if (e.target === e.currentTarget) p.onSelect('submit'); }}>${d.settings.submitLabel}</span>
    </div>`;
  }

  function ThanksFrame(p) {
    var d = p.d, cf = d.confirmation;
    return h`<div className=${cx('fm-vis', 'bf-frame', p.phone && 'is-phone')} style=${P().themeVars(d.theme)} id="bf-thanks">
      ${cf.kind === 'redirect' ? h`<p className="fm-ok" role="status">${cf.url ? 'After sending, people go to ' + cf.url.replace(/^https:\/\//, '') + '.' : 'Add an https address in Settings. Until then people see the thank-you message.'}</p>`
        : h`<p className="fm-ok" role="status">${cf.message}</p>`}
      ${cf.kind !== 'redirect' && cf.button ? h`<span className="fm-sub">${cf.button}</span>` : null}
      <p className="fm-meta">This is the screen people see after they send the form.</p></div>`;
  }

  /* ---------------- the inspector ---------------- */
  function FieldInspector(p) {
    var f = p.f, d = p.d, L = FL(), w = world(), attrs = FM().attributes(w), set = p.set, t = f.type, key = 'f:' + f.id;
    var canMap = !L.DISPLAY[t], map = FM().mappingError(w, f), sri = showRule(d, f.id), sr = sri >= 0 ? d.rules[sri] : null;
    var others = d.fields.filter(function (x) { return x.id !== f.id && !L.DISPLAY[x.type]; });
    function setRule(r) { p.commit(function (dd) { var rules = dd.rules.slice(); var i = showRule(dd, f.id); if (i >= 0) rules[i] = r; else rules.push(r); return Object.assign({}, dd, { rules: rules }); }, key + 'rule'); }
    function toggleShow(on) {
      if (!on) { p.commit(function (dd) { return Object.assign({}, dd, { rules: dd.rules.filter(function (r, i) { return i !== showRule(dd, f.id); }) }); }); return; }
      if (!others.length || d.rules.length >= L.LIMITS.rules) return;
      var ids = {}; d.rules.forEach(function (r) { ids[r.id] = 1; }); var n = 1; while (ids['r' + n]) n++;
      setRule({ id: 'r' + n, name: '', mode: 'all', conds: [{ field: others[0].id, op: 'filled', value: '' }], then: [{ do: 'show', target: f.id }] });
    }
    var cd = sr ? sr.conds[0] : null;
    var nameTitle = t === 'paragraph' ? 'Text' : (t === 'heading' ? 'Heading' : (t === 'pagebreak' ? 'Page title' : (t === 'checkbox' ? 'Checkbox wording' : 'Question')));
    return h`<div className="st-insp-body fm-insp" role="group" aria-label=${'Settings for ' + label(f)}>
      <h3 className="st-insp-h">${L.TYPE_LABEL[t]}</h3><p className="st-insp-sub">${t === 'pagebreak' ? 'Everything below starts a new page.' : 'Change the words here or right on the form.'}</p>
      <${Inp} label=${nameTitle} value=${f.label} max=${t === 'paragraph' ? 400 : 120} area=${t === 'paragraph'} onChange=${function (v) { set({ label: v }, key + 'label'); }} />
      ${canMap && t !== 'hidden' && t !== 'checkbox' ? h`<${HelpInp} bid=${f.id} label="Help text (optional)" value=${f.help} max=${200} onChange=${function (v) { set({ help: v }, key + 'help'); }} />` : null}
      ${['text', 'textarea', 'email', 'phone', 'number', 'select', 'date'].indexOf(t) >= 0 ? h`<${Inp} label="Placeholder (optional)" value=${f.placeholder} max=${80} onChange=${function (v) { set({ placeholder: v }, key + 'ph'); }} />` : null}
      ${L.CHOICE[t] ? h`<${Inp} label="Choices (one per line)" area=${true} rows=${4} value=${f.options.map(function (o) { return o.label; }).join('\n')} onChange=${function (v) { set({ options: v.split('\n').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 40).map(function (x) { return { value: x, label: x }; }) }, key + 'opts'); }} />` : null}
      ${canMap && t !== 'hidden' ? h`<${Chk} label="Required" value=${f.required} onChange=${function (v) { set({ required: v }); }} />` : null}
      ${canMap && t !== 'hidden' && t !== 'checkbox' ? h`<${Sel} label="Width" value=${f.width} options=${[{ value: 'full', label: 'Full width' }, { value: 'half', label: 'Half width' }]} onChange=${function (v) { set({ width: v }); }} />` : null}
      ${t === 'hidden' ? h`<${Sel} label="Value comes from" value=${f.source} options=${L.HIDDEN_SOURCES.map(function (s) { return { value: s, label: { param: 'A web address parameter', fixed: 'A fixed value', referrer: 'The referring page', page: 'The page it is on', campaign: 'The campaign', message: 'The message', goal: 'The goal' }[s] || s.replace('utm_', 'UTM ') }; })} onChange=${function (v) { set({ source: v }); }} />
        <${Inp} label=${f.source === 'param' ? 'Parameter name' : 'Fixed value (if any)'} value=${f.value} max=${300} onChange=${function (v) { set({ value: v }, key + 'val'); }} />` : null}
      ${canMap ? h`<${Sec} title="Validation">
        ${t === 'email' ? h`<p className="st-f-note">Checked as an email address, always.</p>` : null}
        ${t === 'phone' ? h`<p className="st-f-note">Checked as a phone number with a country code.</p>` : null}
        ${t === 'text' || t === 'textarea' ? h`<${Inp} label="Longest answer (characters)" type="number" value=${f.maxLength} onChange=${function (v) { set({ maxLength: v === '' ? undefined : Math.max(1, +v) }, key + 'ml'); }} />` : null}
        ${t === 'number' || t === 'slider' || t === 'scale' || t === 'rating' ? h`<div className="fm-two"><${Inp} label="Lowest" type="number" value=${f.min} onChange=${function (v) { set({ min: v === '' ? null : +v }, key + 'min'); }} /><${Inp} label="Highest" type="number" value=${f.max} onChange=${function (v) { set({ max: v === '' ? null : +v }, key + 'max'); }} /></div>` : null}
        ${t === 'date' ? h`<div className="fm-two"><${Inp} label="Earliest" type="date" value=${f.minDate} onChange=${function (v) { set({ minDate: v }); }} /><${Inp} label="Latest" type="date" value=${f.maxDate} onChange=${function (v) { set({ maxDate: v }); }} /></div>` : null}
        ${t === 'file' ? h`<${Inp} label="Allowed types (like .pdf,.png)" value=${f.accept} max=${80} onChange=${function (v) { set({ accept: v }, key + 'acc'); }} /><p className="st-f-note">In this release only the file name is saved.</p>` : null}
        ${t === 'text' || t === 'textarea' || t === 'phone' ? h`<${MC.ui.Details} id="bf-pat" summary="Pattern check (advanced)"><${Inp} label="Must match (regular expression)" value=${f.pattern || ''} max=${120} onChange=${function (v) { set({ pattern: v }, key + 'pat'); }} /><//>` : null}
      <//>` : null}
      ${canMap ? h`<${Sec} title="Profile">
        <${Sel} label="Saved to (profile field)" value=${f.map} options=${[{ value: '', label: 'Not saved to the person' }].concat(attrs.map(function (a) { return { value: a.key, label: a.label + (a.usable ? '' : ' (not reviewed yet)') }; }))} onChange=${function (v) { set(v ? { map: v } : { map: '', prefill: undefined }); }} />
        ${map ? h`<p className="fm-err" role="alert">${map} <button type="button" className="fm-link" onClick=${function () { MC.nav.go('data', {}); p.onLeave(); }}>Open the data model</button></p>` : null}
        ${t !== 'hidden' && t !== 'checkbox' ? h`<${Chk} label="Prefill from their profile or the link" value=${effPrefill(f)} onChange=${function (v) { set({ prefill: v && !!f.map }); }} />
          <p className="st-f-note">${!f.map ? 'Pick a profile field to prefill from. Until then a link can still fill it by the question name (?' + f.name + '=…).' : (effPrefill(f) ? 'Filled in from the link (?' + f.map + '=…) or the person\'s profile when we know them. The starting value is used when neither has an answer.' : 'Off: this question is never filled in from a link or a profile.')}</p>` : null}
        ${t !== 'hidden' && !L.CHOICE[t] && t !== 'checkbox' ? h`<${Inp} label="Starting value (used when nothing is prefilled)" value=${f.default === undefined ? '' : f.default} max=${200} onChange=${function (v) { set({ default: v }, key + 'def'); }} />` : null}
        ${t !== 'hidden' && t !== 'email' ? h`<${Chk} label="Ask only until we know the answer (progressive)" value=${f.progressive} onChange=${function (v) { set({ progressive: v }); }} />` : null}
      <//>` : null}
      ${t !== 'pagebreak' ? h`<${Sec} title="Show if">
        <${Chk} label="Only show this when another answer matches" value=${!!sr} onChange=${toggleShow} />
        ${!others.length ? h`<p className="st-f-note">Add another question first. Then this one can depend on it.</p>` : null}
        ${sr ? h`<div className="bf-showif">
          <${Sel} label="Question" value=${cd.field} options=${others.map(function (x) { return { value: x.id, label: label(x) }; })} onChange=${function (v) { setRule(Object.assign({}, sr, { conds: [Object.assign({}, cd, { field: v })] })); }} />
          <${Sel} label="Is" value=${cd.op} options=${L.OPS.map(function (o) { return { value: o, label: L.OP_LABEL[o] }; })} onChange=${function (v) { setRule(Object.assign({}, sr, { conds: [Object.assign({}, cd, { op: v })] })); }} />
          ${cd.op !== 'filled' && cd.op !== 'empty' ? h`<${Inp} label="Value" value=${cd.value} max=${200} onChange=${function (v) { setRule(Object.assign({}, sr, { conds: [Object.assign({}, cd, { value: v })] })); }} />` : null}
          <p className="st-f-note">${'Shows if ' + condText(d, sr) + '. The server checks it again when the form is sent.'}</p></div>` : null}
      <//>` : null}
    </div>`;
  }

  function ConsentInspector(p) {
    var d = p.d, L = FL(), c = d.consent, rev = L.reviewVerdict(d);
    function set(patch, key) { p.commit(function (dd) { return Object.assign({}, dd, { consent: Object.assign({}, dd.consent, patch) }); }, key); }
    return h`<div className="st-insp-body fm-insp" role="group" aria-label="Settings for permission to message">
      <h3 className="st-insp-h">Permission to message</h3><p className="st-insp-sub">The box is never ticked for the person.</p>
      <${Chk} label="Ask for permission to send marketing messages" value=${c.enabled} onChange=${function (v) { set({ enabled: v }); }} />
      ${c.enabled ? h`<${Inp} label="What people agree to" area=${true} value=${c.text} max=${600} placeholder=${L.DEFAULT_CONSENT_TEXT} onChange=${function (v) { set({ text: v }, 'c:text'); }} />
        <${Inp} label="Privacy policy link (https://)" value=${c.privacyUrl} max=${300} onChange=${function (v) { set({ privacyUrl: v }, 'c:url'); }} />
        <${Inp} label="Who the messages are from" value=${c.sender} max=${80} onChange=${function (v) { set({ sender: v }, 'c:sender'); }} />
        <${Chk} label="Also ask for permission to text (its own box)" value=${c.channels.indexOf('sms') >= 0} onChange=${function (v) { set({ channels: v ? ['email', 'sms'] : ['email'] }); }} />
        ${c.channels.indexOf('sms') >= 0 ? h`<${Inp} label="Text wording (say how to stop)" area=${true} value=${c.smsText} max=${600} placeholder=${L.DEFAULT_SMS_TEXT} onChange=${function (v) { set({ smsText: v }, 'c:sms'); }} />` : null}
        <${Chk} label="Make the permission box required" value=${c.required} onChange=${function (v) { set({ required: v }); }} />` : h`<p className="st-f-note">People are saved as contact-only and are not added to marketing audiences.</p>`}
      <div className=${cx('fm-review', rev.verdict === 'pass' ? 'is-pass' : 'is-back')} role="status"><strong>${rev.verdict === 'pass' ? 'Reviewer: wording passes' : 'Reviewer would send this back'}</strong>
        <ul>${rev.reasons.map(function (r, i) { return h`<li key=${i}>${r.text}</li>`; })}</ul></div></div>`;
  }

  function SubmitInspector(p) {
    var d = p.d;
    return h`<div className="st-insp-body fm-insp" role="group" aria-label="Settings for the send button">
      <h3 className="st-insp-h">Send button</h3><p className="st-insp-sub">What happens next is set under Thank-you.</p>
      <${Inp} label="Button label" value=${d.settings.submitLabel} max=${30} onChange=${function (v) { p.commit(function (dd) { return Object.assign({}, dd, { settings: Object.assign({}, dd.settings, { submitLabel: v }) }); }, 's:label'); }} /></div>`;
  }

  // Form-level: pages and progress, look, thank-you, spam protection, permission and everything else under Details.
  function FormInspector(p) {
    var d = p.d, L = FL(), w = world(), br = FM().brand(w), pages = L.pages(d), cf = d.confirmation;
    function st(patch, key) { p.commit(function (dd) { return Object.assign({}, dd, { settings: Object.assign({}, dd.settings, patch) }); }, key); }
    function th(patch, key) { p.commit(function (dd) { return Object.assign({}, dd, { theme: Object.assign({}, dd.theme, patch) }); }, key); }
    function cfm(patch, key) { p.commit(function (dd) { return Object.assign({}, dd, { confirmation: Object.assign({}, dd.confirmation, patch) }); }, key); }
    var A = P().Advanced;
    return h`<div className="st-insp-body fm-insp" role="group" aria-label="Form settings">
      <h3 className="st-insp-h">Form</h3><p className="st-insp-sub">${plural(d.fields.filter(function (x) { return x.type !== 'pagebreak'; }).length, 'question')} on ${plural(pages.length, 'page')}. Select a question to change it.</p>
      <${Sec} title="Pages and progress">
        <${Sel} label="Layout" value=${d.settings.presentation} options=${[{ value: 'auto', label: 'Automatic (one at a time on phones)' }, { value: 'steps', label: 'One question at a time' }, { value: 'page', label: 'Pages as you set them' }]} onChange=${function (v) { st({ presentation: v }); }} />
        <${Chk} label="Show a step bar on forms with more than one page" value=${d.settings.progress !== 'none'} onChange=${function (v) { st({ progress: v ? 'bar' : 'none' }); }} />
        <${Btn} size="sm" id="bf-add-page" onClick=${p.onAddPage}>Add a page<//><//>
      <${Sec} title="Thank-you">
        <${Sel} label="After someone sends it" value=${cf.kind} options=${[{ value: 'message', label: 'Show a thank-you screen' }, { value: 'redirect', label: 'Go to another page' }]} onChange=${function (v) { cfm({ kind: v }); }} />
        ${cf.kind === 'redirect' ? h`<${Inp} label="Page address (https://)" value=${cf.url} max=${300} onChange=${function (v) { cfm({ url: v }, 'cf:url'); }} />` : h`<${Inp} label="Message" area=${true} value=${cf.message} max=${300} onChange=${function (v) { cfm({ message: v }, 'cf:msg'); }} />`}
      <//>
      <${Sec} title="Look">
        <div className="fm-two"><${Inp} label="Accent colour" value=${d.theme.accent} max=${7} onChange=${function (v) { th({ accent: v }, 'th:ac'); }} />
          <${Inp} label="Corner radius (0 to 16)" type="number" value=${d.theme.radius} onChange=${function (v) { th({ radius: Math.max(0, Math.min(16, +v || 0)) }, 'th:r'); }} /></div>
        <${Btn} size="sm" id="bf-brand" onClick=${function () { th({ accent: String(br.accent).toLowerCase() }); }}>Use the brand colour<//>
        <${Sel} label="Type" value=${d.theme.font} options=${[{ value: 'sans', label: 'Brand sans' }, { value: 'serif', label: 'Serif' }]} onChange=${function (v) { th({ font: v }); }} /><//>
      <${Sec} title="Spam protection">
        <p className="st-f-note">Always on for every form: a hidden trap field that changes on every load, a speed check (answers sent in under 2 seconds are held as spam), a check for repeated sends and a limit per address. Spam is kept for 30 days in Responses and never reaches a profile.</p><//>
      <${Sec} title="Permission to message"><p className="st-f-note">${d.consent.enabled ? 'A permission box is on the form.' : 'No permission box. People are saved as contact-only.'}</p>
        <${Btn} size="sm" id="bf-open-consent" onClick=${function () { p.onSelect('consent'); }}>${d.consent.enabled ? 'Edit the permission wording' : 'Set up permission'}<//><//>
      <${MC.ui.Details} id="bf-adv" summary="Rules, limits, translations and where it may appear">${A ? h`<${A} d=${d} setD=${p.setD} s=${st} form=${p.form} />` : null}<//>
    </div>`;
  }

  /* ---------------- the studio ---------------- */
  function Studio(p) {
    var f0 = FM().form(world(), p.formId), L = FL();
    var base = React.useMemo(function () { return L.cleanForm(f0); }, [f0 && f0.id, f0 && f0.ver]);
    var hs = React.useReducer(hist, null, function () { return { past: [], present: base, future: [], key: null, at: 0 }; }), st = hs[0], hd = hs[1], d = st.present;
    var s1 = React.useState(null), sel = s1[0], setSel = s1[1];
    var s2 = React.useState('edit'), view = s2[0], setView = s2[1];
    var s3 = React.useState(false), phone = s3[0], setPhone = s3[1];
    var s4 = React.useState('add'), left = s4[0], setLeft = s4[1];
    var s5 = React.useState(null), msg = s5[0], setMsg = s5[1];
    var s6 = React.useState(null), leave = s6[0], setLeave = s6[1];
    var s7 = React.useState(null), drag = s7[0], setDrag = s7[1];
    var s8 = React.useState(null), dropAt = s8[0], setDropAt = s8[1];
    var s9 = React.useState({ prompt: '', draft: null }), ask = s9[0], setAsk = s9[1];
    var s10 = React.useState(''), ann = s10[0], setAnn = s10[1];
    var s11 = React.useState(false), checksOpen = s11[0], setChecksOpen = s11[1];
    var s12 = React.useState(typeof window !== 'undefined' && window.innerWidth < 900), narrow = s12[0], setNarrow = s12[1];
    var s13 = React.useState('form'), mtab = s13[0], setMtab = s13[1];
    var root = React.useRef(null), force = React.useState(0)[1];
    React.useEffect(function () { function on() { setNarrow(window.innerWidth < 900); } window.addEventListener('resize', on); return function () { window.removeEventListener('resize', on); }; }, []);
    React.useEffect(function () { if (root.current) root.current.focus(); }, []);
    React.useEffect(function () { return MC.store.subscribe ? MC.store.subscribe(function () { force(function (n) { return n + 1; }); }) : undefined; }, []);
    var f = FM().form(world(), p.formId) || f0;
    var dirty = JSON.stringify(d) !== JSON.stringify(L.cleanForm(f));
    React.useEffect(function () { S.dirty = dirty; return function () { S.dirty = false; }; }, [dirty]);
    var w = world(), problems = FM().checks(w, Object.assign({ id: f.id }, d)), errors = problems.filter(function (x) { return x.level === 'error'; });
    var pages = L.pages(d);

    function commit(fn, key) { var nd = typeof fn === 'function' ? fn(d) : fn; hd({ type: 'commit', doc: nd, key: key }); }
    function setD(nd) { commit(nd); }
    function setField(id, patch, key) { commit(function (dd) { return Object.assign({}, dd, { fields: dd.fields.map(function (y) { return y.id === id ? Object.assign({}, y, patch) : y; }) }); }, key); }
    function select(id) { setSel(id); }
    function addAt(type, at) {
      if (type === 'consent') { commit(function (dd) { return Object.assign({}, dd, { consent: Object.assign({}, dd.consent, { enabled: true }) }); }); setSel('consent'); setAnn('Marketing consent added.'); return; }
      if (d.fields.length >= L.LIMITS.fields) { setMsg({ text: 'Forms hold up to ' + L.LIMITS.fields + ' questions.', tone: 'warn' }); return; }
      var nf = newField(d, type), idx = at === undefined || at === null ? d.fields.length : at;
      commit(function (dd) { var fields = dd.fields.slice(); fields.splice(idx, 0, nf); return Object.assign({}, dd, { fields: fields }); });
      setSel(nf.id); setAnn('Added ' + L.TYPE_LABEL[type] + '.');
      setTimeout(function () { var el = document.getElementById('bf-q-' + nf.id); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }, 0);
    }
    function move(id, dir) {
      var nd = moveField(d, id, dir); if (!nd) return;
      commit(nd); var i = nd.fields.map(function (x) { return x.id; }).indexOf(id); var fl = nd.fields[i];
      setAnn(label(fl) + ' moved to position ' + (i + 1) + ' of ' + nd.fields.length + '.');
      setTimeout(function () { var el = document.getElementById('bf-q-' + id), hb = document.getElementById('bf-h-' + id), act = document.activeElement; if (act && act.classList && act.classList.contains('fm-handle') && hb) hb.focus(); else if (el && (!act || act === document.body || !root.current || !root.current.contains(act))) el.focus(); }, 0);
    }
    function remove(id) {
      var i = d.fields.map(function (x) { return x.id; }).indexOf(id); if (i < 0) return;
      var gone = d.fields[i]; commit(removeField(d, id)); setSel(null); setAnn((gone.label || 'Question') + ' removed. Undo brings it back.');
      setTimeout(function () { if (root.current) root.current.focus(); }, 0);
    }
    function addPage() { addAt('pagebreak'); }
    // Dropping before a question (or a page break), or at the end.
    function dropOn(targetId) {
      var src = drag; setDrag(null); setDropAt(null); if (!src) return;
      if (typeof src === 'string' && src.indexOf('new:') === 0) { var at = targetId ? d.fields.map(function (x) { return x.id; }).indexOf(targetId) : undefined; addAt(src.slice(4), at < 0 ? undefined : at); return; }
      var from = d.fields.map(function (x) { return x.id; }).indexOf(src), to = targetId ? d.fields.map(function (x) { return x.id; }).indexOf(targetId) : d.fields.length;
      if (from < 0 || to < 0 || from === to || from + 1 === to) return;
      commit(function (dd) { var fields = dd.fields.slice(), it = fields.splice(from, 1)[0]; fields.splice(to > from ? to - 1 : to, 0, it); return Object.assign({}, dd, { fields: fields }); });
      setAnn('Moved.');
    }

    function save() {
      var patch = {}, keys = ['title', 'intro', 'fields', 'rules', 'consent', 'confirmation', 'followUp', 'settings', 'theme', 'progressive', 'embed', 'translations'], b = L.cleanForm(f);
      keys.forEach(function (k) { if (JSON.stringify(d[k]) !== JSON.stringify(b[k])) patch[k] = d[k]; });
      if (!Object.keys(patch).length) { setMsg({ text: 'Nothing to save.', tone: 'info' }); return true; }
      var r = dispatch('form/update', { id: f.id, patch: patch });
      if (!r.ok) { setMsg({ text: r.error, tone: 'crit' }); return false; }
      var nf = FM().form(world(), f.id); hd({ type: 'reset', doc: L.cleanForm(nf) });   // the saved form is the new start; undo goes back to here
      setMsg(null); if (S._toast) S._toast('Saved.', 'good'); if (cp) { try { cp.onSave(); } catch (e) { /* the review is a courtesy */ } } return true;
    }
    function close(go, force) {
      if (!force && dirty) { setLeave(go || ''); return; }
      S.closeForm(go || null);
    }
    function onKey(e) {
      var mod = e.ctrlKey || e.metaKey, k = (e.key || '').toLowerCase();
      if (mod && k === 's') { e.preventDefault(); save(); }
      else if (mod && k === 'z' && !e.shiftKey && !editing(e.target)) { e.preventDefault(); hd({ type: 'undo' }); }
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey)) && !editing(e.target)) { e.preventDefault(); hd({ type: 'redo' }); }
      else if (e.key === 'Escape') {   /* QA G F14: Escape closes the builder, asking first when there are unsaved changes */
        var tg = e.target;
        if (editing(tg) || /^select$/i.test(tg.tagName)) { if (tg && tg.blur && !(tg.closest && tg.closest('#cp-pane-builder'))) { tg.blur(); if (root.current) root.current.focus(); } return; }
        if (e.defaultPrevented || (tg && tg.closest && tg.closest('.k-drawer'))) return;
        if (leave !== null) { setLeave(null); return; }
        e.preventDefault(); close(null);
      }
    }
    React.useEffect(function () { S._requestClose = function (why) { if (why === 'escape' && leave !== null) setLeave(null); else close(null); }; return function () { S._requestClose = null; }; });   /* QA G F1: leaving by the palette or Back asks first */

    /* Ask the agent: the draft-from-a-sentence path. The proposal is shown; you add its questions or use it in place of this form. */
    function askGo(text) { var t = String(text || ask.prompt || '').trim(); if (t.length < 6) return; setAsk({ prompt: '', draft: FM().fromBrief(world(), t) }); }
    function useDraft(mode) {
      var dr = ask.draft; if (!dr) return;
      if (mode === 'add') {
        var cur = d, fields = cur.fields.slice(), have = {}; fields.forEach(function (x) { have[x.name] = 1; });
        dr.fields.forEach(function (x) { if (have[x.name] || fields.length >= L.LIMITS.fields) return; var o = Object.assign({}, x, { id: nextFieldId(fields) }); delete o.name; o.name = x.name; fields.push(o); have[x.name] = 1; });
        commit(L.cleanForm(Object.assign({}, cur, { fields: fields })));
      } else {
        commit(L.cleanForm(Object.assign({}, d, { title: dr.title || d.title, fields: dr.fields, consent: dr.consent || d.consent, settings: Object.assign({}, d.settings, dr.settings || {}), theme: Object.assign({}, d.theme, dr.theme || {}), confirmation: Object.assign({}, d.confirmation, dr.confirmation || {}), rules: [] })));
      }
      setAsk({ prompt: '', draft: null }); setSel(null); setMsg({ text: 'Draft applied. Undo brings back what you had. Save to keep it.', tone: 'info' });
    }

    /* ---- the panes ---- */
    var palette = h`<div className="st-pal-wrap" id="bf-palette">${GROUPS.map(function (g) {
      return h`<section key=${g.id} aria-label=${g.label}><h4 className="st-sec-h">${g.label}</h4><div className="st-pal-list">${g.items.map(function (it) {
        var dis = it[0] === 'consent' && d.consent.enabled;
        return h`<button key=${it[0]} type="button" className="st-pal fm-type" id=${'bf-add-' + it[0]} data-type=${it[0]} disabled=${dis} draggable=${dis ? 'false' : 'true'} title=${dis ? 'Already on the form' : 'Add ' + it[1].toLowerCase()}
          onDragStart=${function () { setDrag('new:' + it[0]); }} onDragEnd=${function () { setDrag(null); setDropAt(null); }} onClick=${function () { addAt(it[0], sel && sel !== 'consent' && sel !== 'submit' && d.fields.some(function (x) { return x.id === sel; }) && it[0] !== 'pagebreak' ? d.fields.map(function (x) { return x.id; }).indexOf(sel) + 1 : undefined); if (narrow) setMtab('form'); }}>${it[1]}${dis ? h`<span className="st-pal-badge">Added</span>` : null}</button>`; })}</div></section>`; })}</div>`;

    var structure = h`<div className="bf-struct" id="bf-structure"><ol className="fm-items bf-slist" aria-label="Structure">
      <li className=${cx('bf-srow', sel === null && 'is-sel')}><button type="button" className="bf-spick" id="bf-s-form" aria-pressed=${sel === null ? 'true' : 'false'} onClick=${function () { select(null); if (narrow) setMtab('settings'); }}><span className="fm-k">Form</span><span className="bf-sname">${d.title || 'Untitled form'}</span></button></li>
      ${(function () {
        var out = [], n = 1; out.push(h`<li key="pg1" className="bf-spage">Page 1${pages[0].title ? ': ' + pages[0].title : ''}</li>`);
        d.fields.forEach(function (x, i) {
          if (x.type === 'pagebreak') { n++; out.push(h`<li key=${'pg' + x.id} className="bf-spage">${'Page ' + n + (x.label ? ': ' + x.label : '')}</li>`); }
          out.push(h`<li key=${x.id} className=${cx('fm-item', 'bf-srow', sel === x.id && 'is-sel', dropAt === x.id && 'is-drop')} data-sid=${x.id}
            onDragOver=${function (e) { if (drag) { e.preventDefault(); setDropAt(x.id); } }} onDrop=${function (e) { e.preventDefault(); dropOn(x.id); }}>
            <button type="button" className="fm-handle bf-handle" id=${'bf-h-' + x.id} draggable="true" aria-label=${'Move ' + label(x) + '. Use the up and down arrow keys, or Alt and the arrow keys. Position ' + (i + 1) + ' of ' + d.fields.length}
              onDragStart=${function () { setDrag(x.id); }} onDragEnd=${function () { setDrag(null); setDropAt(null); }}
              onKeyDown=${function (e) { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(x.id, e.key === 'ArrowUp' ? -1 : 1); } else if (e.key === 'Delete') { e.preventDefault(); remove(x.id); } }}><${Icon} name="menu" size=${14} /></button>
            <button type="button" className="fm-pick bf-spick" aria-pressed=${sel === x.id ? 'true' : 'false'} onClick=${function () { select(x.id); var el = document.getElementById('bf-q-' + x.id); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); if (narrow) setMtab('settings'); }}>
              <span className="fm-k">${L.TYPE_LABEL[x.type]}</span><span className="bf-sname">${x.label || (x.type === 'pagebreak' ? 'Page break' : 'Untitled question')}</span></button>
            <button type="button" className="st-tool bf-srm" aria-label=${'Remove ' + label(x)} onClick=${function () { remove(x.id); }}><${Icon} name="x" size=${14} /></button></li>`);
        });
        return out;
      })()}
      ${d.consent.enabled ? h`<li className=${cx('bf-srow', sel === 'consent' && 'is-sel')}><button type="button" className="bf-spick" aria-pressed=${sel === 'consent' ? 'true' : 'false'} onClick=${function () { select('consent'); if (narrow) setMtab('settings'); }}><span className="fm-k">Consent</span><span className="bf-sname">Permission to message</span></button></li>` : null}
      <li className=${cx('bf-srow', sel === 'submit' && 'is-sel')}><button type="button" className="bf-spick" aria-pressed=${sel === 'submit' ? 'true' : 'false'} onClick=${function () { select('submit'); if (narrow) setMtab('settings'); }}><span className="fm-k">Button</span><span className="bf-sname">${d.settings.submitLabel}</span></button></li>
      <li className="bf-srow"><button type="button" className="bf-spick" id="bf-s-thanks" onClick=${function () { setView('thanks'); select(null); if (narrow) setMtab('form'); }}><span className="fm-k">After sending</span><span className="bf-sname">${d.confirmation.kind === 'redirect' ? 'Go to ' + (d.confirmation.url || 'a page') : 'Thank-you screen'}</span></button></li>
    </ol><div className="bf-sacts"><${Btn} size="sm" onClick=${addPage} id="bf-s-addpage">Add a page<//></div></div>`;

    var inspector = sel === 'consent' ? h`<${ConsentInspector} d=${d} commit=${commit} />` : sel === 'submit' ? h`<${SubmitInspector} d=${d} commit=${commit} />`
      : (sel && d.fields.some(function (x) { return x.id === sel; })) ? h`<${FieldInspector} key=${sel} f=${d.fields.filter(function (x) { return x.id === sel; })[0]} d=${d} commit=${commit} set=${function (patch, key) { setField(sel, patch, key); }} onLeave=${function () { S.closeForm(null); }} />`
      : h`<${FormInspector} d=${d} commit=${commit} setD=${setD} form=${f} onAddPage=${addPage} onSelect=${select} />`;
    var checksList = problems.length ? h`<section className="bf-checks" id="bf-checks" aria-label="Checks"><h4 className="st-sec-h">Checks</h4><ul>${problems.map(function (x, i) { return h`<li key=${i}><span className=${cx('st-issue-l', 'is-' + x.level)}>${x.level === 'error' ? 'Fix' : 'Note'}</span> ${x.text}</li>`; })}</ul></section>` : null;

    var stage = view === 'try' ? h`<${P().TryForm} key=${f.id + ':' + d.settings.presentation + ':' + phone} form=${d} formId=${f.id} mode=${d.settings.presentation === 'auto' ? (phone ? 'steps' : 'page') : d.settings.presentation} phone=${phone} />`
      : view === 'thanks' ? h`<${ThanksFrame} d=${d} phone=${phone} />`
      : h`<${Frame} d=${d} sel=${sel} phone=${phone} drag=${drag} dropAt=${dropAt} onSelect=${select} onTitle=${function (v) { commit(function (dd) { return Object.assign({}, dd, { title: v }); }, 'title'); }}
          onIntro=${function (v) { commit(function (dd) { return Object.assign({}, dd, { intro: v }); }, 'intro'); }} onLabel=${function (id, v) { setField(id, { label: v }, 'f:' + id + 'label'); }} onRemove=${remove} onMove=${move}
          onOver=${setDropAt} onDrop=${dropOn} onDragStart=${setDrag} onDragEnd=${function () { setDrag(null); setDropAt(null); }} />`;

    /* ---- the agent beside you (js/ui/companion.js): the form itself is the fields it may edit; changes are drawn next to the question and Keep goes through commit ---- */
    var CPN = MC.ui && MC.ui.companion, selQ = sel ? d.fields.filter(function (x) { return x.id === sel; })[0] : null;
    var cp = CPN && CPN.useBuilder && MC.threads && MC.threads.builderCfg('form') ? CPN.useBuilder({ world: w, kind: 'form', doc: { id: f.id, name: d.title }, spec: { companion: { name: 'form', role: 'copy' } }, selId: sel || '', selLabel: selQ ? label(selQ) : 'Form', fields: d,
      commit: function (fn) { commit(fn); }, select: function (part) { select(part || null); }, announce: setAnn,
      lintIssues: function () { return problems.map(function (x, i) { return { id: 'form-' + i, severity: x.level === 'error' ? 'error' : 'warn', rule: 'form', title: String(x.text || '').slice(0, 100), detail: '', part: '' }; }); } }) : null;
    /* QA lane G: the one agent does what the buttons do when asked in words (undo, redo, add their first name, draft a form from a sentence) */
    function addFirstName() {
      if (d.fields.some(function (x) { return x.map === 'first_name' || x.name === 'first_name'; })) return { ok: false, text: 'The form already asks for their first name.' };
      if (d.fields.length >= L.LIMITS.fields) return { ok: false, text: 'Forms hold up to ' + L.LIMITS.fields + ' questions.' };
      var nf = newField(d, 'text'); nf.label = 'First name'; nf.map = 'first_name'; nf.prefill = true; nf.name = 'first_name';
      var at = sel && d.fields.some(function (x) { return x.id === sel; }) ? d.fields.map(function (x) { return x.id; }).indexOf(sel) + 1 : d.fields.length;
      commit(function (dd) { var fields = dd.fields.slice(); fields.splice(at, 0, nf); return Object.assign({}, dd, { fields: fields }); });
      return { ok: true, text: 'Added a “First name” question' + (at < d.fields.length ? ' after the one you had selected' : ' at the end') + '. Undo takes it out.' };
    }
    if (cp && S.bindOps) S.bindOps(cp, { canUndo: st.past.length > 0, canRedo: st.future.length > 0, draft: function (t) { askGo(t); },
      insert: function (kind) { return kind === 'link' ? { ok: false, text: 'A form has no words to put a link in. After they send it, the Thank-you screen can send people on to a page: select “After sending” in the Structure list.' } : addFirstName(); },
      undo: function () { hd({ type: 'undo' }); return { ok: true, text: 'Undid your last change to this form. Say redo, or press Ctrl+Y, to bring it back.' }; },
      redo: function () { hd({ type: 'redo' }); return { ok: true, text: 'Brought the change back.' }; } });
    var Seg = MC.ui.Segmented;
    var GC = S.builders && S.builders.GhostCtx;
    return h`<${GC ? GC.Provider : React.Fragment} ...${GC ? { value: cp ? cp.ghost : null } : {}}><div className="st-root bf-root fm-build" ref=${root} tabIndex="-1" role="dialog" aria-modal="true" aria-label="Form builder" onKeyDown=${onKey}>
      <header className="st-top">
        <button type="button" className=${cx('st-close', dirty && 'is-dirty')} id="st-close" aria-label=${dirty ? 'Close the builder. You have unsaved changes' : 'Close the builder'} onClick=${function () { close(null); }}><${Icon} name="arrow-left" /></button>
        <input className="st-name" id="st-name" aria-label="Form name" value=${d.title} placeholder="Untitled form" maxLength="80" onChange=${function (e) { var v = e.target.value; commit(function (dd) { return Object.assign({}, dd, { title: v }); }, 'title'); }} />
        <span className="st-kind">Form${f.status === 'live' ? ' ' + DOT + ' live' : ' ' + DOT + ' draft'}</span>${dirty ? h`<span className="st-unsaved" id="st-unsaved" role="status">Unsaved changes</span>` : null}
        <${Seg} id="fm-view" label="View" size="sm" options=${[{ value: 'edit', label: 'Edit' }, { value: 'thanks', label: 'Thank-you' }, { value: 'try', label: 'Try it' }]} value=${view} onChange=${setView} />
        <${Seg} id="fm-dev" label="Device" size="sm" options=${[{ value: 'desktop', label: 'Desktop' }, { value: 'phone', label: 'Phone' }]} value=${phone ? 'phone' : 'desktop'} onChange=${function (v) { setPhone(v === 'phone'); }} />
        <div className="st-tools">
          <button type="button" className="st-tool" id="st-undo" aria-label="Undo" title="Undo (Ctrl+Z)" disabled=${!st.past.length} onClick=${function () { hd({ type: 'undo' }); }}><${Icon} name="undo" /></button>
          <button type="button" className="st-tool" id="st-redo" aria-label="Redo" title="Redo (Ctrl+Y)" disabled=${!st.future.length} onClick=${function () { hd({ type: 'redo' }); }}><${Icon} name="redo" /></button></div>
        <nav className="bf-go" aria-label="Around this form">
          <button type="button" className="bf-gob" id="bf-go-responses" onClick=${function () { close('responses'); }}>Submissions${FM().counts(w, f.id).submits ? ' (' + FM().counts(w, f.id).submits + ')' : ''}</button>
          <button type="button" className="bf-gob" id="bf-go-integrations" onClick=${function () { close('share'); }}>Integrations</button>
          <button type="button" className="bf-gob" id="bf-go-embed" onClick=${function () { close('share'); }}>Embed</button>
          <button type="button" className="bf-gob" id="bf-go-share" onClick=${function () { close('share'); }}>Share</button></nav>
        <div className="st-actions">
          <button type="button" className=${cx('st-chip', errors.length && 'is-bad', !problems.length && 'is-ok')} id="st-issues" aria-expanded=${checksOpen ? 'true' : 'false'} onClick=${function () { setChecksOpen(!checksOpen); }}>${errors.length ? plural(errors.length, 'thing') + ' to fix' : (problems.length ? plural(problems.length, 'note') : 'No checks open')}</button>
          <${Btn} size="sm" kind="primary" id="st-save" onClick=${save}>${dirty ? 'Save' : 'Saved'}<//></div>
      </header>
      ${leave !== null ? h`<div className="st-bar st-bar--warn" role="alertdialog" aria-label="Unsaved changes"><span>You have changes that are not saved.</span>
        <${Btn} size="sm" kind="primary" id="bf-leave-save" onClick=${function () { if (save()) S.closeForm(leave || null); }}>Save and leave<//><${Btn} size="sm" id="bf-leave-discard" onClick=${function () { S.closeForm(leave || null); }}>Discard<//><${Btn} size="sm" kind="ghost" onClick=${function () { setLeave(null); }}>Keep editing<//></div>` : null}
      ${msg ? h`<div className=${cx('st-bar', 'st-bar--' + msg.tone)} id="bf-msg" role=${msg.tone === 'crit' ? 'alert' : 'status'}><span>${msg.text}</span><button type="button" className="st-bar-x" aria-label="Dismiss" onClick=${function () { setMsg(null); }}>×</button></div>` : null}
      ${checksOpen ? h`<div className="st-issues">${checksList || h`<p className="st-f-note">Nothing to check. The form is ready to publish from Share.</p>`}</div>` : null}
      <form className="st-ask" id="st-ask-form" onSubmit=${function (e) { e.preventDefault(); if (cp) { var q0 = ask.prompt.trim(); if (q0.length < 2) return; setAsk({ prompt: '', draft: null }); cp.ask(q0); } else askGo(); }}>
        ${cp && cp.open ? null : h`<label className="st-ask-l" htmlFor="st-ask">Ask the agent</label>
        <input id="st-ask" className="st-in st-ask-in" value=${ask.prompt} placeholder="A lead form for the gift guide with first name and interests…" maxLength="300" onChange=${function (e) { setAsk({ prompt: e.target.value, draft: ask.draft }); }} />
        <${Btn} size="sm" kind="primary" type="submit" id="st-ask-go" disabled=${ask.prompt.trim().length < 2}>Ask<//>`}${cp ? cp.status : null}</form>
      ${ask.draft ? h`<section className="st-agent" id="st-agent-result" aria-label="Proposed form"><header><h3>The Designer drafts “${ask.draft.title}”</h3><span className="st-f-note">${ask.draft.fields.length + ' questions and a permission line. Nothing changes until you choose.'}</span></header>
        <ul className="st-step-d">${ask.draft.fields.map(function (x, i) { return h`<li key=${i}>${L.TYPE_LABEL[x.type] + ': ' + x.label}</li>`; })}</ul>
        <footer><${Btn} size="sm" kind="primary" id="bf-draft-use" onClick=${function () { useDraft('replace'); }}>Use this draft<//><${Btn} size="sm" id="bf-draft-add" onClick=${function () { useDraft('add'); }}>Add its questions<//><${Btn} size="sm" onClick=${function () { setAsk({ prompt: ask.prompt, draft: null }); }}>Discard<//></footer></section>` : null}
      ${narrow ? h`<div className="st-mtabs" role="tablist">${[['form', 'Form'], ['add', 'Add'], ['structure', 'Structure'], ['settings', 'Settings']].map(function (t) { return h`<button key=${t[0]} role="tab" type="button" aria-selected=${mtab === t[0] ? 'true' : 'false'} className=${cx('st-mtab', mtab === t[0] && 'is-on')} onClick=${function () { setMtab(t[0]); }}>${t[1]}</button>`; })}</div>` : null}
      <div className=${cx('st-work', narrow && 'is-narrow', cp && cp.open && 'has-cp')}>
        ${narrow && mtab !== 'add' && mtab !== 'structure' ? null : h`<aside className="st-left" aria-label="Add and structure">${narrow ? null : h`<div className="st-tabs" role="tablist"><button role="tab" type="button" id="st-tab-add" aria-selected=${left === 'add' ? 'true' : 'false'} className=${cx('st-tab', left === 'add' && 'is-on')} onClick=${function () { setLeft('add'); }}>Add</button>
          <button role="tab" type="button" id="st-tab-structure" aria-selected=${left === 'structure' ? 'true' : 'false'} className=${cx('st-tab', left === 'structure' && 'is-on')} onClick=${function () { setLeft('structure'); }}>Structure</button></div>`}
          <div className="st-left-body">${(narrow ? mtab : left) === 'add' ? palette : structure}</div></aside>`}
        ${narrow && mtab !== 'form' ? null : h`<main className="st-center" aria-label="The form"><div className="st-stage bf-stage" onClick=${function () { select(null); }}><div className="st-stage-in">${stage}</div></div>
          <p className="fm-sr" role="status" aria-live="polite">${ann}</p></main>`}
        ${narrow && mtab !== 'settings' ? null : h`<aside className="st-right" aria-label="Settings">${inspector}${checksList && !checksOpen ? h`<div className="st-insp-body">${checksList}</div>` : null}</aside>`}
        ${cp && cp.pane ? cp.pane : null}
      </div>
      ${cp && window.MC.studio.FrameLayer ? h`<${window.MC.studio.FrameLayer} agent=${cp.agent} rootRef=${root} />` : null}
    </div><//>`;
  }

  class Boundary extends React.Component {
    constructor(props) { super(props); this.state = { err: null }; }
    static getDerivedStateFromError(err) { return { err: err }; }
    render() {
      if (this.state.err) return h`<div className="st-root st-crash" role="alert"><p>The form builder hit a problem: ${String(this.state.err && this.state.err.message || this.state.err)}</p><button type="button" className="k-btn k-btn--primary" onClick=${function () { S.closeForm(null); }}>Close the builder</button></div>`;
      return this.props.children;
    }
  }

  /* ---------------- opening and closing ---------------- */
  var mount = null;
  S.openForm = function (opts) {
    opts = opts || {};
    if (mount || (S.isOpen && S.isOpen())) return;
    if (!MC.html || !window.ReactDOM || !FM() || !FM().form(world(), opts.formId) || !P().TryForm) return;
    var host = document.createElement('div'); host.id = 'bf-host'; document.body.appendChild(host);
    if (S._lockApp) S._lockApp(true); else { var appEl = document.getElementById('app'); if (appEl) appEl.setAttribute('inert', ''); }   /* QA G F1: see MC.studio._lockApp */
    var rt = window.ReactDOM.createRoot(host);
    mount = { host: host, root: rt, prev: document.activeElement, onClose: opts.onClose, unsub: S._watchRoute ? S._watchRoute(host) : null };
    window.addEventListener('beforeunload', S._warnUnsaved || function () {});
    rt.render(h`<${Boundary}><${Studio} key=${opts.formId} formId=${opts.formId} /><//>`);
  };
  S.closeForm = function (go) {
    if (!mount) return;
    var m = mount; mount = null; S.dirty = false;
    window.removeEventListener('beforeunload', S._warnUnsaved || function () {});
    try { m.root.unmount(); } catch (e) { /* already gone */ }
    if (m.host.parentNode) m.host.parentNode.removeChild(m.host);
    if (m.unsub) { try { m.unsub(); } catch (e) { /* gone */ } }
    if (S._lockApp) S._lockApp(false); else { var appEl = document.getElementById('app'); if (appEl) appEl.removeAttribute('inert'); }
    if (m.onClose) m.onClose(go);
    if (!go && m.prev && m.prev.focus && document.contains(m.prev)) { try { m.prev.focus(); } catch (e) { /* gone */ } }
  };
  S.formOpen = function () { return !!mount; };
})();
