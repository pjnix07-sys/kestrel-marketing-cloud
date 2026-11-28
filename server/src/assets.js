'use strict';
// Image assets (Phase 5 lane I): POST /api/assets (JSON {name, data: base64}), GET /api/assets, DELETE /api/assets/:id, and the public
// GET /a/:ws/:id. Rules: PNG, JPEG, WebP and GIF only, decided by the file's own magic bytes (the client's name, type and extension are
// never trusted); at most 2 MB; sizes read from the file header. Files are served with the type we detected, nosniff, a sandboxing CSP and
// no scriptable type ever (SVG, HTML and everything else are refused at upload and again at serve time).
const crypto = require('crypto');

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ASSETS = 300, MAX_TOTAL = 100 * 1024 * 1024, MAX_PIXELS = 50e6, MAX_SIDE = 12000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

// Returns { mime, width, height } when the bytes are a well-formed PNG, JPEG, WebP or GIF, else null.
function sniff(b) {
  if (!Buffer.isBuffer(b) || b.length < 24) return null;
  let mime = null, w = 0, h = 0;
  if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    if (b.toString('latin1', 12, 16) !== 'IHDR') return null;
    mime = 'image/png'; w = b.readUInt32BE(16); h = b.readUInt32BE(20);
  } else if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    mime = 'image/jpeg';
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = b.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = b.readUInt16BE(i + 5); w = b.readUInt16BE(i + 7); break; }
      if (len < 2) return null;
      i += 2 + len;
    }
  } else if (b.toString('latin1', 0, 6) === 'GIF87a' || b.toString('latin1', 0, 6) === 'GIF89a') {
    mime = 'image/gif'; w = b.readUInt16LE(6); h = b.readUInt16LE(8);
  } else if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    mime = 'image/webp';
    const t = b.toString('latin1', 12, 16);
    if (t === 'VP8 ' && b.length >= 30 && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) { w = b.readUInt16LE(26) & 0x3fff; h = b.readUInt16LE(28) & 0x3fff; }
    else if (t === 'VP8L' && b.length >= 25 && b[20] === 0x2f) { const v = b.readUInt32LE(21); w = (v & 0x3fff) + 1; h = ((v >> 14) & 0x3fff) + 1; }
    else if (t === 'VP8X' && b.length >= 30) { w = (b[24] | (b[25] << 8) | (b[26] << 16)) + 1; h = (b[27] | (b[28] << 8) | (b[29] << 16)) + 1; }
    else return null;
  } else return null;
  if (!(w >= 1 && h >= 1 && w <= MAX_SIDE && h <= MAX_SIDE && w * h <= MAX_PIXELS)) return null;
  return { mime, width: w, height: h };
}

const cleanName = s => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
const view = r => ({ id: r.id, mime: r.mime, width: r.width, height: r.height, size: r.size, name: r.name, url: '/a/' + r.workspace_id + '/' + r.id, created_at: r.created_at });

// Public: the image bytes. The id is a random UUID, so the address is the capability (an <img> cannot send a token).
function mountPublic(app, { pool }) {
  app.get('/a/:ws/:id', { config: { rateLimit: { max: 1200, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { ws, id } = req.params;
    if (!UUID.test(ws) || !UUID.test(id)) return reply.code(404).send({ error: 'not found' });
    const r = (await pool.query('SELECT mime,sha256,data FROM assets WHERE workspace_id=$1 AND id=$2', [ws, id])).rows[0];
    const s = r && sniff(r.data);
    if (!r || !s || s.mime !== r.mime || !EXT[r.mime]) return reply.code(404).send({ error: 'not found' });
    const etag = '"' + r.sha256.slice(0, 32) + '"';
    reply.headers({
      'Cache-Control': 'public, max-age=31536000, immutable', ETag: etag,
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Disposition': 'inline; filename="asset.' + EXT[r.mime] + '"'
    });
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    return reply.type(r.mime).send(r.data);
  });
}

// Authenticated (inside the token scope; viewers are already blocked from writes).
function mountApi(api, { pool, err, A }) {
  api.post('/api/assets', { bodyLimit: Math.ceil(MAX_BYTES * 4 / 3) + 512 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const b = req.body || {};
    let data = typeof b.data === 'string' ? b.data : '';
    const m = /^data:[^;,]*;base64,/i.exec(data); if (m) data = data.slice(m[0].length); // the declared type, if any, is ignored
    if (!data) throw err(400, 'data is required (the image as base64)');
    if (data.length > Math.ceil(MAX_BYTES * 4 / 3) + 8) throw err(413, 'Images can be up to 2 MB.');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 === 1) throw err(400, 'data is not valid base64');
    const buf = Buffer.from(data, 'base64');
    if (buf.length > MAX_BYTES) throw err(413, 'Images can be up to 2 MB.');
    const s = sniff(buf);
    if (!s) throw err(400, 'That file is not a PNG, JPEG, WebP or GIF image.');
    const tot = (await pool.query('SELECT count(*)::int n, COALESCE(sum(size),0)::bigint t FROM assets WHERE workspace_id=$1', [req.ws])).rows[0];
    if (tot.n >= MAX_ASSETS || Number(tot.t) + buf.length > MAX_TOTAL) throw err(409, 'This workspace has reached its image storage limit. Remove some images first.');
    const id = crypto.randomUUID(), name = cleanName(b.name) || ('image.' + EXT[s.mime]);
    const r = await pool.query('INSERT INTO assets(id,workspace_id,mime,width,height,size,name,sha256,data) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,workspace_id,mime,width,height,size,name,created_at',
      [id, req.ws, s.mime, s.width, s.height, buf.length, name, crypto.createHash('sha256').update(buf).digest('hex'), buf]);
    await A(req, 'asset.upload', id, 'Uploaded image ' + name.slice(0, 60));
    reply.code(201);
    return view(r.rows[0]);
  });
  api.get('/api/assets', async (req) =>
    (await pool.query('SELECT id,workspace_id,mime,width,height,size,name,created_at FROM assets WHERE workspace_id=$1 ORDER BY created_at, id', [req.ws])).rows.map(view));
  api.delete('/api/assets/:id', async (req) => {
    if (!UUID.test(req.params.id)) throw err(404, 'image not found');
    const r = await pool.query('DELETE FROM assets WHERE workspace_id=$1 AND id=$2 RETURNING name', [req.ws, req.params.id]);
    if (!r.rows[0]) throw err(404, 'image not found');
    await A(req, 'asset.delete', req.params.id, 'Removed image ' + String(r.rows[0].name || '').slice(0, 60));
    return { ok: true };
  });
}
module.exports = { sniff, mountPublic, mountApi, MAX_BYTES };
