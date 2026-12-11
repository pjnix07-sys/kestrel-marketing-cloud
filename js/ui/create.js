/* Marketing Cloud - the one create picker (Phase 9, lane A: N-2, N-3, G-11).
   SHARED COMPONENT, shipped early for lanes B-E (use it guarded: `MC.create ? MC.create.open('sms', 'text') : old path`).
     MC.create.TYPES                         the one list: Work (Goal, Campaign, Audience, Report) and Content (Message, Email, SMS, Push, Ad,
                                             Form, Site, Landing page, Block). The rail "+", the phone More sheet, Content > New and the palette all read it.
     MC.create.open(typeId, brief?)          opens that type's creator. With a sentence it opens a FILLED DRAFT (channel designs open in the studio,
                                             which is the preview before anything is saved; goals open the Planner with the sentence).
     MC.create.parse(text)                   "new sms 20% off winter layers" -> { type, brief } | null (pure; the palette uses it)
     MC.ui.CreatePicker { onDone, idp, onPick }   the grouped list. Ids: <idp>-new-<type>.
   A creator owned by another lane registers itself as MC.newTypes.<type> = function (brief) {...} and wins over the fallback here. */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  MC.ui = MC.ui || {};
  MC.newTypes = MC.newTypes || {};
  var React = window.React;
  var html = MC.html || (window.htm && window.htm.bind(React.createElement));
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function go(route, focus) { if (MC.nav && MC.nav.go) MC.nav.go(route, focus); }
  function world() { return MC.store && MC.store.getState ? MC.store.getState() : null; }
  function report(e) { if (window.console && console.error) console.error(e); }
  function clip(t, n) { t = String(t || ''); return t.length > n ? MC.util.balanceQuotes(t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…') : t; }

  var TYPES = [
    { id: 'goal', group: 'Work', label: 'Goal', note: 'Say the outcome; the agents plan it', icon: 'goals', words: ['goal'] },
    { id: 'campaign', group: 'Work', label: 'Campaign', note: 'Plan a send or an always-on program', icon: 'campaigns', words: ['campaign'] },
    { id: 'audience', group: 'Work', label: 'Audience', note: 'Who should hear from you', icon: 'audiences', words: ['audience', 'segment'] },
    { id: 'report', group: 'Work', label: 'Report', note: 'A saved question about results', icon: 'analytics', words: ['report'] },
    { id: 'message', group: 'Content', label: 'Message', note: 'Write once; the agents adapt it to every channel', icon: 'email', words: ['message'] },
    { id: 'email', group: 'Content', label: 'Email', note: 'A designed email', icon: 'email', kind: 'email', words: ['email', 'newsletter'] },
    { id: 'sms', group: 'Content', label: 'SMS', note: 'A text with its segment count', icon: 'sms', kind: 'sms', words: ['sms', 'text'] },
    { id: 'push', group: 'Content', label: 'Push', note: 'A lock-screen notification', icon: 'push', kind: 'push', words: ['push'] },
    { id: 'ad', group: 'Content', label: 'Ad', note: 'A Google search ad or a Meta display ad', icon: 'ads', kind: 'ad-search', words: ['ad', 'ads'] },
    { id: 'form', group: 'Content', label: 'Form', note: 'Collect sign-ups and leads', icon: 'inbox', words: ['form'] },
    { id: 'site', group: 'Content', label: 'Site', note: 'Pages with a shared header', icon: 'web', words: ['site', 'website'] },
    { id: 'page', group: 'Content', label: 'Landing page', note: 'A one-page site to send people to', icon: 'web', words: ['page', 'landing page'] },
    { id: 'block', group: 'Content', label: 'Block', note: 'A reusable headline, offer or button', icon: 'layers', words: ['block'] }
  ];
  function typeOf(id) { for (var i = 0; i < TYPES.length; i++) if (TYPES[i].id === id) return TYPES[i]; return null; }

  /* ---- a draft from one sentence, for kinds the studio opens ---- */
  function esc(t) { return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
  function studioDraft(w, kind, brief) {
    var CH = MC.channels, S = MC.studio, M0 = S && S.model;
    if (CH && CH.isChannelKind && CH.isChannelKind(kind)) return CH.draftFromBrief(w, kind, brief);
    if (S && typeof S.draftFromBrief === 'function') { try { var bd = S.draftFromBrief(w, kind, brief); if (bd) return bd; } catch (e) { report(e); } }   /* P9: brief-aware drafts (lane C), never placeholders */
    if (!S || !S.starter || !M0) return null;
    var d = S.starter(kind, M0.brandTokens(w), w, { name: clip(brief, 40) }), first = String(brief).split(/(?<=[.!?])\s+/)[0] || brief, rest = String(brief).slice(first.length).trim(), done = {};
    M0.walk(d, function (n) {
      if (n.type === 'heading' && !done.h) { done.h = 1; d = M0.update(d, n.id, { props: { html: esc(clip(first, 70)) } }); }
      else if (n.type === 'text' && !done.t && rest && M0.plain(n.props.html).length > 20) { done.t = 1; d = M0.update(d, n.id, { props: { html: esc(clip(rest, 200)) } }); }
    });
    return d;
  }
  function openDraft(t, brief) {
    var w = world(), kind = t.kind || t.id === 'inapp' && 'inapp';
    var d = null;
    try { d = studioDraft(w, kind, brief); } catch (e) { report(e); }
    if (d && MC.studio && MC.studio.open) { MC.studio.open({ design: d, kind: kind }); return true; }
    return false;
  }
  function viaContent(id) { go('content', { tab: 'library', create: id }); }

  function open(id, brief) {
    var t = typeOf(id), text = String(brief || '').trim();
    if (!t) return false;
    try {
      /* With a sentence, a landing page is made straight away (before any registered drawer, which would drop the sentence). */
      if (id === 'page' && MC.studio && MC.studio.sitepage && typeof MC.studio.sitepage.newLandingPage === 'function') { if (text) { var lp = MC.studio.sitepage.newLandingPage({ brief: text }); if (lp && lp.ok !== false) return true; } }   /* P9: a landing page is a one-page site */
      var reg = MC.newTypes[id];
      if (typeof reg === 'function') { reg(text); return true; }
      if (id === 'goal') { MC.uiStore.set({ drawer: 'goal', goalPrefill: text || null }); return true; }
      if (id === 'campaign') { go('campaigns', { mode: 'planner', id: null, brief: text || null }); return true; }
      if (id === 'audience') { go('audiences', { tab: 'builder', segmentId: null, brief: text || null }); return true; }
      if (id === 'report') { go('analytics', { tab: 'reports' }); return true; }
      if (t.kind && text && openDraft(t, text)) return true;
      if (id === 'form') { var ct = MC.contentTypes && MC.contentTypes.get('form'); if (ct && typeof ct.create === 'function') { ct.create(text); return true; } }
      viaContent(id === 'ad' ? 'ad' : id);
      return true;
    } catch (e) { report(e); return false; }
  }

  /* ---- "new sms 20% off winter layers", "design an sms ...", "draft a form for gift waitlist" ---- */
  var VERB = '(?:new|create|make|build|add|design|draft|write|start|publish)';
  function parse(text) {
    var s = String(text || '').trim(), m, i, j;
    m = new RegExp('^' + VERB + '\\s+(?:an?\\s+|the\\s+|my\\s+)?(.+)$', 'i').exec(s);
    if (!m) return null;
    var rest = m[1].trim(), low = rest.toLowerCase(), best = null, bestLen = 0;
    for (i = 0; i < TYPES.length; i++) for (j = 0; j < TYPES[i].words.length; j++) {
      var wd = TYPES[i].words[j];
      if ((low === wd || low.indexOf(wd + ' ') === 0 || low.indexOf(wd + ':') === 0) && wd.length > bestLen) { best = TYPES[i]; bestLen = wd.length; }
    }
    if (!best || best.id === 'goal' || best.id === 'audience') return null;   // goals and audiences have their own palette phrases
    var brief = rest.slice(bestLen).replace(/^[\s:]+/, '').replace(/^(?:for|about|of|that|to|saying|announcing)\s+/i, '').trim();
    return { type: best.id, brief: brief };
  }

  MC.create = { TYPES: TYPES, typeOf: typeOf, open: open, parse: parse };

  function ready(t) { return typeof MC.newTypes[t.id] === 'function' || t.id !== 'form' || !!(MC.forms || MC.newTypes.form); }
  MC.ui.CreatePicker = function CreatePicker(p) {
    var Icon = MC.ui.Icon, idp = p.idp || 'app', groups = ['Work', 'Content'];
    return html`<div className="app-menu app-new" role="group" aria-label="Create something new">
      <h2 className="app-menu-heading">New</h2>
      ${groups.map(function (g) {
        return html`<div key=${g} role="group" aria-label=${g} className="app-new-grp"><h3 className="app-new-gh">${g}</h3>
          ${TYPES.filter(function (t) { return t.group === g; }).map(function (t) {
            var ok = ready(t), nid = idp + '-new-' + t.id;
            return html`<button key=${t.id} type="button" className=${cx('app-menu-item', 'app-new-item', t.id === 'goal' && 'is-default')} id=${nid}
                disabled=${!ok} aria-describedby=${ok ? null : nid + '-n'} onClick=${function () { if (p.onDone) p.onDone(); if (p.onPick) p.onPick(t); else open(t.id); }}>
              ${Icon ? html`<${Icon} name=${t.icon} size=${18} />` : null}<span className="app-new-t"><span>${t.label}${t.id === 'goal' ? ' (default)' : ''}</span><span className="app-new-n" id=${nid + '-n'}>${ok ? t.note : 'Not available yet'}</span></span></button>`;
          })}
        </div>`;
      })}
    </div>`;
  };
})();
