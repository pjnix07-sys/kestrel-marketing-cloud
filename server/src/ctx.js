'use strict';
const crypto = require('crypto');
const uuid = () => crypto.randomUUID();
const normEmail = e => (e == null || e === '') ? null : String(e).trim().toLowerCase();
const normPhone = p => { if (p == null || p === '') return null; const s = String(p).trim(); const d = s.replace(/[^\d+]/g, ''); return d || null; };
const CH_FIELD = { email: 'email', sms: 'phone' };

// db: pg Pool or Client. Returns the ctx handed to connectors.
function makeCtx(db, workspaceId, opts = {}) {
  const logs = [];
  const q = (t, p) => db.query(t, p);
  let _rules = null;
  const DEFAULT_RULES = [{ id: 'external_id', unique: true }, { id: 'email', unique: true }, { id: 'phone', unique: false }];
  async function identityRules() {
    if (_rules) return _rules;
    try { const r = await q('SELECT rules FROM identity_rules WHERE workspace_id=$1', [workspaceId]); _rules = (r.rows[0] && r.rows[0].rules) || DEFAULT_RULES; } catch (e) { _rules = DEFAULT_RULES; }
    return _rules;
  }
  async function upsertProfile({ externalIds = {}, email, phone, attrs = {}, consent } = {}) {
    email = normEmail(email); phone = normPhone(phone);
    let row = null;
    /* P8-D: identity rules decide who counts as the same person. Default: external ID and email are unique, phone is not, and shared-inbox
       addresses (info@, support@) never link people. Rules live in identity_rules; unset means the default. */
    const rules = await identityRules();
    const uniq = id => (rules.find(r => r.id === id) || {}).unique === true;
    const roleAddr = email && /^(info|support|sales|admin|hello|contact|help|billing|team|office|noreply|no-reply)@/i.test(email);
    for (const r of rules) {
      if (row) break;
      if (r.id === 'email' && email && uniq('email') && !roleAddr) row = (await q('SELECT * FROM profiles WHERE workspace_id=$1 AND lower(email)=$2 LIMIT 1', [workspaceId, email])).rows[0];
      else if (r.id === 'phone' && phone && uniq('phone')) row = (await q('SELECT * FROM profiles WHERE workspace_id=$1 AND phone=$2 LIMIT 1', [workspaceId, phone])).rows[0];
      else if (r.id === 'external_id' && uniq('external_id')) for (const [k, v] of Object.entries(externalIds || {})) {
        row = (await q('SELECT * FROM profiles WHERE workspace_id=$1 AND external_ids->>$2=$3 LIMIT 1', [workspaceId, k, String(v)])).rows[0];
        if (row) break;
      }
    }
    if (row) {
      await q('UPDATE profiles SET email=COALESCE($3,email), phone=COALESCE($4,phone), external_ids=external_ids||$5::jsonb, attrs=attrs||$6::jsonb, consent=consent||$7::jsonb, updated_at=now() WHERE workspace_id=$1 AND id=$2',
        [workspaceId, row.id, email, phone, JSON.stringify(externalIds || {}), JSON.stringify(attrs || {}), JSON.stringify(consent || {})]);
      return row.id;
    }
    const id = uuid();
    await q('INSERT INTO profiles(id,workspace_id,external_ids,email,phone,attrs,consent) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id, workspaceId, JSON.stringify(externalIds || {}), email, phone, JSON.stringify(attrs || {}), JSON.stringify(consent || {})]);
    return id;
  }
  async function insertOrder({ profileId = null, total = 0, at, items = [], source = null, externalId = null, discountCodes = [], discountTotal = 0 } = {}) {
    const id = uuid();
    const codes = (Array.isArray(discountCodes) ? discountCodes : []).map(c => String(c || '').trim().toUpperCase()).filter(Boolean);
    const r = await q(`INSERT INTO orders(id,workspace_id,profile_id,total,at,items,source,external_id,discount_codes,discount_total) VALUES($1,$2,$3,$4,COALESCE($5,now()),$6,$7,$8,$9,$10)
      ON CONFLICT (workspace_id,source,external_id) WHERE external_id IS NOT NULL DO UPDATE SET total=EXCLUDED.total, items=EXCLUDED.items, profile_id=COALESCE(EXCLUDED.profile_id,orders.profile_id), discount_codes=EXCLUDED.discount_codes, discount_total=EXCLUDED.discount_total RETURNING id`,
      [id, workspaceId, profileId, Number(total) || 0, at || null, JSON.stringify(items || []), source, externalId == null ? null : String(externalId), codes, Number(discountTotal) || 0]);
    return r.rows[0].id;
  }
  async function insertEvent({ profileId = null, type, at, props = {}, source = null } = {}) {
    const id = uuid();
    await q('INSERT INTO events(id,workspace_id,profile_id,type,at,props,source) VALUES($1,$2,$3,$4,COALESCE($5,now()),$6,$7)',
      [id, workspaceId, profileId, String(type), at || null, JSON.stringify(props || {}), source]);
    return id;
  }
  async function suppress({ channel, address, reason }) {
    if (channel === 'email') address = normEmail(address); else if (channel === 'sms') address = normPhone(address);
    await q('INSERT INTO suppressions(workspace_id,channel,address,reason) VALUES($1,$2,$3,$4) ON CONFLICT (workspace_id,channel,address) DO UPDATE SET reason=EXCLUDED.reason, at=now()', [workspaceId, channel, address, reason || null]);
  }
  async function logConsent({ profileId = null, address = null, channel, status, source = null, proof = {} }) {
    if (!profileId && address) {
      const f = CH_FIELD[channel] || 'email';
      const a = f === 'phone' ? normPhone(address) : normEmail(address);
      const r = await q(`SELECT id FROM profiles WHERE workspace_id=$1 AND ${f === 'phone' ? 'phone=$2' : 'lower(email)=$2'} LIMIT 1`, [workspaceId, a]);
      if (r.rows[0]) profileId = r.rows[0].id;
      address = a;
    }
    await q('INSERT INTO consent_log(workspace_id,profile_id,address,channel,status,source,proof) VALUES($1,$2,$3,$4,$5,$6,$7)', [workspaceId, profileId, address, channel, status, source, JSON.stringify(proof || {})]);
    if (profileId) await q('UPDATE profiles SET consent=consent||$3::jsonb, updated_at=now() WHERE workspace_id=$1 AND id=$2', [workspaceId, profileId, JSON.stringify({ [channel]: status })]);
  }
  const RANK = { queued: 0, sent: 1, delivered: 2, opened: 3, clicked: 4 }; // bounced/complained/failed are terminal and win
  async function recordSendStatus({ providerId, status, at }) {
    if (!providerId || !status) return false;
    const r = (await q('SELECT id,status FROM sends WHERE workspace_id=$1 AND (provider_id=$2 OR provider_id=split_part($2,\'.\',1)) ORDER BY at DESC LIMIT 1', [workspaceId, String(providerId)])).rows[0];
    if (!r) return false;
    await q('INSERT INTO send_events(workspace_id,send_id,status,at) VALUES($1,$2,$3,COALESCE($4,now()))', [workspaceId, r.id, status, at || null]);
    const cur = r.status;
    if (!(status in RANK) || cur == null || (cur in RANK && RANK[status] > RANK[cur])) await q('UPDATE sends SET status=$3 WHERE workspace_id=$1 AND id=$2', [workspaceId, r.id, status]);
    return true;
  }
  return { workspaceId, recordSendStatus, upsertProfile, insertOrder, insertEvent, suppress, logConsent, log: m => { logs.push(String(m)); if (opts.logger) opts.logger.info(String(m)); }, _logs: logs };
}
module.exports = { makeCtx, normEmail, normPhone, uuid, CH_FIELD };
