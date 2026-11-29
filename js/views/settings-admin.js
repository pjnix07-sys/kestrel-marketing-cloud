/* Marketing Cloud - Settings admin sections (Phase 7 wave 2, lane W6; docs/GAPS-PLAN.md F22): Roles and permissions (custom roles with a
   permission matrix), Security (IP allowlist, the SSO-ready people model), Data retention, Workspace export and import, Usage and limits.
   The sample workspace keeps roles and retention as logged catalog actions (MC.admin: admin/role, admin/retention); a real workspace reads and
   writes server/src/admin.js through MC.api, where the server enforces them. The Data and Deliverability Steward answers "what would retention
   delete?" (js/core/admin.js). js/views/settings.js calls MC.settingsAdmin.register(MC.settings). */
(function () {
  'use strict';
  var MC = window.MC = window.MC || {};
  var React = window.React, useState = React.useState, useEffect = React.useEffect;
  var SA = MC.settingsAdmin = MC.settingsAdmin || {};

  function html() { return MC.html.apply(null, arguments); }
  function cx() { var o = []; for (var i = 0; i < arguments.length; i++) if (arguments[i]) o.push(arguments[i]); return o.join(' '); }
  function U(n) { return MC.ui[n]; }
  function Btn(p) { return html`<${U('Button')} ...${p}>${p.children}<//>`; }
  function num(n) { return MC.fmt && MC.fmt.num ? MC.fmt.num(Math.round(n)) : String(Math.round(n)); }
  function toast(t, tone) { try { MC.uiStore.addToast({ text: t, tone: tone || 'neutral' }); } catch (e) { /* no ui */ } }
  function AD() { return MC.admin; }
  function worldNow() { return MC.store.getState(); }
  function dl(name, text, type) {
    try { var b = new Blob([text], { type: type || 'application/json' }), u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 2000); } catch (e) { /* no download */ }
  }
  function useLoad(fn, deps) {
    var st = useState({ loading: true, data: null, error: null }), s = st[0], set = st[1], tk = useState(0), t = tk[0], setT = tk[1];
    useEffect(function () {
      var live = true;
      Promise.resolve().then(fn).then(function (d) { if (live) set({ loading: false, data: d, error: null }); }, function (e) { if (live) set({ loading: false, data: null, error: e && e.message ? e.message : 'That didn’t load.' }); });
      return function () { live = false; };
    }, (deps || []).concat([t]));
    return { loading: s.loading, data: s.data, error: s.error, reload: function () { setT(t + 1); } };
  }
  function Err(p) { return p.error ? html`<p className="st-err" role="alert">${p.error}</p>` : null; }
  function Note(p) { return p.msg ? html`<p className=${cx('ad-msg', p.msg.ok ? 'is-good' : 'is-crit')} role="status" id=${p.id}>${p.msg.text}</p>` : null; }
  function api(method, path, body, ws) { return MC.api.request(method, path, { workspace: ws, body: body }); }
  function useAdminSlice() { return MC.hooks.useSelect(function (w) { return w ? w.admin : null; }); }
  function SampleOnly(p) { return html`<p className="st-quiet ad-sample">${p.text}</p>`; }

  /* ======================= Roles and permissions ======================= */
  function Matrix(p) {
    return html`<div className="st-table-wrap ad-matrix"><table className="st-table" id="ad-matrix"><caption className="k-sr">What each role can do</caption>
      <thead><tr><th scope="col">Can they…</th>${p.roles.map(function (r) { return html`<th scope="col" key=${r.id}>${r.name}${r.builtin ? '' : html`<span className="ad-tag">custom</span>`}</th>`; })}</tr></thead>
      <tbody>${AD().PERMS.map(function (pm) {
        return html`<tr key=${pm.id}><th scope="row"><span className="ad-perm">${pm.label}</span><span className="st-quiet ad-perm-t">${pm.text}</span></th>
          ${p.roles.map(function (r) { var on = r.perms.indexOf(pm.id) >= 0; return html`<td key=${r.id} className=${cx('ad-cell', on ? 'is-yes' : 'is-no')} data-perm=${pm.id}><span aria-hidden="true">${on ? '✓' : '–'}</span><span className="k-sr">${on ? 'Yes' : 'No'}</span></td>`; })}</tr>`;
      })}</tbody></table></div>`;
  }
  function RoleEditor(p) {
    var r = p.role, st = useState({ name: r ? r.name : '', perms: r ? r.perms.slice() : ['view'], error: null }), s = st[0], set = st[1];
    var IC = U('InlineConfirm'), cf = useState(false), confirm = cf[0], setConfirm = cf[1];
    function toggle(id) { set(Object.assign({}, s, { perms: s.perms.indexOf(id) >= 0 ? s.perms.filter(function (x) { return x !== id; }) : s.perms.concat([id]) })); }
    function save(e) { e.preventDefault(); Promise.resolve(p.onSave({ id: r ? r.id : undefined, name: s.name, perms: s.perms })).then(function (res) { if (res && res.error) set(Object.assign({}, s, { error: res.error })); }); }
    return html`<form className="ad-form" onSubmit=${save} id="ad-role-form" aria-label=${r ? 'Change role ' + r.name : 'New role'}>
      <label className="ad-label" htmlFor="ad-role-name">Role name</label>
      <input id="ad-role-name" className="k-input" value=${s.name} maxLength="60" placeholder="e.g. Content reviewer" onChange=${function (e) { set(Object.assign({}, s, { name: e.target.value })); }} />
      <fieldset className="ad-checks"><legend className="ad-label">Can do</legend>${AD().PERMS.map(function (pm) {
        return html`<label key=${pm.id} className="ad-check"><input type="checkbox" checked=${s.perms.indexOf(pm.id) >= 0} onChange=${function () { toggle(pm.id); }} /><span><strong>${pm.label}</strong> <span className="st-quiet">${pm.text}</span></span></label>`; })}</fieldset>
      <p className="ad-readback" id="ad-readback" aria-live="polite">${s.name.trim() || 'This role'}: ${AD().describeRole(s.perms)}</p>
      <${Err} error=${s.error} />
      <div className="st-actions"><${Btn} kind="primary" type="submit" id="ad-role-save" disabled=${!s.name.trim()}>${r ? 'Save changes' : 'Create role'}<//>
        <${Btn} kind="ghost" onClick=${p.onCancel}>Cancel<//>
        ${r && IC ? (confirm ? html`<${IC} id="ad-role-del" tone="crit" message="Remove this role? Anyone using it goes back to their built-in role." confirmLabel="Remove" onConfirm=${function () { p.onRemove(r); }} onCancel=${function () { setConfirm(false); }} />`
          : html`<${Btn} kind="ghost" onClick=${function () { setConfirm(true); }}>Remove role<//>`) : null}</div>
    </form>`;
  }
  function RoleAssign(p) {   // real workspaces: which access holds which custom role
    var q = useLoad(function () { return MC.api.get('/api/tokens', null, { workspace: p.ws }); }, [p.ws, p.roles.length]), ms = useState(null), msg = ms[0], setMsg = ms[1];
    if (q.loading && !q.data) return html`<p className="st-quiet">Loading…</p>`;
    if (q.error || !q.data) return null;
    function assign(t, roleId) { api('POST', '/api/admin/tokens/' + t.id + '/role', { roleId: roleId || null }, p.ws).then(function (r) { setMsg(r.ok ? { ok: true, text: 'Saved. ' + (t.label || 'That access') + ' now follows the role.' } : { ok: false, text: r.error }); q.reload(); }); }
    return html`<div className="st-block"><h3 className="st-h3">Who has which role</h3>
      <ul className="st-people">${q.data.map(function (t) {
        var cr = p.roles.filter(function (r) { return !r.builtin; });
        return html`<li key=${t.id} className="st-person"><div className="st-ws-main"><span className="st-ws-name">${t.label || t.role}</span><span className="st-quiet">Built-in: ${t.role}</span></div>
          ${t.role === 'owner' ? html`<span className="st-quiet">Owners can’t be limited</span>` : html`<label className="k-sr" htmlFor=${'ad-as-' + t.id}>Custom role for ${t.label}</label>
          <select id=${'ad-as-' + t.id} className="k-input ad-select" value=${t.custom_role_id || ''} onChange=${function (e) { assign(t, e.target.value); }}><option value="">Built-in only</option>${cr.map(function (r) { return html`<option key=${r.id} value=${r.id}>${r.name}</option>`; })}</select>`}</li>`; })}</ul>
      <${Note} msg=${msg} id="ad-assign-msg" /></div>`;
  }
  function RolesSection(p) {
    var Sec = MC.settings.Section, ws = p.workspace, sample = ws.kind === 'sample';
    useAdminSlice();
    var ed = useState(null), editing = ed[0], setEditing = ed[1], ms = useState(null), msg = ms[0], setMsg = ms[1];
    var q = useLoad(function () { return sample ? null : MC.api.get('/api/admin/roles', null, { workspace: ws.id }); }, [ws.id]);
    var custom = sample ? AD().roles(worldNow()) : ((q.data && q.data.roles) || []).map(function (r) { return { id: r.id, name: r.name, perms: r.perms }; });
    var roles = AD().BUILTIN.map(function (b) { return Object.assign({ builtin: true }, b); }).concat(custom);
    function save(v) {
      if (sample) { var r = MC.store.dispatch({ type: 'admin/role', payload: { id: v.id, name: v.name, perms: v.perms } }); if (!r.ok) return { error: r.error }; setEditing(null); setMsg({ ok: true, text: 'Saved the role “' + v.name + '”.' }); return null; }
      return api('POST', '/api/admin/roles', v, ws.id).then(function (r) { if (!r.ok) return { error: r.error }; setEditing(null); setMsg({ ok: true, text: 'Saved the role “' + v.name + '”.' }); q.reload(); return null; });
    }
    function remove(r) {
      if (sample) { MC.store.dispatch({ type: 'admin/roleRemove', payload: { id: r.id } }); setEditing(null); return; }
      api('DELETE', '/api/admin/roles/' + r.id, undefined, ws.id).then(function (x) { if (x.ok) { setEditing(null); q.reload(); } else setMsg({ ok: false, text: x.error }); });
    }
    return html`<${Sec} id="roles" title="Roles and permissions" sample=${sample} lede="Decide who can do what. Built-in roles are fixed; make your own for a content reviewer, an analyst or an agency.">
      <${Err} error=${q.error} />
      <div className="st-block"><${Matrix} roles=${roles} />
        ${sample ? html`<p className="st-quiet">In the sample, roles are the matrix and the plain readback; in your own workspace the server enforces them on every request.</p>` : null}</div>
      <div className="st-block">
        ${editing ? html`<${RoleEditor} key=${editing === 'new' ? 'new' : editing.id} role=${editing === 'new' ? null : editing} onSave=${save} onCancel=${function () { setEditing(null); }} onRemove=${remove} />`
          : html`<div className="st-actions"><${Btn} kind="primary" id="ad-role-new" onClick=${function () { setEditing('new'); setMsg(null); }}>New role<//></div>
            ${custom.length ? html`<ul className="st-people" aria-label="Custom roles">${custom.map(function (r) { return html`<li key=${r.id} className="st-person"><div className="st-ws-main"><span className="st-ws-name">${r.name}</span><span className="st-quiet">${AD().describeRole(r.perms)}</span></div>
              <${Btn} kind="secondary" size="sm" id=${'ad-role-edit-' + r.id} onClick=${function () { setEditing(r); setMsg(null); }}>Change<//></li>`; })}</ul>` : html`<p className="st-quiet">No custom roles yet.</p>`}`}
        <${Note} msg=${msg} id="ad-role-msg" />
      </div>
      ${sample ? null : html`<${RoleAssign} ws=${ws.id} roles=${roles} />`}
    <//>`;
  }

  /* ======================= Security ======================= */
  function IpAllow(p) {
    var q = useLoad(function () { return MC.api.get('/api/admin/security', null, { workspace: p.ws }); }, [p.ws]), st = useState({ text: null, force: false, msg: null, lock: false }), s = st[0], set = st[1];
    if (q.loading && !q.data) return html`<p className="st-quiet">Loading…</p>`;
    if (q.error) return html`<${Err} error=${q.error} />`;
    var list = s.text === null ? (q.data.ipAllowlist || []).join('\n') : s.text;
    function save(e) {
      e.preventDefault();
      var items = list.split(/[\s,]+/).filter(Boolean);
      api('PUT', '/api/admin/security', { ipAllowlist: items, confirmLockout: s.force }, p.ws).then(function (r) {
        if (r.ok) { set({ text: null, force: false, lock: false, msg: { ok: true, text: items.length ? 'Saved. Only those addresses can reach this workspace.' : 'Saved. Any address can reach this workspace.' } }); q.reload(); }
        else set(Object.assign({}, s, { text: list, lock: r.status === 409, msg: { ok: false, text: r.error } }));
      });
    }
    return html`<div className="st-block"><h3 className="st-h3">IP allowlist</h3>
      <p className="st-quiet">Leave it empty to allow any address. Add addresses or ranges, one per line, like 203.0.113.0/24. Your address now is <strong>${q.data.yourIp}</strong>.</p>
      <form className="ad-form" onSubmit=${save}><label className="ad-label" htmlFor="ad-ip">Allowed addresses</label>
        <textarea id="ad-ip" className="k-input ad-ta" rows="4" value=${list} onChange=${function (e) { set(Object.assign({}, s, { text: e.target.value })); }}></textarea>
        ${s.lock ? html`<label className="ad-check"><input type="checkbox" checked=${s.force} onChange=${function (e) { set(Object.assign({}, s, { force: e.target.checked })); }} /><span>I understand I could lock myself out.</span></label>` : null}
        <div className="st-actions"><${Btn} kind="primary" type="submit" id="ad-ip-save">Save allowlist<//></div></form>
      <${Note} msg=${s.msg} id="ad-ip-msg" /></div>`;
  }
  function People(p) {
    var q = useLoad(function () { return MC.api.get('/api/admin/people', null, { workspace: p.ws }); }, [p.ws]), st = useState({ email: '', role: 'viewer', msg: null }), s = st[0], set = st[1];
    var sso = useLoad(function () { return MC.api.get('/api/admin/sso', null, { workspace: p.ws }); }, [p.ws]), ss = useState(null), draft = ss[0], setDraft = ss[1];
    function invite(e) { e.preventDefault(); api('POST', '/api/admin/people', { email: s.email, role: s.role }, p.ws).then(function (r) { set(Object.assign({}, s, r.ok ? { email: '', msg: { ok: true, text: 'Added. They’ll be recognised when they sign in.' } } : { msg: { ok: false, text: r.error } })); q.reload(); }); }
    function setStatus(x, status) { api('PATCH', '/api/admin/people/' + x.id, { status: status }, p.ws).then(function () { q.reload(); }); }
    function drop(x) { api('DELETE', '/api/admin/people/' + x.id, undefined, p.ws).then(function () { q.reload(); }); }
    var cfg = draft || sso.data || { provider: '', domain: '', enforce: false };
    function saveSso(e) { e.preventDefault(); api('PUT', '/api/admin/sso', cfg, p.ws).then(function (r) { set(Object.assign({}, s, { msg: r.ok ? { ok: true, text: 'SSO settings saved. They apply once an identity provider is connected.' } : { ok: false, text: r.error } })); setDraft(null); sso.reload(); }); }
    return html`<div className="st-block"><h3 className="st-h3">People</h3>
      <p className="st-quiet">Everyone is known by email. When single sign-on is connected, each person is matched to their identity provider account; nothing external is needed to fill this in.</p>
      ${q.data && q.data.length ? html`<ul className="st-people" aria-label="People">${q.data.map(function (x) {
        return html`<li key=${x.id} className="st-person"><div className="st-ws-main"><span className="st-ws-name">${x.name || x.email}</span><span className="st-quiet">${x.email} · ${x.role} · ${x.status}${x.linked ? ' · sign-in linked' : ''}</span></div>
          <${Btn} kind="ghost" size="sm" onClick=${function () { setStatus(x, x.status === 'suspended' ? 'active' : 'suspended'); }}>${x.status === 'suspended' ? 'Reactivate' : 'Suspend'}<//>
          <${Btn} kind="ghost" size="sm" onClick=${function () { drop(x); }}>Remove<//></li>`; })}</ul>` : html`<p className="st-quiet">No one listed yet.</p>`}
      <form className="ad-form ad-inline" onSubmit=${invite}><label className="ad-label" htmlFor="ad-p-email">Add a person</label>
        <input id="ad-p-email" className="k-input" type="email" placeholder="name@company.com" value=${s.email} onChange=${function (e) { set(Object.assign({}, s, { email: e.target.value })); }} />
        <label className="k-sr" htmlFor="ad-p-role">Role</label><select id="ad-p-role" className="k-input ad-select" value=${s.role} onChange=${function (e) { set(Object.assign({}, s, { role: e.target.value })); }}><option value="viewer">Viewer</option><option value="editor">Editor</option><option value="owner">Owner</option></select>
        <${Btn} kind="secondary" type="submit" id="ad-p-add" disabled=${!s.email.trim()}>Add<//></form>
      <${Note} msg=${s.msg} id="ad-p-msg" />
      <${U('Details')} id="ad-sso" summary="Single sign-on (SSO) settings">
        <form className="ad-form" onSubmit=${saveSso}><label className="ad-label" htmlFor="ad-sso-p">Protocol</label>
          <select id="ad-sso-p" className="k-input ad-select" value=${cfg.provider} onChange=${function (e) { setDraft(Object.assign({}, cfg, { provider: e.target.value })); }}><option value="">None yet</option><option value="saml">SAML</option><option value="oidc">OpenID Connect</option></select>
          <label className="ad-label" htmlFor="ad-sso-d">Company email domain</label><input id="ad-sso-d" className="k-input" value=${cfg.domain} placeholder="example.com" onChange=${function (e) { setDraft(Object.assign({}, cfg, { domain: e.target.value })); }} />
          <label className="ad-check"><input type="checkbox" checked=${!!cfg.enforce} onChange=${function (e) { setDraft(Object.assign({}, cfg, { enforce: e.target.checked })); }} /><span>Require SSO once it’s connected</span></label>
          <div className="st-actions"><${Btn} kind="secondary" type="submit" id="ad-sso-save">Save<//></div></form>
      <//></div>`;
  }
  function SecuritySection(p) {
    var Sec = MC.settings.Section, ws = p.workspace, sample = ws.kind === 'sample';
    return html`<${Sec} id="security" title="Security" sample=${sample} lede="Limit where people can sign in from, and keep a list of who belongs here.">
      ${sample ? html`<${SampleOnly} text="The IP allowlist and the people list are enforced by the backend, so they need a real workspace. Open or create one in Workspace to set them; this is where they live." />`
        : html`<${IpAllow} ws=${ws.id} /><${People} ws=${ws.id} />`}
    <//>`;
  }

  /* ======================= Retention ======================= */
  var KINDS = [['eventsDays', 'Customer events (page views, carts)'], ['sendsDays', 'Message send records'], ['auditDays', 'Audit log'], ['webhooksDays', 'Webhook records'], ['errorsDays', 'Closed error records']];
  function RetentionSection(p) {
    var Sec = MC.settings.Section, ws = p.workspace, sample = ws.kind === 'sample';
    var slice = useAdminSlice(), q = useLoad(function () { return sample ? null : MC.api.get('/api/admin/retention', null, { workspace: ws.id }); }, [ws.id]);
    var cur = sample ? AD().slice(worldNow()).retention : ((q.data && q.data.policy) || {});
    var st = useState({ draft: null, msg: null, preview: null }), s = st[0], set = st[1];
    var d = s.draft || cur;
    function setK(k, v) { var o = Object.assign({}, d); if (v === '') delete o[k]; else o[k] = Number(v); set(Object.assign({}, s, { draft: o })); }
    function save(e) {
      e.preventDefault();
      if (sample) { var r = MC.store.dispatch({ type: 'admin/retention', payload: { policy: d } }); set({ draft: null, preview: null, msg: r.ok ? { ok: true, text: Object.keys(d).length ? 'Saved. Older records are removed on a schedule; consent records are always kept.' : 'Saved. Everything is kept.' } : { ok: false, text: r.error } }); return; }
      api('PUT', '/api/admin/retention', d, ws.id).then(function (r) { set({ draft: null, preview: null, msg: r.ok ? { ok: true, text: 'Saved. Older records are removed every few hours; consent records are always kept.' } : { ok: false, text: r.error } }); q.reload(); });
    }
    function preview() {
      if (sample) { set(Object.assign({}, s, { preview: 'The sample workspace holds 60 days of history, so a policy of 60 days or more removes nothing and a shorter one would trim the oldest days. Nothing is deleted in the sample.' })); return; }
      api('POST', '/api/admin/retention/run', { dryRun: true }, ws.id).then(function (r) { var n = r.ok ? Object.values(r.data.removed).reduce(function (a, b) { return a + b; }, 0) : 0; set(Object.assign({}, s, { preview: r.ok ? 'With the saved policy, ' + num(n) + ' record' + (n === 1 ? '' : 's') + ' would be removed now.' : r.error })); });
    }
    function run() { api('POST', '/api/admin/retention/run', {}, ws.id).then(function (r) { set(Object.assign({}, s, { msg: r.ok ? { ok: true, text: 'Removed ' + num(Object.values(r.data.removed).reduce(function (a, b) { return a + b; }, 0)) + ' old records.' } : { ok: false, text: r.error } })); }); }
    return html`<${Sec} id="retention" title="Data retention" sample=${sample} lede="Keep records only as long as you need them. Leave a box empty to keep that kind forever.">
      <${Err} error=${q.error} />
      <form className="ad-form" onSubmit=${save} id="ad-ret-form" noValidate>${KINDS.map(function (k) {
        return html`<div key=${k[0]} className="ad-ret-row"><label htmlFor=${'ad-ret-' + k[0]}>${k[1]}</label>
          <span><input id=${'ad-ret-' + k[0]} className="k-input ad-num" type="number" min="7" max="3650" value=${d[k[0]] === undefined ? '' : d[k[0]]} placeholder="Keep" onChange=${function (e) { setK(k[0], e.target.value); }} /> days</span></div>`; })}
        <p className="st-quiet">Consent records and suppressions are never deleted by retention: they are your proof.</p>
        <div className="st-actions"><${Btn} kind="primary" type="submit" id="ad-ret-save">Save policy<//><${Btn} kind="secondary" id="ad-ret-preview" onClick=${preview}>What would this remove?<//>
          ${sample ? null : html`<${Btn} kind="ghost" onClick=${run}>Run it now<//>`}</div></form>
      ${s.preview ? html`<p className="ad-msg" role="status" id="ad-ret-preview-text">${s.preview}</p>` : null}
      <${Note} msg=${s.msg} id="ad-ret-msg" />
    <//>`;
  }

  /* ======================= Workspace export and import ======================= */
  function ExportSection(p) {
    var Sec = MC.settings.Section, ws = p.workspace, sample = ws.kind === 'sample', ms = useState(null), msg = ms[0], setMsg = ms[1];
    function exp() {
      if (sample) { var s = AD().slice(worldNow()); dl('workspace-export-sample.json', JSON.stringify({ format: 'mc-workspace-export', version: 1, sample: true, exportedAt: 'sample', admin: { roles: s.roles, retention: s.retention } }, null, 2)); setMsg({ ok: true, text: 'Downloaded the sample’s roles and retention.' }); return; }
      api('GET', '/api/admin/export', undefined, ws.id).then(function (r) { if (!r.ok) { setMsg({ ok: false, text: r.error }); return; } dl('workspace-export.json', JSON.stringify(r.data, null, 2)); setMsg({ ok: true, text: 'Downloaded. It holds settings, roles, field maps and the action log. It never holds credentials or customer records.' }); });
    }
    function imp(e) {
      var f = e.target.files && e.target.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        var b; try { b = JSON.parse(String(rd.result)); } catch (x) { setMsg({ ok: false, text: 'That isn’t a JSON file.' }); return; }
        if (!b || b.format !== 'mc-workspace-export') { setMsg({ ok: false, text: 'That isn’t a workspace export file.' }); return; }
        if (sample) {
          var n = 0, roles = (b.admin && b.admin.roles && b.admin.roles.order) || [];
          roles.forEach(function (id) { var r = b.admin.roles.byId[id]; if (r && MC.store.dispatch({ type: 'admin/role', payload: { name: r.name, perms: r.perms } }).ok) n++; });
          if (b.admin && b.admin.retention && Object.keys(b.admin.retention).length) MC.store.dispatch({ type: 'admin/retention', payload: { policy: b.admin.retention } });
          setMsg({ ok: true, text: 'Imported ' + n + ' role' + (n === 1 ? '' : 's') + ' and the retention policy.' }); return;
        }
        api('POST', '/api/admin/import', { bundle: b }, ws.id).then(function (r) { setMsg(r.ok ? { ok: true, text: 'Imported: ' + r.data.roles + ' roles, ' + r.data.docs + ' saved settings' + (r.data.actions ? ', ' + r.data.actions + ' actions' : '') + (r.data.skipped.length ? '. Skipped: ' + r.data.skipped.join(', ') : '') + '.' } : { ok: false, text: r.error }); });
      };
      rd.readAsText(f); e.target.value = '';
    }
    return html`<${Sec} id="export" title="Export and import" sample=${sample} lede="Take your workspace’s setup with you, or copy it into another workspace.">
      <div className="st-block"><h3 className="st-h3">Workspace file</h3>
        <p className="st-quiet">A JSON file with settings, roles, retention and the action log. Passwords, keys and customer records are never in it. Going live with sending is never carried over.</p>
        <div className="st-actions"><${Btn} kind="primary" id="ad-export" onClick=${exp}>Export workspace<//>
          <label className="k-btn k-btn--secondary k-btn--md ad-file" htmlFor="ad-import">Import a file</label><input id="ad-import" className="k-sr" type="file" accept="application/json,.json" onChange=${imp} /></div>
        <${Note} msg=${msg} id="ad-export-msg" /></div>
      <div className="st-block"><h3 className="st-h3">Audit log</h3><p className="st-quiet">The full log, with filters and a CSV export, is in <a href="#settings/audit" className="st-link" onClick=${function (e) { e.preventDefault(); MC.nav.go('settings', 'audit'); }}>Audit log</a>.</p></div>
    <//>`;
  }

  /* ======================= Usage and limits ======================= */
  function Meter(p) {
    var pct = Math.min(100, p.pct);
    return html`<li className="ad-meter" key=${p.id}><div className="ad-meter-top"><span>${p.label}</span><span className="num">${num(p.used)} of ${num(p.limit)}</span></div>
      <div className=${cx('ad-bar', pct >= 90 && 'is-hot')} role="img" aria-label=${p.label + ': ' + p.pct + ' percent used'}><span style=${{ width: pct + '%' }}></span></div></li>`;
  }
  function LimitsSection(p) {
    var Sec = MC.settings.Section, ws = p.workspace, sample = ws.kind === 'sample';
    var n = MC.hooks.useSelect(function (w) { return w && w.profiles ? w.profiles.n : null; });
    var q = useLoad(function () { return sample ? null : MC.api.get('/api/admin/limits', null, { workspace: ws.id }); }, [ws.id]);
    var items = sample ? [{ id: 'profiles', label: 'Customers', used: n || 0, limit: 50000, pct: Math.round((n || 0) / 500) / 10 }] : ((q.data && q.data.items) || []);
    return html`<${Sec} id="limits" title="Usage and limits" sample=${sample} lede="What you’ve used against the prototype’s fixed ceilings.">
      <${Err} error=${q.error} />
      <ul className="ad-meters" id="ad-limits">${items.map(Meter)}</ul>
      <p className="st-quiet">${sample ? 'The sample has its own small ceilings. ' : ''}No billing is connected; these are fixed limits, not a plan.</p>
    <//>`;
  }

  SA.register = function (S) {
    if (!S || SA._registered === S) return;
    SA._registered = S;
    S.register({ id: 'roles', label: 'Roles and permissions', order: 52, Component: RolesSection });
    S.register({ id: 'security', label: 'Security', order: 53, Component: SecuritySection });
    S.register({ id: 'retention', label: 'Data retention', order: 64, Component: RetentionSection });
    S.register({ id: 'export', label: 'Export and import', order: 66, Component: ExportSection });
    S.register({ id: 'limits', label: 'Usage and limits', order: 82, Component: LimitsSection });
  };
  if (MC.settings && MC.settings.register) SA.register(MC.settings);
})();
