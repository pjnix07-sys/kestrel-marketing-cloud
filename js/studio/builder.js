/* Marketing Cloud - the builder shell for every word-first content type (SMS, push, social, search ads, display ads, and the types that come next).
   One look, the same three panes as the email studio: Add and Structure on the left, the real frame on the canvas in the middle, the Inspector on the right,
   with the Ask-the-agent bar under the top bar. A content type plugs in with MC.studio.builders.register(kind, spec); the shell owns everything shared:
   undo and redo over `fields`, selection, Structure drag and Alt+Arrow reorder, Delete, the checks from MC.channels lint, the Save path (the same logged
   studio/save action as the canvas studio) and the phone layout. A kind with no registered builder falls back to the old field editor (S.legacy, js/studio/channels.js).

   spec = { label, platforms: [{ id, label }], defaultPlatform,
            structure(fields, ctx) -> [{ id, label, icon?, removable?, movable? (both default true), depth? }],
            palette(fields, ctx)   -> [{ id, label, icon?, note?, disabled?: 'why', add(fields, ctx) -> fields }],
            move(fields, id, dir, ctx) -> fields,  remove(fields, id, ctx) -> fields,
            Frame:     component { doc, fields, platform, selectedId, onSelect(id), onEditText(id, text), dark, set, setPlatform(id), ctx, readOnly, lock, role, images, world }
                       (mark every clickable part with data-bid="<id>")
            Inspector: component { doc, fields, selectedId, set(patchOrFn), world, platform, lock, role, images, ctx }
            // optional
            setText(fields, id, text) -> fields      what onEditText does (default: fields[id] = text)
            fieldPart(field) -> part id              which part a lint issue's `field` belongs to (so a check can select its part)
            defaultSelected, askHint, fieldLabels: { key: 'Plain name' }, testPayload(fields) -> string, frameNote }
   ctx = { world, platform, lock(field) -> 'editable'|'position'|'locked', role: { edit, brand }, images: [{ id, name }] }.
   Shared pieces for builders: MC.studio.builders.ui = { Field, Counter, Meter, Editable, Icon, Btn, Seg, cx, plural, str, clone }. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var S = MC.studio = MC.studio || {};
  var React = window.React;
  if (!React || !MC.html) return;
  var h = MC.html, DOT = String.fromCharCode(183), ELL = String.fromCharCode(8230);
  function CH() { return MC.channels; }
  function str(x) { return typeof x === 'string' ? x : (x === undefined || x === null ? '' : String(x)); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function plural(n, a, b) { return n + ' ' + (n === 1 ? a : (b || a + 's')); }
  function Icon(p) { var I = MC.ui && MC.ui.Icon; return I ? h`<${I} name=${p.name || 'plus'} size=${p.size || 16} />` : null; }
  function Btn(p) { var B = MC.ui && MC.ui.Button; return B ? h`<${B} ...${p}>${p.children}<//>` : h`<button type="button" onClick=${p.onClick} disabled=${p.disabled}>${p.children}</button>`; }
  function dispatch(type, payload) { try { return MC.store.dispatch({ type: type, payload: payload }) || { ok: false, error: 'No response.' }; } catch (e) { return { ok: false, error: String((e && e.message) || e) }; } }
  function useRole() {
    var by = MC.hooks.useUi ? MC.hooks.useUi(function (s) { return s.persona; }) : null, C = MC.catalog;
    return { edit: !C || !C.can || C.can(by, 'copy'), brand: !C || !C.can || C.can(by, 'legal') };
  }
  function imageOptions(world) {
    var A = MC.assets, list = []; try { list = A && A.list ? A.list(world) : []; } catch (e) { list = []; }
    return list.map(function (r) { return { id: r.id, name: r.name || r.alt || r.id }; });
  }

  /* ======================= the registry ======================= */
  var reg = {};
  var B = S.builders = S.builders || {};
  B.register = function (kind, spec) { reg[kind] = spec; return spec; };
  B.get = function (kind) { return reg[kind] || null; };
  B.kinds = function () { return Object.keys(reg); };

  /* ======================= shared pieces ======================= */
  function Counter(p) { return h`<span id=${p.id} className=${cx('ch-count', p.over && 'is-over', p.warn && 'is-warn')} role="status">${p.children}</span>`; }
  // Field: a label, an optional counter, the control, an optional one-line note.
  /* the panel heading already names the selected part: a field label that says the same word is kept for screen readers only */
  function sameAsHeading(label) { var t = MC.studio && MC.studio.bldHeading; return !!t && typeof label === 'string' && label.trim().toLowerCase() === t.trim().toLowerCase(); }
  B.sameAsHeading = sameAsHeading;
  function Field(p) {
    return h`<div className=${cx('ch-field', p.wide && 'is-wide')}><div className="ch-field-h"><label htmlFor=${p.id} className=${sameAsHeading(p.label) ? 'ch-sr' : undefined}>${p.label}</label>${p.count || null}</div>${p.children}
      ${p.note ? h`<p className=${cx('ch-note', p.tone && 'is-' + p.tone)} id=${p.id + '-note'}>${p.note}</p>` : null}</div>`;
  }
  function Meter(p) { return h`<div className=${cx('chn-meter', p.level && 'is-' + p.level)} role="img" aria-label=${p.label || ''}><span style=${{ width: Math.max(0, Math.min(100, p.pct || 0)) + '%' }}></span></div>`; }
  function Seg(p) { var Sg = MC.ui && MC.ui.Segmented; return Sg ? h`<${Sg} size="sm" ...${p} />` : null; }
  function readText(el) { return str(el.innerText !== undefined ? el.innerText : el.textContent).replace(/ /g, ' ').replace(/\n$/, ''); }
  function caretEnd(el) { try { var r = document.createRange(); r.selectNodeContents(el); r.collapse(false); var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); } catch (e) { /* no selection API */ } }

  /* ghost text: when Claude is on, a few words that finish what you are typing appear faintly after a pause (about 800 ms). Tab takes them, Escape drops them.
     The shell provides B.GhostCtx = { on, pathOf(part), suggest(path, value) -> Promise<string>, accept(path, text) } (MC.ui.companion.useBuilder). Without Claude: nothing. */
  var GhostCtx = React.createContext(null);
  function atEnd(el) {
    try {
      if (el.tagName === 'TEXTAREA') return el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
      var s = window.getSelection(); if (!s || !s.rangeCount) return true;
      var r = s.getRangeAt(0); if (!r.collapsed || !el.contains(r.endContainer)) return false;
      var pre = document.createRange(); pre.selectNodeContents(el); pre.setStart(r.endContainer, r.endOffset);
      return pre.toString().replace(/\n$/, '').length === 0;
    } catch (e) { return true; }
  }
  function useGhost(bid, value, editing, getEl, type) {
    var g = React.useContext(GhostCtx), st = React.useState(''), text = st[0], setText = st[1], tok = React.useRef(0), skip = React.useRef(false);
    var path = g && g.on && bid && editing ? g.pathOf(bid, type) : '';
    React.useEffect(function () {
      setText('');
      if (!path) return undefined;
      if (skip.current) { skip.current = false; return undefined; }
      if (Array.from(str(value)).length < 12) return undefined;
      var my = ++tok.current, t = window.setTimeout(function () {
        var el = getEl ? getEl() : null; if (el && !atEnd(el)) return;
        g.suggest(path, value).then(function (c) { if (tok.current === my && c) setText(c); });
      }, 800);
      return function () { window.clearTimeout(t); tok.current++; };
    }, [value, path]);
    return {
      text: text, path: path,
      accept: function (apply) { if (!text) return false; var t = text; skip.current = true; setText(''); apply(str(value) + t); g.accept(path, t); return true; },
      dismiss: function () { if (!text) return false; setText(''); return true; }
    };
  }
  B.GhostCtx = GhostCtx; B.useGhost = useGhost;

  // Editable: text you edit where it sits in the frame. At rest it draws `view` (the way it will look, with chips and cut marks); a click selects the part
  // and swaps in the raw text to type into. Plain text only. Enter ends a one-line edit; Escape leaves. props: value, onChange(text), onSelect(), selected,
  // view(value) -> nodes, multiline, tag, className, label, id, bid, placeholder, readOnly, onEnd
  function Editable(p) {
    var es = React.useState(false), editing = es[0], setEditing = es[1], ref = React.useRef(null), value = str(p.value);
    React.useLayoutEffect(function () {
      if (!editing || !ref.current) return;
      var el = ref.current; if (el.textContent !== value) el.textContent = value; el.focus(); caretEnd(el);
    }, [editing]);
    React.useLayoutEffect(function () { if (editing && ref.current && readText(ref.current) !== value) { ref.current.textContent = value; caretEnd(ref.current); } }, [value]);
    var Tag = p.tag || 'div', ro = !!p.readOnly, cls = cx('bld-ed', p.className, p.selected && 'is-sel', editing && 'is-editing', !value && 'is-empty');
    function start() { if (p.onSelect) p.onSelect(); if (!ro) setEditing(true); }
    var gh = useGhost(p.bid, value, editing && !ro, function () { return ref.current; });
    if (editing && !ro) {
      return h`<${Tag} key="edit" ref=${ref} id=${p.id} className=${cls} data-bid=${p.bid} data-ghost=${gh.text || undefined} aria-description=${gh.text ? 'Suggestion: ' + gh.text + '. Press Tab to accept, Escape to dismiss.' : undefined} contentEditable="plaintext-only" suppressContentEditableWarning=${true} role="textbox" aria-multiline=${p.multiline ? 'true' : 'false'}
        aria-label=${p.label} spellCheck="true"
        onInput=${function (e) { var t = readText(e.currentTarget); if (!p.multiline) t = t.replace(/\n/g, ' '); if (t !== value && p.onChange) p.onChange(t); }}
        onBlur=${function () { setEditing(false); if (p.onEnd) p.onEnd(); }}
        onKeyDown=${function (e) {
          if (e.key === 'Tab' && !e.shiftKey && gh.text) { e.preventDefault(); gh.accept(function (t) { if (p.onChange) p.onChange(p.multiline ? t : t.replace(/\n/g, ' ')); }); return; }
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (gh.dismiss()) return; e.currentTarget.blur(); return; }
          if (e.key === 'Enter' && !p.multiline) { e.preventDefault(); e.currentTarget.blur(); }
        }}
        onPaste=${function (e) { e.preventDefault(); var t = (e.clipboardData || window.clipboardData).getData('text'); if (!p.multiline) t = t.replace(/\s*\n\s*/g, ' '); document.execCommand('insertText', false, t); }}></${Tag}>`;
    }
    return h`<${Tag} key="view" id=${p.id} className=${cls} data-bid=${p.bid} role="button" tabIndex="0" data-sr=${'Edit ' + (p.label || 'text') + (value ? ': ' : ', empty: ')}
      onClick=${function (e) { e.stopPropagation(); start(); }}
      onKeyDown=${function (e) { if ((e.key === 'Enter' || e.key === 'F2') && !e.altKey) { e.preventDefault(); start(); } }}>${value ? (p.view ? p.view(value) : value) : h`<span className="bld-ph">${p.placeholder || 'Write here'}</span>`}</${Tag}>`;
  }
  // Agent presence and pending edits, shared by every builder that opts in (spec.companion). `agent` = { pending: {field: {item}}, presence: {field, label, color}|null, color, keep(fields), drop(fields) }
  // (from MC.ui.companion.useBuilder). AgentTag draws the "Copy is editing" outline around a part while an agent is really working on it; Pending draws a change
  // the agent suggests, inline, as a marked diff with Keep and Drop. Nothing here saves or edits: Keep goes through the shell's own undoable set.
  function AgentTag(p) {
    var pr = p.agent && p.agent.presence;
    if (!pr || pr.field !== p.field) return p.children;
    return h`<div className="bld-agent" style=${{ '--ag': pr.color }} data-agent-for=${p.field}><span className="bld-agent-tag" aria-hidden="true">${pr.label}</span>${p.children}</div>`;
  }
  function Pending(p) {
    var pd = p.agent && p.agent.pending && p.agent.pending[p.field], CP = MC.ui && MC.ui.companion;
    if (!pd || !CP) return p.children;
    var label = p.label || 'text', who = (MC.threads && MC.threads.shortRole) ? MC.threads.shortRole('copy') : 'Agent';
    return h`<div className=${cx('bld-pend', p.className)} style=${{ '--ag': p.agent.color }} role="group" aria-label=${'Suggested change to the ' + label} data-pending=${p.field}>
      <span className="bld-pend-tag">${who} suggests</span>
      <div className="bld-pend-text"><${CP.ChangeText || CP.DiffText} before=${pd.item.before} after=${pd.item.after} /></div>
      <div className="bld-pend-acts"><button type="button" className="bld-pend-keep" onClick=${function (e) { e.stopPropagation(); p.agent.keep([p.field]); }} aria-label=${'Keep the change to the ' + label}>Keep</button>
        <button type="button" className="bld-pend-drop" onClick=${function (e) { e.stopPropagation(); p.agent.drop([p.field]); }} aria-label=${'Drop the change to the ' + label}>Drop</button></div></div>`;
  }
  B.ui = { useGhost: useGhost, GhostCtx: GhostCtx, AgentTag: AgentTag, Pending: Pending, Field: Field, Counter: Counter, Meter: Meter, Editable: Editable, Icon: Icon, Btn: Btn, Seg: Seg, cx: cx, plural: plural, str: str, clone: clone, imageOptions: imageOptions, DOT: DOT, ELL: ELL };

  /* ======================= the checks (from MC.channels lint) ======================= */
  function Checks(p) {
    var res = p.res, fixable = res.issues.filter(function (i) { return i.fix; }).length;
    return h`<section className="ch-checks" id="ch-checks" aria-label="Checks">
      <p className="ch-checks-h"><b>${res.issues.length ? plural(res.counts.error, 'problem') + ', ' + plural(res.counts.warn, 'warning') + (res.counts.info ? ', ' + plural(res.counts.info, 'note') : '') : 'No problems found.'}</b>
        ${fixable ? h`<${Btn} size="sm" kind="secondary" id="ch-fix-all" onClick=${p.onFixAll}>Fix all (${fixable})<//>` : null}</p>
      <ul className="ch-issues">${res.issues.map(function (i) {
        var part = p.partOf ? p.partOf(i) : null;
        return h`<li key=${i.id} className=${'ch-issue is-' + i.severity} data-rule=${i.rule}><span className="ch-issue-t"><b>${i.title}</b> <span>${i.detail}</span></span>
          <span className="ch-issue-a">${part ? h`<${Btn} size="sm" kind="ghost" className="bld-show" onClick=${function () { p.onShow(part); }}>Show<//>` : null}
          ${i.fix ? h`<${Btn} size="sm" kind="secondary" className="ch-fix" id=${'ch-fix-' + i.id} onClick=${function () { p.onFix(i); }}>${i.fix.label}<//>` : null}</span></li>`;
      })}</ul>
      <p className="ch-sim" id="ch-sim">${res.note}</p></section>`;
  }

  /* ======================= the shell ======================= */
  function useNarrow() {
    var q = '(max-width: 899px)', s = React.useState(function () { return !!(window.matchMedia && window.matchMedia(q).matches); }), v = s[0], set = s[1];
    React.useEffect(function () {
      if (!window.matchMedia) return undefined;
      var m = window.matchMedia(q), on = function () { set(m.matches); };
      if (m.addEventListener) m.addEventListener('change', on); else m.addListener(on);
      return function () { if (m.removeEventListener) m.removeEventListener('change', on); else m.removeListener(on); };
    }, []);
    return v;
  }
  function isEditing(t) { return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); }
  function ids(list) { return list.map(function (x) { return x.id; }); }

  // The old field editor, for a kind with no builder yet (S.legacy is defined in js/studio/channels.js).
  var fallbackSpec = {
    legacy: true, label: '', platforms: [], structure: function () { return []; }, palette: function () { return []; },
    move: function (f) { return f; }, remove: function (f) { return f; },
    Frame: function (p) { var L = S.legacy; return L && L.Frame ? h`<${L.Frame} ...${p} />` : null; },
    Inspector: function (p) { var L = S.legacy; return L && L.Inspector ? h`<${L.Inspector} ...${p} />` : null; }
  };

  function ChannelBuilder(p) {
    var world = MC.hooks.useSelect(function (x) { return x; }), role = useRole(), M = S.model, C = CH(), narrow = useNarrow();
    var init = React.useMemo(function () {
      var d = null;
      if (p.designId) { var rec = world.content && world.content.designs && world.content.designs.byId[p.designId]; if (rec) d = M.fromJSON(clone(rec)); }
      if (!d && p.design) d = M.fromJSON(clone(p.design));
      if (!d) d = (p.blank ? null : C.fromTemplate(p.kind, p.template || null, world)) || C.create(p.kind, world, {}, p.name || '');
      if (p.name && !d.name) d.name = p.name;
      return d;
    }, []);
    var hs = React.useState({ doc: init, past: [], future: [], key: null }), hist = hs[0], setHist = hs[1], doc = hist.doc;
    var sv = React.useState(init.id ? M.toJSON(init) : ''), savedJson = sv[0], setSaved = sv[1];
    var ms = React.useState(null), msg = ms[0], setMsg = ms[1];
    var cl = React.useState(false), confirmClose = cl[0], setConfirmClose = cl[1];
    var kind = doc.kind, spec = B.get(kind) || fallbackSpec, flat = !!spec.legacy;
    var ps = React.useState(spec.defaultPlatform || (spec.platforms && spec.platforms[0] && spec.platforms[0].id) || ''), platform = ps[0], setPlatform = ps[1];
    var ds = React.useState(false), dark = ds[0], setDark = ds[1];
    var ss = React.useState(null), sel0 = ss[0], setSel = ss[1];
    var ls = React.useState('add'), left = ls[0], setLeft = ls[1];
    var mt = React.useState('frame'), mtab = mt[0], setMtab = mt[1];
    var pv = React.useState(false), previewing = pv[0], setPreviewing = pv[1];
    var as = React.useState({ prompt: '', proposal: null, question: '' }), ask = as[0], setAsk = as[1];
    var ann = React.useState(''), announce = ann[0], setAnnounce = ann[1];
    var dr = React.useState(null), drag = dr[0], setDrag = dr[1];
    var root = React.useRef(null), focusSel = React.useRef(false);
    var f = doc.fields || {};
    var dirty = M.toJSON(doc) !== savedJson;
    React.useEffect(function () { S.dirty = dirty; return function () { S.dirty = false; }; }, [dirty]);
    var res = React.useMemo(function () { return C.lint(doc, { world: world }); }, [doc, world]);
    var images = React.useMemo(function () { return imageOptions(world); }, [world.assets]);
    // where the caret was in the text you were typing in when you pressed Add: remembered on focus-out, used only if the text is still the same
    var caretRef = React.useRef(null);
    React.useEffect(function () {
      var el = root.current; if (!el) return undefined;
      function note(e) {
        var t = e.target, text = null, pos = -1;
        if (!t || !t.tagName) return;
        if (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && (!t.type || t.type === 'text'))) { text = t.value; pos = t.selectionStart; }
        else if (t.isContentEditable) {
          try { var s = window.getSelection(), r = s && s.rangeCount ? s.getRangeAt(0) : null;
            if (r && t.contains(r.endContainer)) { var pre = document.createRange(); pre.selectNodeContents(t); pre.setEnd(r.endContainer, r.endOffset); pos = pre.toString().length; text = readText(t); } } catch (e2) { /* no selection API */ }
        }
        if (text !== null && pos >= 0) caretRef.current = { text: text, pos: pos };
      }
      el.addEventListener('focusout', note, true);
      return function () { el.removeEventListener('focusout', note, true); };
    }, []);
    var ctx = { world: world, platform: platform, role: role, images: images, lock: function (field) { return C.lockOf(world, kind, field); },
      caretIn: function (text) { var c = caretRef.current; return c && c.text === text && c.pos <= text.length ? c.pos : -1; } };
    var items = React.useMemo(function () { return spec.structure(f, ctx) || []; }, [doc, platform, world]);
    var selId = ids(items).indexOf(sel0) >= 0 ? sel0 : (spec.defaultSelected && ids(items).indexOf(spec.defaultSelected) >= 0 ? spec.defaultSelected : (items[0] ? items[0].id : null));
    var selItem = items.filter(function (x) { return x.id === selId; })[0] || null;
    React.useEffect(function () { if (root.current) root.current.focus(); }, []);
    React.useEffect(function () { if (focusSel.current) { focusSel.current = false; var el = root.current && root.current.querySelector('.bld-part.is-sel .bld-part-b'); if (el) el.focus(); } });

    /* ---- history: every change to `fields` is one step; typing in one field coalesces ---- */
    function commit(fn, key) {
      if (!role.edit) return;
      setHist(function (s) {
        var cur = s.doc.fields, nf = fn(cur);
        if (!nf || JSON.stringify(nf) === JSON.stringify(cur)) return s;
        var co = !!key && s.key === key;
        return { doc: Object.assign({}, s.doc, { fields: nf }), past: co ? s.past : s.past.concat([cur]).slice(-100), future: [], key: key || null };
      });
    }
    function set(patchOrFn) {
      var key = null;
      if (typeof patchOrFn === 'function') commit(patchOrFn);
      else { var ks = Object.keys(patchOrFn); if (ks.length === 1 && typeof patchOrFn[ks[0]] === 'string') key = 'f:' + ks[0]; commit(function (cur) { return Object.assign({}, cur, patchOrFn); }, key); }
    }
    function undo() { setHist(function (s) { if (!s.past.length) return s; var prev = s.past[s.past.length - 1]; return { doc: Object.assign({}, s.doc, { fields: prev }), past: s.past.slice(0, -1), future: s.future.concat([s.doc.fields]), key: null }; }); }
    function redo() { setHist(function (s) { if (!s.future.length) return s; var nx = s.future[s.future.length - 1]; return { doc: Object.assign({}, s.doc, { fields: nx }), past: s.past.concat([s.doc.fields]), future: s.future.slice(0, -1), key: null }; }); }
    function setName(v) { setHist(function (s) { return Object.assign({}, s, { doc: Object.assign({}, s.doc, { name: v }) }); }); }
    function select(id) { setSel(id); setHist(function (s) { return s.key ? Object.assign({}, s, { key: null }) : s; }); }

    /* ---- structure: select, move, remove ---- */
    function stepMove(fields, id, dir) {
      var before = spec.structure(fields, ctx) || [], i = ids(before).indexOf(id), nf = spec.move(fields, id, dir, ctx);
      if (!nf || JSON.stringify(nf) === JSON.stringify(fields)) return null;
      var after = spec.structure(nf, ctx) || [], at = after[i + dir];
      return { fields: nf, id: at && at.movable !== false ? at.id : id };
    }
    function moveBy(id, dir) {
      var r = stepMove(f, id, dir);
      if (!r) { setAnnounce('That part cannot move ' + (dir < 0 ? 'up' : 'down') + ' any further.'); return; }
      commit(function () { return r.fields; }); setSel(r.id); focusSel.current = true;
      var n = (spec.structure(r.fields, ctx) || []); setAnnounce('Moved to place ' + (ids(n).indexOf(r.id) + 1) + ' of ' + n.length + '.');
    }
    function moveTo(id, to) {
      var fields = f, cur = id, i = ids(items).indexOf(id), guard = 0;
      while (i !== to && guard++ < 20) {
        var r = stepMove(fields, cur, to > i ? 1 : -1); if (!r) break;
        fields = r.fields; cur = r.id; i = ids(spec.structure(fields, ctx)).indexOf(cur);
      }
      if (fields !== f) { commit(function () { return fields; }); setSel(cur); }
    }
    function removeId(id) {
      var it = items.filter(function (x) { return x.id === id; })[0], nf = spec.remove(f, id, ctx);
      if (!it || it.removable === false || !nf || JSON.stringify(nf) === JSON.stringify(f)) { setAnnounce('That part cannot be removed.'); return; }
      var at = ids(items).indexOf(id), after = spec.structure(nf, ctx) || [];
      commit(function () { return nf; }); setSel(after[Math.min(at, after.length - 1)] ? after[Math.min(at, after.length - 1)].id : null); focusSel.current = true;
      setAnnounce((it.label || 'The part') + ' removed. Undo brings it back.');
    }
    function addItem(it, quiet) {   // quiet: asked in words, so the selection (and the conversation about it) stays where it is
      if (it.disabled) return;
      var nf = it.add(f, ctx), before = ids(items);
      commit(function () { return nf; });
      var after = spec.structure(nf, ctx) || [], fresh = after.filter(function (x) { return before.indexOf(x.id) < 0; })[0];
      if (fresh && !quiet) { setSel(fresh.id); if (narrow) setMtab('edit'); }
      setAnnounce((it.label || 'Item') + ' added.');
    }
    function editText(id, text) {
      var key = 'e:' + id;
      commit(function (cur) { return spec.setText ? spec.setText(cur, id, text, ctx) : Object.assign({}, cur, (function () { var o = {}; o[id] = text; return o; })()); }, key);
    }

    /* ---- save, close, fixes ---- */
    function save() {
      if (!role.edit) { setMsg({ text: 'Your role can’t edit designs.', tone: 'warn' }); return null; }
      var r = dispatch('studio/save', { design: doc });
      if (!r.ok) { setMsg({ text: r.error, tone: 'crit' }); return null; }
      var id = doc.id || r.created[0], rec = MC.store.getState().content.designs.byId[id];
      if (!doc.id && p.messageId) dispatch('studio/attach', { id: id, to: { kind: 'message', id: p.messageId, channel: kind } });
      var saved = Object.assign({}, doc, { id: id, version: rec.version });
      setHist(function (s) { return Object.assign({}, s, { doc: saved }); }); setSaved(M.toJSON(saved)); setMsg(null); S._toast('Saved.', 'good');   /* QA G F14: the same confirmation in every builder */
      if (cp) { try { cp.onSave(); } catch (e) { /* the review is a courtesy; saving already worked */ } }
      return saved;
    }
    function close(force) { if (!force && dirty) { setConfirmClose(true); return; } S.close(); if (p.onClose) p.onClose(); }
    React.useEffect(function () { S._requestClose = function (why) { if (why === 'escape' && confirmClose) setConfirmClose(false); else close(false); }; return function () { S._requestClose = null; }; });   /* QA G F1/F14: leaving by the palette or Back asks first */
    function applyFix(i) { commit(function (cur) { return C.applyFix(Object.assign({}, doc, { fields: cur }), i).fields; }); setMsg({ text: i.fix.label + ': done. Undo brings it back; Save to keep it.', tone: 'info' }); }
    function fixAll() { var r = C.fixAll(doc, { world: world }); commit(function () { return r.doc.fields; }); setMsg({ text: 'Fixed ' + plural(r.applied.length, 'problem') + '. Save to keep it.', tone: 'info' }); }
    function partOf(i) { var id = spec.fieldPart && i.field ? spec.fieldPart(i.field) : null; return id && ids(items).indexOf(id) >= 0 ? id : null; }
    function showPart(id) { select(id); if (narrow) setMtab('edit'); }

    /* ---- the companion (opt-in with spec.companion, js/ui/companion.js): the agent beside you, presence and pending edits on the frame ---- */
        function lintIssues() {   // the builder's own checks, as the reviewer's findings: each with the fields as they would be after its fix
      return res.issues.map(function (i) {
        var after = null; if (i.fix) { try { after = C.applyFix(doc, i).fields; } catch (e) { after = null; } }
        return { id: i.id, severity: i.severity, rule: i.rule, title: i.title, detail: i.detail, field: i.field, part: partOf(i) || (spec.fieldPart && i.field ? spec.fieldPart(i.field) : '') || '', fixLabel: i.fix ? i.fix.label : '', after: after };
      });
    }
    var CPN = MC.ui && MC.ui.companion, cp = spec.companion && CPN && CPN.useBuilder ? CPN.useBuilder({ world: world, kind: kind, doc: doc, spec: spec, selId: selId, selLabel: selItem ? selItem.label : '', fields: f, commit: function (fn) { commit(fn); }, select: showPart, announce: setAnnounce, lintIssues: lintIssues }) : null;

    /* ---- QA lane G: what the one agent can do to this design when asked in words (undo, redo, add a link, add their first name), the same as the buttons ---- */
    function insertToken(kind) {
      var what = kind === 'link' ? 'link' : 'first name', noun = spec.noun || 'message', pal = (spec.palette(f, ctx) || []).filter(function (x) { return x.id === kind; })[0];
      if (!role.edit) return { ok: false, text: 'Your role can look at designs but not change them.' };
      if (pal) {
        if (pal.disabled) return { ok: false, text: 'The ' + what + ' is already in the ' + noun + '. Select it in the Structure list to change it.' };
        var t0 = str(f.text), at = ctx.caretIn(t0), mid = at > 0 && at < t0.length;
        addItem(pal, true);
        return { ok: true, text: 'Added ' + (kind === 'link' ? 'the link' : 'their first name') + (mid ? ' where your cursor was' : (kind === 'link' ? ' at the end of the ' + noun : ' as a greeting at the start')) + (kind === 'name' ? ', with “there” for when we do not know it' : ', counted as a short link') + '. Undo takes it out.' };
      }
      if (kind === 'link' && kind0 === 'social') {
        var cap0 = str(f.text), url = C.linkFor ? C.linkFor(world) : '';
        if (!url) return { ok: false, text: 'I do not have a link to add yet. Paste the address into the caption.' };
        if (cap0.indexOf(url) >= 0) return { ok: false, text: 'The link is already in the caption.' };
        var at2 = ctx.caretIn(cap0), mid2 = at2 > 0 && at2 < cap0.length, nt = mid2 ? cap0.slice(0, at2).replace(/\s*$/, ' ') + url + (/^[\s.,!?;:]/.test(cap0.slice(at2)) ? '' : ' ') + cap0.slice(at2) : (cap0 + ' ' + url).trim();
        commit(function (cur) { return Object.assign({}, cur, { text: nt }); });
        return { ok: true, text: 'Added the link ' + url + (mid2 ? ' where your cursor was' : ' at the end of the caption') + '. Undo takes it out.' };
      }
      if (kind === 'link') return { ok: false, text: kind0 === 'push' ? 'A push notification always has its link: it is where a tap goes. Select “Where a tap goes” in the Structure list to change it.' : 'Ads link to their final address, not from the words. Select “Address and path” in the Structure list to change it.' };
      return { ok: false, text: (/^[aeiou]/i.test(spec.noun || 'message') ? 'An ' : 'A ') + (spec.noun || 'message') + ' here does not take a first-name merge field. Use an SMS or an email for a greeting with their name.' };
    }
    var kind0 = kind;
    var undoNote = ' Say redo, or press Ctrl+Y, to bring it back.';
    var ops = { canUndo: hist.past.length > 0, canRedo: hist.future.length > 0, insert: insertToken,
      undo: function () { undo(); return { ok: true, text: 'Undid your last change to this ' + (spec.noun || 'message') + '.' + undoNote }; },
      redo: function () { redo(); return { ok: true, text: 'Brought the change back.' }; } };
    if (cp) S.bindOps(cp, ops);

    /* ---- the Ask-the-agent bar: the sentence goes to the drafter and comes back as a proposal you accept ---- */
    function askAgent() {
      var brief = ask.prompt.trim(); if (!brief) return;
      if (cp) { setAsk(Object.assign({}, ask, { prompt: '', proposal: null, question: '' })); cp.ask(brief); return; }   // the thread in the pane answers; the bar is where you start it
      var d = null, q = '';
      try { d = C.draftFromBrief(world, kind, brief); q = (C.lastQuestion && (C.lastQuestion.text || C.lastQuestion)) || ''; } catch (e) { d = null; }
      if (!d) { setAsk(Object.assign({}, ask, { proposal: null, question: typeof q === 'string' && q ? q : 'The agent needs a little more: say what the message is about and the offer, if there is one.' })); return; }
      var labels = spec.fieldLabels || {}, changes = [];
      Object.keys(d.fields || {}).forEach(function (k) {
        if (JSON.stringify(d.fields[k]) === JSON.stringify(f[k])) return;
        var show = function (v) { var t = typeof v === 'string' ? v : (v === undefined || v === null || v === '' ? 'empty' : (Array.isArray(v) ? plural(v.length, 'item') : JSON.stringify(v))); return t.length > 90 ? t.slice(0, 89) + ELL : t; };
        changes.push({ key: k, label: labels[k] || k.replace(/([A-Z])/g, ' $1').toLowerCase(), before: show(f[k]), after: show(d.fields[k]) });
      });
      setAsk(Object.assign({}, ask, { proposal: { fields: d.fields, name: d.name, changes: changes }, question: '' }));
    }
    function applyProposal() {
      var pr = ask.proposal; if (!pr) return;
      commit(function (cur) { return Object.assign({}, cur, pr.fields); });
      if (pr.name && !doc.name) setName(pr.name);
      setAsk({ prompt: '', proposal: null, question: '' }); setMsg({ text: 'The agent’s draft is in. Undo brings your version back; Save to keep it.', tone: 'info' });
    }

    function onKeyDown(e) {
      var mod = e.ctrlKey || e.metaKey, k = e.key, edit = isEditing(e.target);
      if (mod && k.toLowerCase() === 's') { e.preventDefault(); save(); return; }
      if (k === 'Escape') {   /* QA G F14: Escape closes the builder, asking first when there are unsaved changes */
        var tg = e.target;
        if (edit) { if (tg && tg.blur && !(tg.closest && tg.closest('#cp-pane-builder'))) { tg.blur(); if (root.current) root.current.focus(); } return; }
        if (e.defaultPrevented || (tg && tg.closest && tg.closest('.k-drawer'))) return;
        if (confirmClose) { setConfirmClose(false); return; }
        if (previewing) return;
        e.preventDefault(); close(false); return;
      }
      if (mod && !edit && (k.toLowerCase() === 'z' || k.toLowerCase() === 'y')) { e.preventDefault(); if (k.toLowerCase() === 'y' || e.shiftKey) redo(); else undo(); return; }
      if (e.altKey && !edit && (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight') && selId) { e.preventDefault(); moveBy(selId, k === 'ArrowUp' || k === 'ArrowLeft' ? -1 : 1); return; }
      if ((k === 'Delete' || k === 'Backspace') && !edit && selId && !mod && !e.altKey && e.target.closest && e.target.closest('.bld-part, .bld-canvas, .bld-stage')) { e.preventDefault(); removeId(selId); }
    }

    var blocked = res.counts.error, att = null;
    var attached = doc.id && world.content.designs.byId[doc.id] && world.content.designs.byId[doc.id].attached; att = attached && attached.kind === 'message' ? MC.content.message(world, attached.id) : null;
    var fprops = { doc: doc, fields: f, platform: platform, selectedId: selId, onSelect: select, onEditText: editText, dark: dark, set: set, setPlatform: setPlatform, ctx: ctx, readOnly: !role.edit, lock: ctx.lock, role: role, images: images, world: world, f: f, agent: cp ? cp.agent : null };
    var Frame = spec.Frame, Insp = spec.Inspector;
    var sendInfo = spec.testPayload ? spec.testPayload(f) : null;

    /* ---- panes ---- */
    var palette = (spec.palette(f, ctx) || []);
    var addPane = h`<div className="bld-add" id="bld-add"><p className="bld-help">Click to add it to the ${spec.noun || 'message'}.</p>
      <ul className="bld-add-list">${palette.map(function (it) {
        return h`<li key=${it.id}><button type="button" className="bld-add-b" id=${'bld-add-' + it.id} title=${it.label} disabled=${!!it.disabled || !role.edit} aria-describedby=${'bld-add-' + it.id + '-n'} onClick=${function () { addItem(it); }}>
          <span className="bld-add-i" aria-hidden="true"><${Icon} name=${it.icon || 'plus'} /></span><span className="bld-add-t"><b>${it.label}</b><small id=${'bld-add-' + it.id + '-n'}>${it.disabled || it.note || ''}</small></span></button></li>`;
      })}</ul></div>`;
    var structPane = h`<div className="bld-struct" id="bld-struct"><p className="bld-help">Drag to reorder, or select and press Alt with an arrow key. Delete removes.</p>
      <ul className="bld-parts" aria-label="Parts">${items.map(function (it, i) {
        var on = it.id === selId, mv = it.movable !== false;
        return h`<li key=${it.id} className=${cx('bld-part', on && 'is-sel', drag && drag.over === it.id && 'is-over', it.depth && 'is-sub')} style=${it.depth ? { marginLeft: it.depth * 14 + 'px' } : null}
          draggable=${mv && role.edit ? 'true' : 'false'}
          onDragStart=${function (e) { if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', it.id); } catch (x) { /* ok */ } } setDrag({ id: it.id, over: null }); }}
          onDragOver=${function (e) { if (drag && items[i].movable !== false && drag.id !== it.id) { e.preventDefault(); if (drag.over !== it.id) setDrag({ id: drag.id, over: it.id }); } }}
          onDrop=${function (e) { e.preventDefault(); if (drag) moveTo(drag.id, i); setDrag(null); }}
          onDragEnd=${function () { setDrag(null); }}>
          <button type="button" className="bld-part-b" id=${'bld-part-' + it.id} title=${it.label} data-part=${it.id} aria-pressed=${on ? 'true' : 'false'} tabIndex=${on ? 0 : -1}
            onClick=${function () { select(it.id); }}
            onKeyDown=${function (e) {
              if (e.altKey) return;
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); var n = items[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (n) { select(n.id); focusSel.current = true; } }
              else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); var t = items[e.key === 'Home' ? 0 : items.length - 1]; if (t) { select(t.id); focusSel.current = true; } }
            }}>
            ${mv ? h`<span className="bld-grip" aria-hidden="true">${String.fromCharCode(8942)}</span>` : h`<span className="bld-grip is-off" aria-hidden="true"></span>`}
            <span className="bld-part-i" aria-hidden="true"><${Icon} name=${it.icon || 'edit'} size=${14} /></span><span className="bld-part-l">${it.label}</span></button>
          ${on && role.edit ? h`<span className="bld-part-acts">
            ${mv ? h`<button type="button" className="bld-mini" aria-label=${'Move ' + it.label + ' up'} disabled=${i === 0 || items[i - 1].movable === false} onClick=${function () { moveBy(it.id, -1); }}><${Icon} name="arrow-up" size=${14} /></button>
              <button type="button" className="bld-mini" aria-label=${'Move ' + it.label + ' down'} disabled=${i === items.length - 1 || items[i + 1].movable === false} onClick=${function () { moveBy(it.id, 1); }}><${Icon} name="arrow-down" size=${14} /></button>` : null}
            ${it.removable !== false ? h`<button type="button" className="bld-mini" aria-label=${'Remove ' + it.label} onClick=${function () { removeId(it.id); }}><${Icon} name="trash" size=${14} /></button>` : null}</span>` : null}
        </li>`;
      })}</ul></div>`;
    MC.studio.bldHeading = flat ? '' : (selItem ? selItem.label : '');
    var inspector = h`<div className="bld-insp" id="bld-insp">
      ${flat ? null : h`<h2 className="bld-insp-h">${selItem ? selItem.label : 'Nothing selected'}</h2>`}
      ${Insp ? h`<${Insp} ...${fprops} />` : null}
      ${cp && cp.open && cp.agent.pins.length && res.issues.length ? h`<p className="ch-checks-h" id="ch-checks"><button type="button" className="ct-link" id="ch-checks-review" onClick=${function () { MC.ui.companion.setOpen('builder', true); var el = document.querySelector('#cp-pane-builder'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); }}>${plural(res.issues.length, 'check')}, in the review</button></p>`
        : h`<${Checks} res=${res} onFix=${applyFix} onFixAll=${fixAll} partOf=${partOf} onShow=${showPart} />`}
      ${sendInfo !== null && MC.ui.Details ? h`<${MC.ui.Details} id="ch-send" summary="What a test would send"><pre className="ch-json" tabIndex="0">${sendInfo}</pre><p className="ch-note">Nothing is sent from here yet. This is exactly what would go to your own phone.</p><//>` : null}</div>`;
    var vgrid = cp && cp.agent.variants && S.VariantGrid ? h`<${S.VariantGrid} agent=${cp.agent} Frame=${Frame} fprops=${fprops} />` : null;
    var canvas = h`<div className=${cx('bld-stage', vgrid && 'has-variants')} id="bld-stage" onClick=${function () { /* a click on empty canvas keeps the selection */ }}>${vgrid || h`<${Frame} ...${fprops} />`}</div>`;

    var platOpts = (spec.platforms || []).map(function (x) { return { value: x.id, label: x.label }; });
    var phoneTabs = [['frame', 'Preview'], ['add', 'Add'], ['parts', 'Structure'], ['edit', 'Edit']];
    return h`<${GhostCtx.Provider} value=${cp ? cp.ghost : null}><div className=${cx('st-root', 'ch-root', 'bld-root', narrow && 'is-narrow')} ref=${root} tabIndex="-1" role="dialog" aria-modal="true" aria-label="Design studio" data-kind=${kind} onKeyDown=${onKeyDown}>
      <header className="st-top">
        <button type="button" className=${cx('st-close', dirty && 'is-dirty')} id="st-close" aria-label=${dirty ? 'Close the studio. You have unsaved changes' : 'Close the studio'} onClick=${function () { close(false); }}><${Icon} name="arrow-left" /></button>
        <input className="st-name" id="st-name" aria-label="Design name" value=${doc.name} placeholder=${'Untitled ' + M.KIND_LABEL[kind].toLowerCase()} maxLength="80" onChange=${function (e) { setName(e.target.value); }} />
        <span className="st-kind">${M.KIND_LABEL[kind]}${att ? ' ' + DOT + ' from ' + att.name : ''}</span>${dirty ? h`<span className="st-unsaved" id="st-unsaved" role="status">Unsaved changes</span>` : null}
        ${platOpts.length > 1 ? h`<div className="bld-plat"><${Seg} id="bld-platform" label=${spec.platformLabel || 'Device'} options=${platOpts} value=${platform} onChange=${setPlatform} /></div>` : null}
        <div className="st-tools">
          <button type="button" className="st-tool" id="st-undo" aria-label="Undo" title="Undo (Ctrl+Z)" disabled=${!hist.past.length} onClick=${undo}><${Icon} name="undo" /></button>
          <button type="button" className="st-tool" id="st-redo" aria-label="Redo" title="Redo (Ctrl+Y)" disabled=${!hist.future.length} onClick=${redo}><${Icon} name="redo" /></button>
          ${flat ? null : h`<button type="button" className=${cx('st-tool', dark && 'is-on')} id="bld-dark" aria-pressed=${dark ? 'true' : 'false'} aria-label="Dark mode on the phone" title="Show the frame in dark mode" onClick=${function () { setDark(!dark); }}><${Icon} name=${dark ? 'sun' : 'moon'} /></button>`}
        </div>
        <div className="st-actions">
          <button type="button" className=${cx('st-chip', blocked && 'is-bad', !res.issues.length && 'is-ok')} id="st-issues" onClick=${function () { if (narrow) setMtab('edit'); var el = document.getElementById('ch-checks'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'start' }); }}>${res.issues.length ? plural(res.issues.length, 'check') : 'No problems'}</button>
          ${flat ? null : h`<${Btn} size="sm" id="st-preview" onClick=${function () { setPreviewing(true); }}>Preview<//>`}
          <${Btn} size="sm" kind="primary" id="st-save" disabled=${!role.edit} onClick=${save}>${dirty ? 'Save' : 'Saved'}<//>
        </div>
      </header>
      ${confirmClose ? h`<div className="st-bar st-bar--warn" role="alertdialog" aria-label="Unsaved changes"><span>You have changes that are not saved.</span>
        <${Btn} size="sm" kind="primary" onClick=${function () { if (save()) close(true); }}>Save and close<//><${Btn} size="sm" onClick=${function () { close(true); }}>Discard<//><${Btn} size="sm" kind="ghost" onClick=${function () { setConfirmClose(false); }}>Keep editing<//></div>` : null}
      ${msg ? h`<div className=${cx('st-bar', 'st-bar--' + msg.tone)} role=${msg.tone === 'crit' ? 'alert' : 'status'} id="ch-msg"><span>${msg.text}</span><button type="button" className="st-bar-x" aria-label="Dismiss" onClick=${function () { setMsg(null); }}>×</button></div>` : null}
      ${!role.edit ? h`<div className="st-bar st-bar--warn" role="status"><span>Your role can look at designs but not change them.</span></div>` : null}
      ${role.edit ? h`<form className="st-ask" id="st-ask-form" onSubmit=${function (e) { e.preventDefault(); askAgent(); }}>
        ${cp && cp.open ? null : h`<label className="st-ask-l" htmlFor="st-ask">Ask the agent</label>
        <input id="st-ask" className="st-in st-ask-in" value=${ask.prompt} placeholder=${spec.askHint || 'Describe it and the agent drafts it: “a weekend sale on jackets”…'} onChange=${function (e) { setAsk(Object.assign({}, ask, { prompt: e.target.value })); }} />
        <${Btn} size="sm" kind="primary" type="submit" id="st-ask-go" disabled=${!ask.prompt.trim()}>Ask<//>`}${cp ? cp.status : null}</form>` : null}
      ${ask.question ? h`<div className="st-bar st-bar--warn" id="st-ask-q" role="status"><span>${ask.question}</span><button type="button" className="st-bar-x" aria-label="Dismiss" onClick=${function () { setAsk(Object.assign({}, ask, { question: '' })); }}>×</button></div>` : null}
      ${ask.proposal ? h`<section className="st-agent bld-prop" id="st-agent-result" aria-label="The agent’s draft">
        <header><h3>${ask.proposal.changes.length ? 'The agent suggests ' + plural(ask.proposal.changes.length, 'change') : 'No changes'}</h3><span className="st-f-note">Nothing changes until you apply it.</span></header>
        ${ask.proposal.changes.length ? h`<ul className="st-step-d bld-prop-l">${ask.proposal.changes.map(function (c) { return h`<li key=${c.key}><b>${c.label}</b>: <span className="bld-was">${c.before}</span> ${String.fromCharCode(8594)} ${c.after}</li>`; })}</ul>` : null}
        <footer>${ask.proposal.changes.length ? h`<${Btn} size="sm" kind="primary" id="st-agent-apply" onClick=${applyProposal}>Apply<//>` : null}
          <${Btn} size="sm" id="st-agent-discard" onClick=${function () { setAsk(Object.assign({}, ask, { proposal: null })); }}>${ask.proposal.changes.length ? 'Discard' : 'Close'}<//></footer></section>` : null}
      <p className="bld-live" role="status" aria-live="polite">${announce}</p>
      ${narrow && !flat ? h`<div className="st-mtabs" role="tablist" aria-label="Builder panes">${phoneTabs.map(function (t) { return h`<button key=${t[0]} role="tab" type="button" id=${'bld-mtab-' + t[0]} aria-selected=${mtab === t[0] ? 'true' : 'false'} className=${cx('st-mtab', mtab === t[0] && 'is-on')} onClick=${function () { setMtab(t[0]); }}>${t[1]}</button>`; })}</div>` : null}
      <div className=${cx('st-work', 'bld-work', flat && 'is-flat', narrow && 'is-narrow', cp && cp.open && 'has-cp')}>
        ${flat || narrow ? null : h`<aside className="st-left" aria-label="Add and structure"><div className="st-tabs" role="tablist"><button role="tab" type="button" id="st-tab-add" aria-selected=${left === 'add' ? 'true' : 'false'} className=${cx('st-tab', left === 'add' && 'is-on')} onClick=${function () { setLeft('add'); }}>Add</button>
          <button role="tab" type="button" id="bld-tab-structure" aria-selected=${left === 'structure' ? 'true' : 'false'} className=${cx('st-tab', left === 'structure' && 'is-on')} onClick=${function () { setLeft('structure'); }}>Structure</button></div>
          <div className="st-left-body">${left === 'add' ? addPane : structPane}</div></aside>`}
        ${narrow && !flat && mtab !== 'frame' ? null : h`<main className=${cx('st-center', 'bld-canvas')} aria-label="Frame">${canvas}</main>`}
        ${narrow && !flat && mtab === 'add' ? h`<main className="bld-sheet" aria-label="Add">${addPane}</main>` : null}
        ${narrow && !flat && mtab === 'parts' ? h`<main className="bld-sheet" aria-label="Structure">${structPane}</main>` : null}
        ${(narrow && !flat && mtab !== 'edit') ? null : h`<aside className=${cx('st-right', 'bld-right')} aria-label="Inspector and checks">${inspector}</aside>`}
        ${cp && cp.pane ? cp.pane : null}
      </div>
      ${cp && S.FrameLayer && !flat ? h`<${S.FrameLayer} agent=${cp.agent} rootRef=${root} />` : null}
      ${previewing && MC.ui.Drawer ? h`<${MC.ui.Drawer} open=${true} id="bld-preview" title=${'Preview: ' + M.KIND_LABEL[kind]} width=${520} onClose=${function () { setPreviewing(false); }}>
        <div className="bld-pv"><div className="bld-pv-b">${platOpts.length > 1 ? h`<${Seg} id="bld-pv-platform" label="Device" options=${platOpts} value=${platform} onChange=${setPlatform} />` : null}
        <button type="button" className="k-btn k-btn--secondary k-btn--sm" aria-pressed=${dark ? 'true' : 'false'} onClick=${function () { setDark(!dark); }}>${dark ? 'Light' : 'Dark'}</button></div>
        <div className="bld-stage"><${Frame} ...${Object.assign({}, fprops, { selectedId: null, readOnly: true, onSelect: function () {}, onEditText: function () {} })} /></div></div><//>` : null}
    </div><//>`;
  }
  S.ChannelBuilder = ChannelBuilder;
})();
