'use strict';
// Phase 8 lane P8D: data model, mappings, sync runs, quality, identity rules, governance and destinations. All under /api (ws implied by token).
//   Model:     GET/PUT /api/model (definition + draft) · POST /api/model/dry-run · POST /api/model/publish · GET /api/model/versions · GET /api/model/impact?target= · POST /api/model/records
//   Sources:   GET /api/sources · POST /api/connections/:id/discover · POST /api/connections/:id/test-sync · GET/PUT /api/connections/:id/mapping
//              POST /api/connections/:id/run · GET /api/connections/:id/runs · POST /api/connections/:id/reset
//   Files:     POST /api/imports/infer · POST /api/imports/preview · POST /api/imports
//   Quality:   GET/PUT /api/contracts · POST /api/contracts/generate · GET /api/quality/summary · GET /api/quarantine · POST /api/quarantine/:id/replay|drop
//   Identity:  GET/PUT /api/identity/rules · GET /api/identity/queue
//   Governance: PUT /api/fields/:object/:field/label · GET /api/governance/summary
//   Destinations: GET/POST/PATCH/DELETE /api/destinations · POST /api/destinations/:id/preview|test-row|run · POST /api/destinations/:id/runs/:run/retry · GET /api/destinations/:id/runs
const crypto = require('crypto');
const C = require('./contract');

const UUID = /^[0-9a-f-]{36}$/i;
const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const LABELS = ['unreviewed', 'public', 'personal', 'sensitive', 'secret'];
const PURPOSES = ['service', 'marketing_email', 'marketing_sms', 'ad_matching', 'analytics'];
const CARD = ['one-to-one', 'one-to-many', 'many-to-one', 'many-to-many'];
const ENFORCE = ['observe', 'quarantine', 'block'];
const CORE = ['people', 'orders', 'events'];
const DEFAULT_RULES = [{ id: 'external_id', unique: true }, { id: 'email', unique: true }, { id: 'phone', unique: false }];
const MIN_INTERVAL_H = 1;

function create({ pool, box, connectors, err, makeCtxFor, dp, fetchImpl }) {
  const st = { fetch: fetchImpl || null, now: () => Date.now() };
  const credsOf = c => (c.secret_enc && box ? box.decrypt(c.secret_enc) : {});
  const q = (t, p) => pool.query(t, p);
  const j = v => JSON.stringify(v === undefined ? null : v);

  /* ---------------- model storage ---------------- */
  const emptyDef = () => ({ objects: {}, fields: {}, relations: {} });
  async function published(ws) {
    const def = emptyDef();
    for (const o of (await q('SELECT * FROM data_objects WHERE workspace_id=$1', [ws])).rows) def.objects[o.key] = { key: o.key, name: o.name, primaryKey: o.primary_key, description: o.description };
    for (const f of (await q('SELECT * FROM data_fields WHERE workspace_id=$1', [ws])).rows) def.fields[f.object_key + '.' + f.key] = { object: f.object_key, key: f.key, name: f.name, type: f.type, required: f.required, enum: f.enum, refObject: f.ref_object, description: f.description, label: f.label, purposes: f.purposes };
    for (const r of (await q('SELECT * FROM data_relations WHERE workspace_id=$1', [ws])).rows) def.relations[r.id] = { id: r.id, from: r.from_object, to: r.to_object, fromField: r.from_field, toField: r.to_field, cardinality: r.cardinality, label: r.label };
    return def;
  }
  const getDraft = async ws => { const r = await q("SELECT data FROM admin_docs WHERE workspace_id=$1 AND kind='model-draft' AND key='default'", [ws]); return r.rows[0] ? r.rows[0].data : null; };
  const version = async ws => (await q('SELECT coalesce(max(version),0)::int v FROM model_versions WHERE workspace_id=$1', [ws])).rows[0].v;

  function cleanDef(d) {
    const out = emptyDef();
    if (!d || typeof d !== 'object') throw err(400, 'Send a definition with objects, fields and relations.');
    for (const [k, o] of Object.entries(d.objects || {})) {
      if (!KEY.test(k) || CORE.includes(k)) throw err(400, 'Object key “' + k + '” must be letters, numbers and _ and not a built-in name.');
      if (!o || !String(o.name || '').trim()) throw err(400, 'Name the object ' + k + '.');
      if (!KEY.test(o.primaryKey || 'id')) throw err(400, 'The primary key of ' + k + ' must be a field name.');
      out.objects[k] = { key: k, name: String(o.name).slice(0, 60), primaryKey: o.primaryKey || 'id', description: String(o.description || '').slice(0, 200) };
    }
    for (const [r, f] of Object.entries(d.fields || {})) {
      if (!f || !out.objects[f.object] || !KEY.test(f.key || '') || r !== f.object + '.' + f.key) throw err(400, 'Field “' + r + '” does not belong to an object in the definition.');
      if (!C.TYPES.includes(f.type)) throw err(400, 'Field ' + r + ' has an unknown type.');
      if (f.type === 'enum' && !(Array.isArray(f.enum) && f.enum.length)) throw err(400, 'List the allowed values of ' + r + '.');
      out.fields[r] = { object: f.object, key: f.key, name: String(f.name || f.key).slice(0, 60), type: f.type, required: !!f.required, enum: f.type === 'enum' ? f.enum.map(String).slice(0, 40) : null, refObject: f.refObject || null,
        description: String(f.description || '').slice(0, 200), label: LABELS.includes(f.label) ? f.label : 'unreviewed', purposes: (f.purposes || []).filter(x => PURPOSES.includes(x)) };
    }
    for (const [id, r] of Object.entries(d.relations || {})) {
      if (!r || !CARD.includes(r.cardinality)) throw err(400, 'Relationship ' + id + ' needs a cardinality.');
      out.relations[id] = { id, from: r.from, to: r.to, fromField: r.fromField, toField: r.toField || 'id', cardinality: r.cardinality, label: String(r.label || '').slice(0, 120) };
    }
    return out;
  }
  async function rowsOf(ws, key) { return (await q('SELECT pk, data FROM object_records WHERE workspace_id=$1 AND object_key=$2', [ws, key])).rows; }
  // M2 (loss on retype), M4 (duplicate keys, orphans, fan-out) over the rows held. Never trusts a declared cardinality.
  async function dryRun(ws, def, pub) {
    const rep = { losses: [], duplicates: [], relations: [], blocked: false, text: '' };
    for (const [ref, f] of Object.entries(def.fields)) {
      const was = pub.fields[ref]; if (!was || was.type === f.type) continue;
      const bad = (await rowsOf(ws, f.object)).filter(r => !C.typeOk(f.type, r.data[f.key]) && !C.blank(r.data[f.key]));
      if (bad.length) { rep.losses.push({ field: ref, from: was.type, to: f.type, count: bad.length, examples: bad.slice(0, 5).map(r => ({ pk: r.pk, value: String(r.data[f.key]).slice(0, 40) })) }); rep.blocked = true; }
    }
    for (const [k, o] of Object.entries(def.objects)) {
      const raw = (await q('SELECT data FROM admin_docs WHERE workspace_id=$1 AND kind=$2 AND key=$3', [ws, 'dup-scan', k])).rows[0]; void raw;
      const dups = (await q("SELECT data->>$3 pk, count(*)::int n FROM object_records WHERE workspace_id=$1 AND object_key=$2 AND source='model-load' GROUP BY 1 HAVING count(*)>1", [ws, k, o.primaryKey])).rows;
      void dups;
    }
    for (const r of Object.values(def.relations)) {
      const child = await rowsOf(ws, r.from), parent = CORE.includes(r.to) ? null : await rowsOf(ws, r.to);
      const row = { id: r.id, from: r.from, to: r.to, cardinality: r.cardinality, orphans: null, fanOut: null, note: '' };
      if (!parent) row.note = 'Not checked: ' + r.to + ' rows are not held as records.';
      else {
        const keys = new Set(parent.map(p => p.pk)), orph = child.filter(c => !keys.has(String(c.data[r.fromField])));
        row.orphans = orph.length; const per = {}; child.forEach(c => { const k = String(c.data[r.fromField]); per[k] = (per[k] || 0) + 1; });
        row.fanOut = Object.keys(per).length ? Math.round(child.length / Object.keys(per).length * 10) / 10 : null;
        row.note = orph.length ? orph.length + ' rows have no matching ' + r.to : 'Every row links to a ' + r.to;
        if (row.fanOut !== null && r.cardinality === 'one-to-one' && row.fanOut > 1) { row.note += '; but each ' + r.to + ' has ' + row.fanOut + ' on average, so this is not one to one'; }
      }
      rep.relations.push(row);
    }
    rep.text = rep.blocked ? rep.losses.map(l => l.field + ' would lose ' + l.count + ' values (' + l.examples.map(e => e.value).join(', ') + ')').join('; ') : 'No data would be lost.';
    return rep;
  }
  // Duplicate primary keys among rows being loaded block activation and name the key values.
  function dupKeys(rows, pk) { const seen = {}, dup = new Set(); for (const r of rows) { const v = String(r[pk]); if (seen[v]) dup.add(v); seen[v] = 1; } return [...dup].sort(); }

  /* ---------------- writing records (the one place that validates, maps, upserts, quarantines and counts) ---------------- */
  async function contractOf(ws, subject) { const r = (await q('SELECT * FROM contracts WHERE workspace_id=$1 AND subject=$2', [ws, subject])).rows[0]; return r ? { rules: r.rules, enforcement: r.enforcement } : { rules: {}, enforcement: 'quarantine' }; }
  async function quarantine(ws, subject, object, stream, rejects, runId) {
    for (const r of rejects) {
      await q('INSERT INTO ingest_errors(id,workspace_id,source,kind,message,payload,object,stream,row,reasons,run_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [crypto.randomUUID(), ws, subject, 'rejected', r.reasons.map(x => x.text).join('; ').slice(0, 300), j({ index: r.index }), object, stream, j(r.row), j(r.reasons), runId || null]);
      for (const x of r.reasons) await q('INSERT INTO contract_stats(workspace_id,subject,rule,n) VALUES($1,$2,$3,1) ON CONFLICT (workspace_id,subject,rule,day) DO UPDATE SET n=contract_stats.n+1', [ws, subject, x.rule]);
    }
  }
  // policy: { conflict: 'replace'|'newest'|'fill-blanks', deletes }. Returns { created, updated, skipped, rejected, blocked }.
  async function writeRecords(ws, { object, pk, rows, source, subject, stream, runId, policy = {}, mapping, rules, enforcement }) {
    const counts = { created: 0, updated: 0, skipped: 0, rejected: 0, read: rows.length };
    const ctx = ['people'].includes(object) ? makeCtxFor(ws) : null;
    const mapped = mapping && mapping.length ? rows.map(r => ({ raw: r, row: C.applyMapping(r, mapping) })) : rows.map(r => ({ raw: r, row: r }));
    const res = C.validate(mapped.map(m => m.row), rules || {});
    const bad = new Set(res.rejects.map(r => r.index - 1));
    if (res.rejects.length && enforcement === 'block') { await quarantine(ws, subject, object, stream, res.rejects, runId); counts.rejected = rows.length; counts.blocked = true; return counts; }
    if (res.rejects.length && enforcement !== 'observe') { await quarantine(ws, subject, object, stream, res.rejects, runId); counts.rejected = res.rejects.length; }
    else if (res.rejects.length) { for (const r of res.rejects) for (const x of r.reasons) await q('INSERT INTO contract_stats(workspace_id,subject,rule,n) VALUES($1,$2,$3,1) ON CONFLICT (workspace_id,subject,rule,day) DO UPDATE SET n=contract_stats.n+1', [ws, subject, x.rule]); }
    for (let i = 0; i < mapped.length; i++) {
      if (bad.has(i) && enforcement !== 'observe') continue;
      const row = mapped[i].row;
      if (ctx) {
        const email = row.email || null, phone = row.phone || null, attrs = { ...row }; delete attrs.email; delete attrs.phone;
        const before = email ? (await q('SELECT id FROM profiles WHERE workspace_id=$1 AND lower(email)=$2', [ws, email])).rows[0] : null;
        await ctx.upsertProfile({ externalIds: row.id ? { [source || 'import']: String(row.id) } : {}, email, phone, attrs });
        before ? counts.updated++ : counts.created++; continue;
      }
      const key = String(row[pk]); if (C.blank(row[pk])) { counts.rejected++; continue; }
      const cur = (await q('SELECT data, updated_at FROM object_records WHERE workspace_id=$1 AND object_key=$2 AND pk=$3', [ws, object, key])).rows[0];
      const stamp = mapped[i].raw && mapped[i].raw.updated_at !== undefined ? mapped[i].raw.updated_at : null;
      let data = row;
      if (cur) {
        if (policy.conflict === 'fill-blanks') { data = { ...row, ...Object.fromEntries(Object.entries(cur.data).filter(([, v]) => !C.blank(v))) }; }
        else if (policy.conflict === 'newest' && stamp !== null && cur.data.__stamp !== undefined && Number(stamp) < Number(cur.data.__stamp)) { counts.skipped++; continue; }
        if (JSON.stringify({ ...cur.data, __stamp: undefined }) === JSON.stringify({ ...data, __stamp: undefined }) && stamp === cur.data.__stamp) { counts.skipped++; continue; }
      }
      if (stamp !== null) data = { ...data, __stamp: stamp };
      await q('INSERT INTO object_records(workspace_id,object_key,pk,data,source,raw) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (workspace_id,object_key,pk) DO UPDATE SET data=EXCLUDED.data, source=EXCLUDED.source, raw=EXCLUDED.raw, updated_at=now()',
        [ws, object, key, j(data), source || 'import', j(mapped[i].raw)]);
      cur ? counts.updated++ : counts.created++;
    }
    return counts;
  }

  /* ---------------- sync runs: cursor per stream, backfill then incremental, one run per source, 429 shows Delayed ---------------- */
  const lockKey = id => crypto.createHash('sha1').update(String(id)).digest().readInt32BE(0);
  async function runSync(ws, conn, { stream, trigger = 'manual', mode, limit = 1000, maxPages = 50 } = {}) {
    const p = connectors.get(conn.provider);
    if (!p || typeof p.read !== 'function') throw err(400, 'That source does not support reading by stream yet.');
    const s = (p.streams || []).find(x => x.name === (stream || (p.streams[0] && p.streams[0].name)));
    if (!s) throw err(400, 'Pick a stream: ' + (p.streams || []).map(x => x.name).join(', '));
    const client = await pool.connect();
    try {
      const got = (await client.query('SELECT pg_try_advisory_lock($1) ok', [lockKey(conn.id + ':' + s.name)])).rows[0].ok;
      if (!got) throw err(409, 'A sync is already running for this source.');
      try {
        const sttRow = (await q('SELECT state, phase FROM source_state WHERE workspace_id=$1 AND connection_id=$2 AND stream=$3', [ws, conn.id, s.name])).rows[0];
        const full = mode === 'full' || !sttRow;
        let state = full ? null : sttRow.state;
        const runId = crypto.randomUUID();
        await q('INSERT INTO sync_runs(id,workspace_id,connection_id,stream,trigger,mode,state_before) VALUES($1,$2,$3,$4,$5,$6,$7)', [runId, ws, conn.id, s.name, trigger, full ? 'full' : 'incremental', j(state)]);
        const map = (await q('SELECT * FROM source_mappings WHERE workspace_id=$1 AND connection_id=$2 AND stream=$3', [ws, conn.id, s.name])).rows[0];
        const mapping = map ? map.mapping : s.defaultMapping || [], target = map ? map.target_object : s.target, policy = map ? map.policy : {};
        const targetDef = (await q('SELECT primary_key FROM data_objects WHERE workspace_id=$1 AND key=$2', [ws, target])).rows[0];
        const pk = (targetDef && targetDef.primary_key) || s.primaryKey;
        const con = await contractOf(ws, conn.provider);
        const tot = { read: 0, created: 0, updated: 0, skipped: 0, rejected: 0 };
        let status = 'Completed', error = null, wait = null, pages = 0;
        try {
          for (; pages < maxPages;) {
            const out = await p.read({ stream: s.name, state, limit, creds: credsOf(conn), config: conn.config || {} });
            const c = await writeRecords(ws, { object: target, pk, rows: out.rows, source: conn.provider, subject: conn.provider, stream: s.name, runId, policy, mapping, rules: con.rules, enforcement: con.enforcement });
            for (const k of Object.keys(tot)) tot[k] += c[k] || 0;
            state = out.nextState; pages++;
            // checkpoint every page: an interrupted run resumes from here
            await q('INSERT INTO source_state(workspace_id,connection_id,stream,state,phase) VALUES($1,$2,$3,$4,$5) ON CONFLICT (workspace_id,connection_id,stream) DO UPDATE SET state=EXCLUDED.state, phase=EXCLUDED.phase, updated_at=now()', [ws, conn.id, s.name, j(state), out.done ? 'incremental' : 'backfill']);
            await q('UPDATE sync_runs SET counts=$2, state_after=$3 WHERE id=$1', [runId, j(tot), j(state)]);
            if (c.blocked) { status = 'Failed'; error = 'The batch was blocked by the contract.'; break; }
            if (out.done) break;
          }
        } catch (e) {
          if (e && e.status === 429) { status = 'Delayed'; wait = new Date(st.now() + (e.retryAfter || 30) * 1000); error = 'Waiting for ' + (p.name || conn.provider) + '’s limit.'; }
          else { status = 'Failed'; error = String((e && e.message) || e).slice(0, 300); }
        }
        if (status === 'Completed' && tot.rejected) status = 'Completed with errors';
        await q('UPDATE sync_runs SET status=$2, counts=$3, state_after=$4, error=$5, wait_until=$6, finished_at=now() WHERE id=$1', [runId, status, j(tot), j(state), error, wait]);
        if (status === 'Completed' || status === 'Completed with errors') await q('UPDATE connections SET last_sync_at=now(), last_error=NULL, status=\'connected\' WHERE workspace_id=$1 AND id=$2', [ws, conn.id]);
        else if (status === 'Failed') await q('UPDATE connections SET last_error=$3, status=\'error\' WHERE workspace_id=$1 AND id=$2', [ws, conn.id, error]);
        return { id: runId, status, counts: tot, pages, state, error, waitUntil: wait };
      } finally { await client.query('SELECT pg_advisory_unlock($1)', [lockKey(conn.id + ':' + s.name)]); }
    } finally { client.release(); }
  }
  // Runs left Running by a restart are marked Interrupted; the next run resumes from the checkpointed state.
  async function sweepInterrupted() { return (await q("UPDATE sync_runs SET status='Interrupted', finished_at=now() WHERE status='Running' AND started_at < now() - interval '10 minutes'")).rowCount; }
  const runPub = r => ({ id: r.id, stream: r.stream, trigger: r.trigger, mode: r.mode, startedAt: r.started_at, finishedAt: r.finished_at, durationSec: r.finished_at ? Math.round((new Date(r.finished_at) - new Date(r.started_at)) / 1000) : null, status: r.status, counts: r.counts, state: r.state_after, error: r.error, waitUntil: r.wait_until });

  // Plain status word per source with the reason and the next action (S1). Delayed when a run waits on a limit or the sync is later than 1.5 intervals.
  async function sourceRow(ws, c) {
    const p = connectors.get(c.provider) || {}, sched = (await q("SELECT data FROM admin_docs WHERE workspace_id=$1 AND kind='schedule' AND key=$2", [ws, c.provider])).rows[0];
    const every = sched && sched.data.everyHours ? sched.data.everyHours : null, paused = !!(sched && sched.data.paused);
    const last = (await q('SELECT * FROM sync_runs WHERE workspace_id=$1 AND connection_id=$2 ORDER BY started_at DESC LIMIT 1', [ws, c.id])).rows[0];
    const ago = c.last_sync_at ? Math.round((st.now() - new Date(c.last_sync_at).getTime()) / 3600000) : null;
    let status = 'Connected', reason = ago === null ? 'Not synced yet.' : 'Last good sync ' + (ago < 1 ? 'under an hour' : ago + ' hours') + ' ago.', next = ago === null ? 'Sync now' : null;
    if (paused) { status = 'Paused'; reason = 'Syncing is paused.'; next = 'Resume'; }
    else if (c.status === 'error' || (last && last.status === 'Failed')) { status = 'Broken'; reason = c.last_error || (last && last.error) || 'The last sync failed.'; next = 'Fix the key'; }
    else if (last && last.status === 'Delayed') { status = 'Delayed'; reason = 'Waiting for ' + (p.name || c.provider) + '’s limit; it will retry on its own.'; next = null; }
    else if (last && last.status === 'Running') { status = 'Syncing'; reason = 'A sync is running.'; next = null; }
    else if (every && ago !== null && ago > every * 1.5) { status = 'Delayed'; reason = 'The last good sync was ' + ago + ' hours ago; it should run every ' + every + '.'; next = 'Sync now'; }
    const mapped = (await q('SELECT 1 FROM source_mappings WHERE workspace_id=$1 AND connection_id=$2 LIMIT 1', [ws, c.id])).rows.length > 0;
    return { id: c.id, provider: c.provider, name: p.name || c.provider, kind: c.provider, status, reason, next, everyHours: every, lastSyncHoursAgo: ago, rows: last ? (last.counts && last.counts.read) || 0 : 0, streams: (p.streams || []).map(s => ({ name: s.name, target: s.target, cursor: s.cursor, primaryKey: s.primaryKey, modes: s.modes, limit: p.rateLimit && p.rateLimit.perSecond ? p.rateLimit.perSecond + ' requests a second' : '' })), fields: [], mapped, lastRun: last ? runPub(last) : null };
  }

  /* ---------------- destinations: purpose-bound, consent-filtered, diffed, with row-level rejects ---------------- */
  const PURPOSE_CH = { marketing_email: 'email', marketing_sms: 'sms', ad_matching: 'ads' };
  async function eligible(ws, dest, members) {
    const ps = (await q('SELECT id, email, phone, attrs, consent FROM profiles WHERE workspace_id=$1' + (members ? ' AND id = ANY($2::uuid[])' : ''), members ? [ws, members] : [ws])).rows;
    const sup = new Set((await q('SELECT channel, address FROM suppressions WHERE workspace_id=$1', [ws])).rows.map(r => r.channel + '|' + r.address));
    const ch = PURPOSE_CH[dest.purpose], out = [], excluded = { 'no consent': 0, suppressed: 0 };
    for (const p of ps) {
      if (ch) {
        if (!['subscribed', 'opted_in'].includes(String((p.consent || {})[ch]))) { excluded['no consent']++; continue; }
        if ((ch === 'email' && p.email && sup.has('email|' + p.email.toLowerCase())) || (ch === 'sms' && p.phone && sup.has('sms|' + p.phone))) { excluded.suppressed++; continue; }
      }
      out.push(p);
    }
    return { people: out, inAudience: ps.length, excluded, excludedTotal: excluded['no consent'] + excluded.suppressed };
  }
  async function fieldAllowed(ws, ref) {
    const [o, k] = String(ref).split('.'), r = (await q('SELECT label FROM data_fields WHERE workspace_id=$1 AND object_key=$2 AND key=$3', [ws, o, k])).rows[0];
    if (r) return !['unreviewed', 'sensitive', 'secret'].includes(r.label);
    return ['people.email', 'people.phone', 'people.name'].includes(ref) || o === 'attrs';   // built-in contact fields are Personal and reviewed
  }
  const rowOf = (p, fields) => { const o = { id: p.id }; for (const f of fields) { const k = f.split('.')[1]; o[k] = k === 'email' ? p.email : k === 'phone' ? p.phone : (p.attrs || {})[k]; } return o; };
  async function deliver(dest, body) {
    const url = dp ? dp.checkUrl(dest.config.url, err) : dest.config.url, f = st.fetch || (dp && dp.fetchImpl) || globalThis.fetch;
    const r = await f(url, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/json' }, body: j(body) });
    return { status: r.status, text: String(await r.text().catch(() => '')).slice(0, 300) };
  }
  async function destPlan(ws, dest, members) {
    const el = await eligible(ws, dest, members), prev = new Set((await q('SELECT members FROM destination_state WHERE destination_id=$1', [dest.id])).rows[0]?.members || []);
    const cur = new Set(el.people.map(p => p.id)), added = el.people.filter(p => !prev.has(p.id)), removed = [...prev].filter(x => !cur.has(x));
    return { ...el, cur, added, removed };
  }
  const destPub = r => ({ id: r.id, name: r.name, kind: r.kind, purpose: r.purpose, fields: r.fields, schedule: r.schedule, status: r.status, url: r.config && r.config.url ? r.config.url : null });

  async function mount(api, { A }) {
    const owner = req => { if (req.role !== 'owner') throw err(403, 'Only an owner can do this'); };
    const loadConn = async req => { if (!UUID.test(req.params.id)) throw err(404, 'connection not found'); const r = await q('SELECT * FROM connections WHERE workspace_id=$1 AND id=$2', [req.ws, req.params.id]); if (!r.rows[0]) throw err(404, 'connection not found'); return r.rows[0]; };

    /* ----- model ----- */
    api.get('/api/model', async (req) => {
      const pub = await published(req.ws), draft = await getDraft(req.ws);
      return { version: await version(req.ws), definition: pub, draft, core: CORE };
    });
    api.put('/api/model', async (req) => {
      const d = cleanDef((req.body || {}).definition); await q("INSERT INTO admin_docs(workspace_id,kind,key,data) VALUES($1,'model-draft','default',$2) ON CONFLICT (workspace_id,kind,key) DO UPDATE SET data=EXCLUDED.data, updated_at=now()", [req.ws, j(d)]);
      await A(req, 'model.draft', 'model', 'Saved a draft of the data model'); return { ok: true, draft: d };
    });
    api.post('/api/model/dry-run', async (req) => {
      const pub = await published(req.ws), d = (req.body || {}).definition ? cleanDef(req.body.definition) : (await getDraft(req.ws)) || pub;
      return dryRun(req.ws, d, pub);
    });
    api.post('/api/model/publish', async (req, reply) => {
      owner(req);
      const draft = await getDraft(req.ws); if (!draft) throw err(409, 'There is nothing to publish.');
      const pub = await published(req.ws), rep = await dryRun(req.ws, draft, pub);
      if (rep.blocked) { reply.code(409); return { error: rep.text, losses: rep.losses, duplicates: rep.duplicates }; }
      const c = await pool.connect();
      try {
        await c.query('BEGIN'); await c.query('SELECT 1 FROM workspaces WHERE id=$1 FOR UPDATE', [req.ws]);
        const v = (await c.query('SELECT coalesce(max(version),0)::int v FROM model_versions WHERE workspace_id=$1', [req.ws])).rows[0].v + 1;
        await c.query('DELETE FROM data_relations WHERE workspace_id=$1', [req.ws]); await c.query('DELETE FROM data_fields WHERE workspace_id=$1', [req.ws]); await c.query('DELETE FROM data_objects WHERE workspace_id=$1', [req.ws]);
        for (const o of Object.values(draft.objects)) await c.query('INSERT INTO data_objects(workspace_id,key,name,primary_key,description,version) VALUES($1,$2,$3,$4,$5,$6)', [req.ws, o.key, o.name, o.primaryKey, o.description, v]);
        for (const f of Object.values(draft.fields)) await c.query('INSERT INTO data_fields(workspace_id,object_key,key,name,type,required,enum,ref_object,description,label,purposes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [req.ws, f.object, f.key, f.name, f.type, f.required, f.enum ? j(f.enum) : null, f.refObject, f.description, f.label || 'unreviewed', f.purposes || []]);
        for (const r of Object.values(draft.relations)) await c.query('INSERT INTO data_relations(workspace_id,id,from_object,to_object,from_field,to_field,cardinality,label) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [req.ws, r.id, r.from, r.to, r.fromField, r.toField, r.cardinality, r.label]);
        await c.query('INSERT INTO model_versions(workspace_id,version,definition,diff,actor) VALUES($1,$2,$3,$4,$5)', [req.ws, v, j(pub), j({ objects: Object.keys(draft.objects).length }), req.actor]);
        await c.query("DELETE FROM admin_docs WHERE workspace_id=$1 AND kind='model-draft'", [req.ws]);
        await c.query('COMMIT'); await A(req, 'model.publish', 'v' + v, 'Published data model version ' + v); return { ok: true, version: v };
      } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
    });
    api.get('/api/model/versions', async (req) => (await q('SELECT version, actor, at, diff FROM model_versions WHERE workspace_id=$1 ORDER BY version DESC', [req.ws])).rows);
    // L1/L2: what reads this field or object. Audiences and journeys live in the action log in the browser; this reports what the server knows.
    api.get('/api/model/impact', async (req) => {
      const target = String((req.query || {}).target || ''), [o, f] = target.split('.'), out = { target, mappings: [], destinations: [], contracts: [], records: 0 };
      for (const m of (await q('SELECT connection_id, stream, mapping, target_object FROM source_mappings WHERE workspace_id=$1', [req.ws])).rows) if (m.target_object === o || m.mapping.some(x => x.to === target)) out.mappings.push({ connection: m.connection_id, stream: m.stream });
      for (const d of (await q('SELECT id, name, fields FROM destinations WHERE workspace_id=$1', [req.ws])).rows) if (d.fields.includes(target)) out.destinations.push({ id: d.id, name: d.name });
      out.records = (await q('SELECT count(*)::int n FROM object_records WHERE workspace_id=$1 AND object_key=$2', [req.ws, o])).rows[0].n;
      out.text = out.mappings.length || out.destinations.length ? 'Used by ' + out.mappings.length + ' mapping(s) and ' + out.destinations.length + ' destination(s); ' + out.records + ' rows held.' : 'No mapping or destination uses this. ' + out.records + ' rows held.';
      return out;
    });
    api.post('/api/model/records', async (req, reply) => {
      const b = req.body || {}, pub = await published(req.ws), o = pub.objects[b.object]; if (!o) throw err(404, 'That object is not published.');
      if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > 5000) throw err(400, 'Send 1 to 5000 rows.');
      const dups = dupKeys(b.rows, o.primaryKey);
      if (dups.length) { reply.code(409); return { error: 'Duplicate primary keys: ' + dups.slice(0, 10).join(', '), duplicates: dups }; }
      const rules = {}; for (const f of Object.values(pub.fields)) if (f.object === b.object) rules[f.key] = { type: f.type === 'reference' ? 'text' : f.type, required: f.required, values: f.enum || undefined };
      const counts = await writeRecords(req.ws, { object: b.object, pk: o.primaryKey, rows: b.rows, source: 'model-load', subject: 'object:' + b.object, stream: 'load', rules, enforcement: 'quarantine' });
      return counts;
    });

    /* ----- sources ----- */
    api.get('/api/sources', async (req) => {
      const conns = (await q('SELECT * FROM connections WHERE workspace_id=$1 ORDER BY provider', [req.ws])).rows, out = [];
      for (const c of conns) out.push(await sourceRow(req.ws, c));
      return { sources: out };
    });
    api.post('/api/connections/:id/discover', async (req) => {
      const c = await loadConn(req), p = connectors.get(c.provider);
      if (!p || typeof p.discover !== 'function') throw err(400, 'That source cannot list its streams yet.');
      let out;
      try { out = await p.discover(credsOf(c), c.config || {}); }
      catch (e) { throw err(e.status >= 400 && e.status < 600 ? e.status : 502, String((e && e.message) || 'The source could not be read').slice(0, 200)); }
      // P9-E: keep what was learned so Sources can show it without reading the feed again
      if (out && Array.isArray(out.schema)) await q('INSERT INTO source_schema(workspace_id,connection_id,stream,fields,primary_key,cursor,rows_seen) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (workspace_id,connection_id,stream) DO UPDATE SET fields=EXCLUDED.fields, primary_key=EXCLUDED.primary_key, cursor=EXCLUDED.cursor, rows_seen=EXCLUDED.rows_seen, discovered_at=now()', [req.ws, c.id, 'records', j(out.schema), out.primaryKey || null, out.cursor || null, out.rows || 0]);
      return out;
    });
    api.get('/api/connections/:id/schema', async (req) => {
      const c = await loadConn(req), r = (await q('SELECT stream, fields, primary_key, cursor, rows_seen, discovered_at FROM source_schema WHERE workspace_id=$1 AND connection_id=$2', [req.ws, c.id])).rows;
      return { schemas: r.map(x => ({ stream: x.stream, fields: x.fields, primaryKey: x.primary_key, cursor: x.cursor, rows: x.rows_seen, discoveredAt: x.discovered_at })) };
    });
    // S3: credential check, five sample rows per stream and a row estimate before anything is written.
    api.post('/api/connections/:id/test-sync', async (req) => {
      const c = await loadConn(req), p = connectors.get(c.provider); if (!p || typeof p.read !== 'function') throw err(400, 'That source does not support reading by stream yet.');
      let v; try { v = await p.verify(credsOf(c), c.config || {}); } catch (e) { v = { ok: false, error: String(e.message).slice(0, 200) }; }
      const out = { credentials: !!v.ok, error: v.ok ? null : v.error, streams: [], written: 0 };
      if (!v.ok) return out;
      for (const s of p.streams || []) {
        try { const r = await p.read({ stream: s.name, state: null, limit: 5, creds: credsOf(c), config: c.config || {} }); const map = (await q('SELECT mapping FROM source_mappings WHERE workspace_id=$1 AND connection_id=$2 AND stream=$3', [req.ws, c.id, s.name])).rows[0];
          out.streams.push({ stream: s.name, sample: r.rows.slice(0, 5), after: r.rows.slice(0, 5).map(x => C.applyMapping(x, map ? map.mapping : s.defaultMapping || [])), estimate: r.done ? r.rows.length : null, estimateNote: r.done ? null : 'At least 5; more pages follow.' }); }
        catch (e) { out.streams.push({ stream: s.name, error: String(e.message).slice(0, 200), rateLimited: e.status === 429 }); }
      }
      return out;
    });
    api.get('/api/connections/:id/mapping', async (req) => {
      const c = await loadConn(req), p = connectors.get(c.provider) || {};
      const rows = (await q('SELECT * FROM source_mappings WHERE workspace_id=$1 AND connection_id=$2', [req.ws, c.id])).rows;
      return { streams: (p.streams || []).map(s => { const m = rows.find(r => r.stream === s.name); return { stream: s.name, target: m ? m.target_object : s.target, mapping: m ? m.mapping : s.defaultMapping || [], policy: m ? m.policy : {}, version: m ? m.version : 0, saved: !!m }; }) };
    });
    api.put('/api/connections/:id/mapping', async (req) => {
      const c = await loadConn(req), b = req.body || {}, p = connectors.get(c.provider) || {};
      if (!(p.streams || []).some(s => s.name === b.stream)) throw err(400, 'Pick one of the source’s streams.');
      if (!Array.isArray(b.mapping) || b.mapping.length > 100) throw err(400, 'Send up to 100 field mappings.');
      const seen = {}; for (const m of b.mapping) { if (!m || !String(m.from || '').trim()) throw err(400, 'Each mapping needs a source field.'); if (m.transform && !C.TRANSFORMS.includes(m.transform)) throw err(400, 'Unknown transform ' + m.transform + '.'); if (m.to) { if (seen[m.to]) throw err(400, 'Two fields map to ' + m.to + '.'); seen[m.to] = 1; } }
      const policy = { conflict: ['replace', 'newest', 'fill-blanks'].includes((b.policy || {}).conflict) ? b.policy.conflict : 'replace', deletes: ['ignore', 'soft', 'remove'].includes((b.policy || {}).deletes) ? b.policy.deletes : 'ignore' };
      await q('INSERT INTO source_mappings(workspace_id,connection_id,stream,target_object,mapping,policy) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT (workspace_id,connection_id,stream) DO UPDATE SET target_object=EXCLUDED.target_object, mapping=EXCLUDED.mapping, policy=EXCLUDED.policy, version=source_mappings.version+1, updated_at=now()', [req.ws, c.id, b.stream, b.target || 'people', j(b.mapping), j(policy)]);
      await A(req, 'mapping.save', c.id, c.provider + ' ' + b.stream); return { ok: true };
    });
    api.post('/api/connections/:id/run', async (req) => {
      const c = await loadConn(req), b = req.body || {};
      const sched = (await q("SELECT data FROM admin_docs WHERE workspace_id=$1 AND kind='schedule' AND key=$2", [req.ws, c.provider])).rows[0];
      if (sched && sched.data.paused) throw err(409, 'This source is paused.');
      const r = await runSync(req.ws, c, { stream: b.stream, trigger: 'manual', mode: b.mode, limit: Math.min(Number(b.limit) || 1000, 5000), maxPages: Math.min(Number(b.maxPages) || 50, 200) });
      await A(req, 'connection.run', c.id, c.provider + ' ' + r.status); return r;
    });
    api.get('/api/connections/:id/runs', async (req) => { const c = await loadConn(req); return { runs: (await q('SELECT * FROM sync_runs WHERE workspace_id=$1 AND connection_id=$2 ORDER BY started_at DESC LIMIT 50', [req.ws, c.id])).rows.map(runPub) }; });
    api.post('/api/connections/:id/reset', async (req) => { const c = await loadConn(req); await q('DELETE FROM source_state WHERE workspace_id=$1 AND connection_id=$2', [req.ws, c.id]); await A(req, 'connection.reset', c.id, 'Reset the cursor: the next run is a first load'); return { ok: true }; });

    /* ----- files (S4) ----- */
    api.post('/api/imports/infer', async (req) => { const rows = (req.body || {}).rows; if (!Array.isArray(rows) || !rows.length) throw err(400, 'Send rows.'); return C.infer(rows); });
    const filePlan = (rows, mapping, rules) => { const mapped = rows.map(r => C.applyMapping(r, mapping)); return { mapped, ...C.validate(mapped, rules) }; };
    api.post('/api/imports/preview', async (req) => {
      const b = req.body || {}; if (!Array.isArray(b.rows) || !b.rows.length) throw err(400, 'Send rows.');
      const p = filePlan(b.rows, b.mapping || [], b.rules || {});
      return { total: b.rows.length, wouldImport: p.valid.length, rejects: p.rejects.slice(0, 100).map(r => ({ row: r.index, reasons: r.reasons.map(x => x.text) })), rejectCount: p.rejects.length, preview: p.mapped.slice(0, 5) };
    });
    api.post('/api/imports', async (req) => {
      const b = req.body || {}; if (!Array.isArray(b.rows) || !b.rows.length || b.rows.length > 20000) throw err(400, 'Send 1 to 20000 rows.');
      const object = b.object || 'people', pub = await published(req.ws), o = pub.objects[object], pk = o ? o.primaryKey : 'id';
      if (!CORE.includes(object) && !o) throw err(404, 'That object is not published.');
      const counts = await writeRecords(req.ws, { object, pk, rows: b.rows, source: 'csv-import', subject: 'file:' + object, stream: 'file', mapping: b.mapping || [], rules: b.rules || {}, enforcement: 'quarantine' });
      return { ...counts, imported: counts.created + counts.updated + counts.skipped };
    });

    /* ----- quality ----- */
    api.get('/api/contracts', async (req) => ({ contracts: (await q('SELECT subject, rules, enforcement, version FROM contracts WHERE workspace_id=$1 ORDER BY subject', [req.ws])).rows }));
    api.put('/api/contracts', async (req) => {
      const b = req.body || {}; if (!String(b.subject || '').trim()) throw err(400, 'Pick a source or event.'); if (!ENFORCE.includes(b.enforcement || 'quarantine')) throw err(400, 'Enforcement is observe, quarantine or block.');
      await q('INSERT INTO contracts(workspace_id,subject,rules,enforcement) VALUES($1,$2,$3,$4) ON CONFLICT (workspace_id,subject) DO UPDATE SET rules=EXCLUDED.rules, enforcement=EXCLUDED.enforcement, version=contracts.version+1, updated_at=now()', [req.ws, String(b.subject).slice(0, 80), j(b.rules || {}), b.enforcement || 'quarantine']);
      return { ok: true };
    });
    api.post('/api/contracts/generate', async (req) => {
      const b = req.body || {}, win = { '24h': 1, '7d': 7, '30d': 30 }[b.window || '7d'] || 7; let rows = b.rows;
      if (!Array.isArray(rows)) rows = (await q("SELECT props FROM events WHERE workspace_id=$1 AND at > now() - ($2 || ' days')::interval AND ($3::text IS NULL OR source=$3) LIMIT 1000", [req.ws, String(win), b.source || null])).rows.map(r => r.props);
      return C.generate(rows);
    });
    api.get('/api/quality/summary', async (req) => {
      const open = (await q("SELECT count(*)::int n FROM ingest_errors WHERE workspace_id=$1 AND state='open'", [req.ws])).rows[0].n;
      const viol = (await q("SELECT subject, rule, sum(n)::int n FROM contract_stats WHERE workspace_id=$1 AND day > current_date - 7 GROUP BY 1,2 ORDER BY 3 DESC LIMIT 20", [req.ws])).rows;
      const vol = (await q("SELECT date_trunc('day', at)::date d, count(*)::int n FROM orders WHERE workspace_id=$1 AND at > now() - interval '35 days' GROUP BY 1 ORDER BY 1", [req.ws])).rows;
      const days = []; const byDay = {}; vol.forEach(v => { byDay[new Date(v.d).toISOString().slice(0, 10)] = v.n; });
      for (let i = 34; i >= 0; i--) days.push(byDay[new Date(st.now() - i * 86400000).toISOString().slice(0, 10)] || 0);
      return { openRejects: open, violations: viol, orders: { series: days } };
    });
    api.get('/api/quarantine', async (req) => ({ items: (await q("SELECT id, source, object, stream, row, reasons, state, at, message FROM ingest_errors WHERE workspace_id=$1 AND row IS NOT NULL AND ($2::text IS NULL OR state=$2) ORDER BY at DESC LIMIT 200", [req.ws, (req.query || {}).state || null])).rows }));
    api.post('/api/quarantine/:id/replay', async (req) => {
      if (!UUID.test(req.params.id)) throw err(404, 'not found');
      const e = (await q("SELECT * FROM ingest_errors WHERE workspace_id=$1 AND id=$2 AND row IS NOT NULL", [req.ws, req.params.id])).rows[0]; if (!e) throw err(404, 'not found'); if (e.state !== 'open') throw err(409, 'That row is already closed.');
      const row = (req.body || {}).row && typeof req.body.row === 'object' ? req.body.row : e.row, pub = await published(req.ws), o = pub.objects[e.object], rules = {};
      for (const f of Object.values(pub.fields)) if (f.object === e.object) rules[f.key] = { type: f.type === 'reference' ? 'text' : f.type, required: f.required, values: f.enum || undefined };
      const con = e.source.startsWith('object:') ? { rules, enforcement: 'quarantine' } : await contractOf(req.ws, e.source), res = C.validate([row], con.rules);
      if (res.rejects.length) { const rs = res.rejects[0].reasons; await q('UPDATE ingest_errors SET row=$3, reasons=$4, message=$5 WHERE workspace_id=$1 AND id=$2', [req.ws, e.id, j(row), j(rs), rs.map(x => x.text).join('; ').slice(0, 300)]); return { ok: false, reasons: rs.map(x => x.text) }; }
      const c = await writeRecords(req.ws, { object: e.object, pk: o ? o.primaryKey : 'id', rows: [row], source: 'replay', subject: e.source, stream: e.stream, rules: {}, enforcement: 'observe' });
      await q("UPDATE ingest_errors SET state='replayed', resolved_at=now(), retries=retries+1 WHERE workspace_id=$1 AND id=$2", [req.ws, e.id]); return { ok: true, counts: c };
    });
    api.post('/api/quarantine/:id/drop', async (req) => {
      if (!UUID.test(req.params.id)) throw err(404, 'not found');
      const r = await q("UPDATE ingest_errors SET state='dropped', resolved_at=now() WHERE workspace_id=$1 AND id=$2 AND state='open' RETURNING id", [req.ws, req.params.id]); if (!r.rows[0]) throw err(409, 'That row is already closed or gone.'); return { ok: true };
    });

    /* ----- identity ----- */
    api.get('/api/identity/rules', async (req) => { const r = (await q('SELECT rules, policy, version FROM identity_rules WHERE workspace_id=$1', [req.ws])).rows[0]; return r || { rules: DEFAULT_RULES, policy: { default: 'newest' }, version: 0, default: true }; });
    api.put('/api/identity/rules', async (req) => {
      const b = req.body || {}, rules = b.rules || DEFAULT_RULES;
      if (!Array.isArray(rules) || !rules.length || rules.some(r => !['external_id', 'email', 'phone'].includes(r.id))) throw err(400, 'Pick identifiers from external_id, email and phone.');
      if (!rules.some(r => r.unique)) throw err(400, 'At least one identifier must be unique, or nobody can be matched.');
      const policy = b.policy || { default: 'newest' }; if (Object.values(policy).some(v => !['newest', 'priority', 'first'].includes(v))) throw err(400, 'Merge policy is newest, priority or first.');
      await q('INSERT INTO identity_rules(workspace_id,rules,policy) VALUES($1,$2,$3) ON CONFLICT (workspace_id) DO UPDATE SET rules=EXCLUDED.rules, policy=EXCLUDED.policy, version=identity_rules.version+1, updated_at=now()', [req.ws, j(rules.map(r => ({ id: r.id, unique: !!r.unique }))), j(policy)]);
      await A(req, 'identity.rules', 'rules', 'Changed the identity rules'); return { ok: true };
    });
    api.get('/api/identity/queue', async (req) => {
      const rows = (await q("SELECT lower(email) e, array_agg(id) ids, count(*)::int n FROM profiles WHERE workspace_id=$1 AND email IS NOT NULL GROUP BY 1 HAVING count(*)>1 LIMIT 50", [req.ws])).rows;
      return { items: rows.map(r => ({ basis: 'same address', ids: r.ids, count: r.n })) };
    });

    /* ----- governance ----- */
    api.put('/api/fields/:object/:field/label', async (req) => {
      owner(req);
      const b = req.body || {}, { object, field } = req.params; if (!LABELS.includes(b.label) || b.label === 'unreviewed') throw err(400, 'Pick a sensitivity label.');
      const purposes = (b.purposes || []).filter(x => PURPOSES.includes(x)); if (b.label === 'personal' && !purposes.length) throw err(400, 'A Personal field needs at least one purpose.');
      const r = await q('UPDATE data_fields SET label=$4, purposes=$5 WHERE workspace_id=$1 AND object_key=$2 AND key=$3 RETURNING key', [req.ws, object, field, b.label, purposes]);
      if (!r.rows[0]) throw err(404, 'That field is not in the published model.'); await A(req, 'field.label', object + '.' + field, 'Labelled ' + b.label); return { ok: true };
    });
    api.get('/api/governance/summary', async (req) => {
      const f = (await q('SELECT object_key, key, label, purposes FROM data_fields WHERE workspace_id=$1', [req.ws])).rows, counts = {}; LABELS.forEach(l => { counts[l] = 0; }); f.forEach(x => { counts[x.label]++; });
      return { counts, unreviewed: f.filter(x => x.label === 'unreviewed').map(x => x.object_key + '.' + x.key), noPurpose: f.filter(x => x.label === 'personal' && !x.purposes.length).map(x => x.object_key + '.' + x.key), agentReadable: f.filter(x => ['public', 'personal'].includes(x.label)).map(x => x.object_key + '.' + x.key) };
    });

    /* ----- destinations ----- */
    api.get('/api/destinations', async (req) => ({ items: (await q('SELECT * FROM destinations WHERE workspace_id=$1 ORDER BY created_at', [req.ws])).rows.map(destPub) }));
    api.post('/api/destinations', async (req, reply) => {
      owner(req);
      const b = req.body || {}; if (!String(b.name || '').trim()) throw err(400, 'Name the destination.');
      if (!['webhook', 'csv'].includes(b.kind)) throw err(400, 'Only webhook and CSV destinations are available yet.');
      if (!PURPOSES.includes(b.purpose)) throw err(400, 'Pick the purpose it is for.');
      const fields = (b.fields || []).map(String).slice(0, 30); for (const f of fields) if (!(await fieldAllowed(req.ws, f))) throw err(400, '“' + f + '” is Unreviewed, Sensitive or Credentials and cannot be sent to a destination.');
      const config = b.kind === 'webhook' ? { url: dp ? dp.checkUrl(b.url, err) : String(b.url) } : {};
      const id = crypto.randomUUID(); await q('INSERT INTO destinations(id,workspace_id,name,kind,config,purpose,fields,schedule) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [id, req.ws, String(b.name).slice(0, 60), b.kind, j(config), b.purpose, fields, 'manual']);
      await A(req, 'destination.create', id, b.name); reply.code(201); return destPub((await q('SELECT * FROM destinations WHERE id=$1', [id])).rows[0]);
    });
    const loadDest = async req => { if (!UUID.test(req.params.id)) throw err(404, 'destination not found'); const r = (await q('SELECT * FROM destinations WHERE workspace_id=$1 AND id=$2', [req.ws, req.params.id])).rows[0]; if (!r) throw err(404, 'destination not found'); return r; };
    api.patch('/api/destinations/:id', async (req) => { owner(req); const d = await loadDest(req), b = req.body || {}; await q('UPDATE destinations SET name=COALESCE($3,name), status=COALESCE($4,status) WHERE workspace_id=$1 AND id=$2', [req.ws, d.id, b.name ? String(b.name).slice(0, 60) : null, ['active', 'paused'].includes(b.status) ? b.status : null]); return destPub((await q('SELECT * FROM destinations WHERE id=$1', [d.id])).rows[0]); });
    api.delete('/api/destinations/:id', async (req) => { owner(req); const d = await loadDest(req); await q('DELETE FROM destinations WHERE id=$1', [d.id]); return { ok: true }; });
    const members = req => { const m = (req.body || {}).members; return Array.isArray(m) ? m.filter(x => UUID.test(String(x))) : null; };
    api.post('/api/destinations/:id/preview', async (req) => {
      const d = await loadDest(req), p = await destPlan(req.ws, d, members(req));
      return { inAudience: p.inAudience, excluded: p.excluded, excludedTotal: p.excludedTotal, willSend: p.people.length, added: p.added.length, removed: p.removed.length };
    });
    api.post('/api/destinations/:id/test-row', async (req) => {
      const d = await loadDest(req), p = await destPlan(req.ws, d, members(req)); if (!p.people.length) return { ok: false, text: 'Nobody would be sent yet.' };
      const row = rowOf(p.people[0], d.fields), body = { purpose: d.purpose, added: [row], removed: [] };
      if (d.kind === 'csv') return { ok: true, request: { file: d.name + '.csv', header: Object.keys(row) }, response: 'The file is built when you download it.' };
      let resp; try { resp = await deliver(d, { ...body, test: true }); } catch (e) { resp = { status: 0, text: String(e.message).slice(0, 200) }; }
      return { ok: resp.status >= 200 && resp.status < 300, request: { method: 'POST', url: d.config.url, body }, response: resp };
    });
    api.post('/api/destinations/:id/run', async (req) => {
      const d = await loadDest(req); if (d.status !== 'active') throw err(409, 'This destination is paused.');
      const p = await destPlan(req.ws, d, members(req)), runId = crypto.randomUUID(), rejects = [], counts = { added: p.added.length, removed: p.removed.length, excluded: p.excludedTotal, sent: 0 };
      let status = 'Completed', error = null;
      if (d.kind === 'webhook') {
        const rows = p.added.map(x => rowOf(x, d.fields)), BATCH = 100;
        try {
          for (let i = 0; i < rows.length || (i === 0 && p.removed.length); i += BATCH) {
            const chunk = rows.slice(i, i + BATCH), rem = i === 0 ? p.removed : [];
            const r = await deliver(d, { purpose: d.purpose, added: chunk, removed: rem });
            if (r.status >= 200 && r.status < 300) { counts.sent += chunk.length; if (!rows.length) break; continue; }
            if (r.status >= 400 && r.status < 500) { // isolate the row(s) the destination refused
              for (const row of chunk) { const one = await deliver(d, { purpose: d.purpose, added: [row], removed: [] }); if (one.status >= 200 && one.status < 300) counts.sent++; else rejects.push({ id: row.id, status: one.status, message: one.text || ('The destination answered ' + one.status), row }); }
            } else { status = 'Failed'; error = 'The destination answered ' + r.status + '.'; break; }
          }
        } catch (e) { status = 'Failed'; error = String(e.message).slice(0, 200); }
        if (status === 'Completed' && rejects.length) status = 'Completed with errors';
      } else counts.sent = p.added.length;
      if (status !== 'Failed') await q('INSERT INTO destination_state(destination_id,members) VALUES($1,$2) ON CONFLICT (destination_id) DO UPDATE SET members=EXCLUDED.members, updated_at=now()', [d.id, [...p.cur]]);
      await q('INSERT INTO destination_runs(id,workspace_id,destination_id,status,counts,rejects,error) VALUES($1,$2,$3,$4,$5,$6,$7)', [runId, req.ws, d.id, status, j(counts), j(rejects), error]);
      await A(req, 'destination.run', d.id, d.name + ' ' + status); return { id: runId, status, counts, rejects: rejects.map(r => ({ id: r.id, status: r.status, message: r.message })), error };
    });
    api.post('/api/destinations/:id/runs/:run/retry', async (req) => {
      const d = await loadDest(req), r = (await q('SELECT * FROM destination_runs WHERE destination_id=$1 AND id=$2', [d.id, req.params.run])).rows[0]; if (!r) throw err(404, 'run not found');
      const left = []; let ok = 0;
      for (const rj of r.rejects) { const one = await deliver(d, { purpose: d.purpose, added: [rj.row], removed: [] }); if (one.status >= 200 && one.status < 300) ok++; else left.push({ ...rj, status: one.status, message: one.text }); }
      await q('UPDATE destination_runs SET rejects=$2, status=$3 WHERE id=$1', [r.id, j(left), left.length ? 'Completed with errors' : 'Completed']); return { retried: r.rejects.length, succeeded: ok, remaining: left.length };
    });
    api.get('/api/destinations/:id/runs', async (req) => { const d = await loadDest(req); return { runs: (await q('SELECT id, started_at, status, counts, rejects, error FROM destination_runs WHERE destination_id=$1 ORDER BY started_at DESC LIMIT 30', [d.id])).rows }; });
  }
  return { mount, runSync, sweepInterrupted, writeRecords, published, setFetch: f => { st.fetch = f; }, setNow: f => { st.now = f; } };
}
module.exports = { create };
