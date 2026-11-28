'use strict';
// Phase 4 lane B: offer codes. One shared code or one unique code per person for an offer the browser keeps as a logged action.
// The server only stores codes (and creates them in Shopify as a price rule when a store is connected) and counts redemptions
// from the discount codes on orders. Registered inside the authenticated scope: POST/GET/DELETE /api/offers...
const crypto = require('crypto');

const OFFER_ID = /^[A-Za-z0-9_-]{1,40}$/;
const SHARED = /^[A-Z0-9][A-Z0-9_-]{2,23}$/;
const PREFIX = /^[A-Z0-9]{2,12}$/;
const TYPES = ['percent', 'amount', 'freeship', 'gift'];
const MAX_UNIQUE = 5000, PAGE_MAX = 200;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L

const randomCode = (prefix) => {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return (prefix ? prefix + '-' : '') + s;
};
const iso = (v) => { if (v == null || v === '') return null; const d = new Date(v); return isNaN(d) ? undefined : d.toISOString(); };

function mount(api, d) {
  const { pool, connectors, credsOf, err, A, shortErr } = d;

  const idOf = (req) => { const id = String(req.params.id || ''); if (!OFFER_ID.test(id)) throw err(400, 'The offer id can use letters, numbers, dashes and underscores (up to 40).'); return id; };
  const shopifyConn = async (ws) => (await pool.query("SELECT * FROM connections WHERE workspace_id=$1 AND provider='shopify' AND status='connected'", [ws])).rows[0] || null;

  function cleanOffer(o) {
    o = o && typeof o === 'object' ? o : {};
    const type = TYPES.includes(o.type) ? o.type : null;
    if (!type) throw err(400, 'Offer type must be percent, amount, freeship or gift.');
    const value = Number(o.value || 0);
    if (type === 'percent' && !(value > 0 && value <= 100)) throw err(400, 'A percent offer needs a value from 1 to 100.');
    if (type === 'amount' && !(value > 0 && value <= 100000)) throw err(400, 'An amount offer needs a value above zero.');
    const minSpend = Number(o.minSpend || 0);
    if (!(minSpend >= 0 && minSpend <= 1e6)) throw err(400, 'Minimum spend must be zero or more.');
    const startsAt = iso(o.startsAt), endsAt = iso(o.endsAt);
    if (startsAt === undefined || endsAt === undefined) throw err(400, 'Dates must be valid.');
    if (startsAt && endsAt && endsAt <= startsAt) throw err(400, 'The end must come after the start.');
    const usageLimit = o.usageLimit == null || o.usageLimit === '' ? null : Math.floor(Number(o.usageLimit));
    if (usageLimit !== null && !(usageLimit >= 1 && usageLimit <= 1e9)) throw err(400, 'The total usage cap must be a whole number of 1 or more.');
    return { name: String(o.name || 'Offer').trim().slice(0, 100) || 'Offer', type, value: type === 'freeship' || type === 'gift' ? 0 : value, minSpend, startsAt, endsAt, usageLimit, oncePerCustomer: o.oncePerCustomer !== false };
  }

  // Create codes for an offer.
  api.post('/api/offers/:id/codes', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const id = idOf(req), b = req.body || {}, ws = req.ws;
    const offer = cleanOffer(b.offer);
    const mode = b.mode;
    if (mode !== 'shared' && mode !== 'unique') throw err(400, 'Codes are shared (one code for everyone) or unique (one per person).');
    let codes = [], prefix = null;
    if (mode === 'shared') {
      const code = String(b.code || '').trim().toUpperCase();
      if (!SHARED.test(code)) throw err(400, 'A code is 3 to 24 letters, numbers, dashes or underscores.');
      codes = [code];
    } else {
      const count = Math.floor(Number(b.count));
      if (!(count >= 1 && count <= MAX_UNIQUE)) throw err(400, 'Unique codes: pick a count from 1 to ' + MAX_UNIQUE + '.');
      prefix = String(b.prefix || '').trim().toUpperCase() || null;
      if (prefix && !PREFIX.test(prefix)) throw err(400, 'The prefix is 2 to 12 letters or numbers.');
      const seen = new Set();
      while (seen.size < count) seen.add(randomCode(prefix));
      codes = [...seen];
    }
    const had = (await pool.query('SELECT 1 FROM offer_batches WHERE workspace_id=$1 AND offer_id=$2', [ws, id])).rows[0];
    if (had) throw err(409, 'This offer already has codes. Delete them first to make new ones.');
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      for (let i = 0; i < codes.length; i += 500) {
        const chunk = codes.slice(i, i + 500);
        const r = await c.query('INSERT INTO offer_codes(workspace_id,offer_id,code,kind) SELECT $1,$2,x,$3 FROM unnest($4::text[]) x ON CONFLICT (workspace_id, code) DO NOTHING', [ws, id, mode, chunk]);
        if (r.rowCount !== chunk.length) { await c.query('ROLLBACK'); throw err(409, mode === 'shared' ? 'That code is already used by another offer.' : 'A generated code collided; try again.'); }
      }
      await c.query('INSERT INTO offer_batches(workspace_id,offer_id,mode,spec,total) VALUES($1,$2,$3,$4,$5)', [ws, id, mode, JSON.stringify({ offer, prefix }), codes.length]);
      await c.query('COMMIT');
    } catch (e) { try { await c.query('ROLLBACK'); } catch (x) {} throw e; } finally { c.release(); }

    // Shopify, when a store is connected. A failure never loses the codes: they stay here and the answer says so.
    let where = 'server', shopify = { status: 'not connected' };
    const conn = await shopifyConn(ws), p = conn && connectors.get('shopify');
    if (conn && p && p.createPriceRule) {
      if (offer.type === 'gift') shopify = { status: 'skipped', note: 'Gift offers are not a Shopify price rule. The codes are stored here.' };
      else {
        try {
          const creds = credsOf(conn), rule = await p.createPriceRule(creds, offer);
          await p.addDiscountCodes(creds, rule.ruleId, codes);
          await pool.query("UPDATE offer_batches SET shopify_rule_id=$3, shopify_status='created' WHERE workspace_id=$1 AND offer_id=$2", [ws, id, rule.ruleId]);
          where = 'shopify'; shopify = { status: 'created', priceRuleId: rule.ruleId };
        } catch (e) {
          const m = shortErr(e);
          await pool.query("UPDATE offer_batches SET shopify_status='failed', shopify_error=$3 WHERE workspace_id=$1 AND offer_id=$2", [ws, id, m]);
          shopify = { status: 'failed', error: m };
        }
      }
    }
    await A(req, 'offer.codes', id, (mode === 'shared' ? 'Shared code' : codes.length + ' unique codes') + ' for ' + offer.name + ' (' + where + ')');
    reply.code(201);
    return { offerId: id, mode, total: codes.length, where, shopify, sample: codes.slice(0, 5) };
  });

  api.get('/api/offers', async (req) => {
    const rows = (await pool.query('SELECT offer_id,mode,total,shopify_rule_id,shopify_status,shopify_error,created_at FROM offer_batches WHERE workspace_id=$1 ORDER BY created_at DESC LIMIT 500', [req.ws])).rows;
    return rows.map(r => ({ offerId: r.offer_id, mode: r.mode, total: r.total, where: r.shopify_status === 'created' ? 'shopify' : 'server', shopifyStatus: r.shopify_status || 'not connected', shopifyError: r.shopify_error, createdAt: r.created_at }));
  });

  // Codes of one offer, newest page first by code; ?format=csv returns the whole list as text.
  api.get('/api/offers/:id/codes', async (req, reply) => {
    const id = idOf(req), ws = req.ws, q = req.query || {};
    const batch = (await pool.query('SELECT mode,total FROM offer_batches WHERE workspace_id=$1 AND offer_id=$2', [ws, id])).rows[0];
    if (!batch) throw err(404, 'This offer has no codes yet.');
    const used = `(SELECT count(*)::int FROM orders o WHERE o.workspace_id=c.workspace_id AND o.discount_codes @> ARRAY[c.code])`;
    if (q.format === 'csv') {
      const rows = (await pool.query(`SELECT c.code, ${used} redeemed FROM offer_codes c WHERE c.workspace_id=$1 AND c.offer_id=$2 ORDER BY c.code`, [ws, id])).rows;
      reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="offer-' + id + '-codes.csv"');
      return 'code,redeemed\n' + rows.map(r => r.code + ',' + r.redeemed).join('\n') + '\n';
    }
    const limit = Math.min(Math.max(parseInt(q.limit) || 50, 1), PAGE_MAX), after = q.after ? String(q.after).toUpperCase().slice(0, 40) : '';
    const rows = (await pool.query(`SELECT c.code, ${used} redeemed FROM offer_codes c WHERE c.workspace_id=$1 AND c.offer_id=$2 AND c.code > $3 ORDER BY c.code LIMIT $4`, [ws, id, after, limit + 1])).rows;
    const more = rows.length > limit; if (more) rows.pop();
    return { offerId: id, mode: batch.mode, total: batch.total, items: rows, next: more ? rows[rows.length - 1].code : null };
  });

  // What the store's orders say about this offer's codes.
  api.get('/api/offers/:id/redemptions', async (req) => {
    const id = idOf(req), ws = req.ws;
    const batch = (await pool.query('SELECT mode,total FROM offer_batches WHERE workspace_id=$1 AND offer_id=$2', [ws, id])).rows[0];
    if (!batch) return { offerId: id, hasCodes: false, redemptions: 0, revenue: 0, discount: 0, codesUsed: 0 };
    const r = (await pool.query(`SELECT count(*)::int redemptions, COALESCE(sum(o.total),0)::float revenue, COALESCE(sum(o.discount_total),0)::float discount, count(DISTINCT u.code)::int codes_used
      FROM orders o JOIN LATERAL (SELECT c.code FROM offer_codes c WHERE c.workspace_id=o.workspace_id AND c.offer_id=$2 AND o.discount_codes @> ARRAY[c.code] LIMIT 1) u ON true WHERE o.workspace_id=$1`, [ws, id])).rows[0];
    return { offerId: id, hasCodes: true, mode: batch.mode, total: batch.total, redemptions: r.redemptions, revenue: r.revenue, discount: r.discount, codesUsed: r.codes_used };
  });

  // Delete an offer's codes (and its Shopify price rule when we made one).
  api.delete('/api/offers/:id/codes', async (req) => {
    const id = idOf(req), ws = req.ws;
    const batch = (await pool.query('SELECT * FROM offer_batches WHERE workspace_id=$1 AND offer_id=$2', [ws, id])).rows[0];
    if (!batch) return { deleted: 0, shopify: 'none' };
    let shopify = 'none';
    if (batch.shopify_rule_id) {
      const conn = await shopifyConn(ws), p = conn && connectors.get('shopify');
      if (conn && p && p.deletePriceRule) { try { await p.deletePriceRule(credsOf(conn), batch.shopify_rule_id); shopify = 'deleted'; } catch (e) { shopify = 'failed: ' + shortErr(e); } }
      else shopify = 'not connected';
    }
    const n = (await pool.query('DELETE FROM offer_codes WHERE workspace_id=$1 AND offer_id=$2', [ws, id])).rowCount;
    await pool.query('DELETE FROM offer_batches WHERE workspace_id=$1 AND offer_id=$2', [ws, id]);
    await A(req, 'offer.codes.delete', id, 'Deleted ' + n + ' code' + (n === 1 ? '' : 's'));
    return { deleted: n, shopify };
  });
}
module.exports = { mount };
