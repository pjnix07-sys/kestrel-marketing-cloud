'use strict';
// Phase 5 lane I: image uploads. Called from run.js with the shared throwaway Postgres: node test/run.js
const zlib = require('zlib');
function crc32(b) { let c, crc = ~0; for (let i = 0; i < b.length; i++) { c = (crc ^ b[i]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([l, td, c]); }
function png(w, h) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h, 0x80);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function jpeg(w, h) { // headers only is enough for the sniffer: SOI, APP0, SOF0
  const sof = Buffer.alloc(19); sof[0] = 0xff; sof[1] = 0xc0; sof.writeUInt16BE(17, 2); sof[4] = 8; sof.writeUInt16BE(h, 5); sof.writeUInt16BE(w, 7); sof[9] = 3;
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0'), sof, Buffer.alloc(8)]);
}
function gif(w, h) { const b = Buffer.alloc(32); b.write('GIF89a', 0, 'latin1'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return b; }
function webp(w, h) { const b = Buffer.alloc(40); b.write('RIFF', 0); b.writeUInt32LE(32, 4); b.write('WEBPVP8X', 8); b.writeUInt32LE(10, 16); b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3); return b; }
const b64 = b => b.toString('base64');

module.exports = async function assetsTests({ t, c2, pool, app, assert }) {
  let ws, tok, viewer, id;
  const J = (m, u, o) => c2(m, u, { token: tok, ...(o || {}) });
  const up = (buf, name, token) => c2('POST', '/api/assets', { token: token || tok, body: { name, data: b64(buf) } });
  await t('assets: set up a workspace and a read-only token', async () => {
    const r = await c2('POST', '/api/workspaces', { body: { name: 'Assets' } });
    tok = r.json.token; ws = r.json.workspace.id;
    viewer = (await J('POST', '/api/tokens', { body: { role: 'viewer', label: 'v' } })).json.token;
  });
  await t('assets: png, jpeg, webp and gif are accepted; type and size come from the bytes, not the client', async () => {
    const cases = [[png(40, 30), 'image/png', 40, 30], [jpeg(64, 48), 'image/jpeg', 64, 48], [gif(10, 20), 'image/gif', 10, 20], [webp(100, 50), 'image/webp', 100, 50]];
    for (const [buf, mime, w, h] of cases) {
      const r = await up(buf, 'liar.svg'); // a lying file name changes nothing
      assert.equal(r.status, 201, JSON.stringify(r.json)); assert.equal(r.json.mime, mime); assert.equal(r.json.width, w); assert.equal(r.json.height, h);
      assert.equal(r.json.size, buf.length); assert.match(r.json.url, new RegExp('^/a/' + ws + '/[0-9a-f-]{36}$'));
      if (mime === 'image/png') id = r.json.id;
    }
    const l = await J('GET', '/api/assets'); assert.equal(l.json.length, 4);
  });
  await t('assets: anything that is not a real raster image is refused (magic bytes)', async () => {
    const bad = {
      svg: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>'),
      html: Buffer.from('<!doctype html><script>alert(1)</script>' + ' '.repeat(40)),
      js: Buffer.from('alert(document.cookie);' + ' '.repeat(40)),
      pdf: Buffer.from('%PDF-1.4 ' + 'x'.repeat(60)),
      empty: Buffer.alloc(0), short: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
      pngNoHeader: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]),
      zeroSize: png(1, 1).fill(0, 16, 24), // IHDR width and height of 0
      riffNotWebp: Buffer.concat([Buffer.from('RIFF\0\0\0\0WAVE'), Buffer.alloc(40)])
    };
    for (const [k, buf] of Object.entries(bad)) {
      const r = await up(buf, 'photo.png'); // a .png name and an image/png claim do not help
      assert.ok(r.status === 400, k + ' -> ' + r.status);
    }
    // an html file wearing a png data URL prefix is still html
    const r = await c2('POST', '/api/assets', { token: tok, body: { name: 'x.png', data: 'data:image/png;base64,' + b64(bad.html) } });
    assert.equal(r.status, 400);
    assert.equal((await c2('POST', '/api/assets', { token: tok, body: { name: 'x', data: 'not base64 !!' } })).status, 400);
    assert.equal((await c2('POST', '/api/assets', { token: tok, body: { name: 'x' } })).status, 400);
    assert.equal((await J('GET', '/api/assets')).json.length, 4, 'nothing was stored');
  });
  await t('assets: size is capped at 2 MB', async () => {
    const ok = Buffer.concat([png(8, 8), Buffer.alloc(2 * 1024 * 1024 - png(8, 8).length)]); // exactly 2 MB, still a png header
    assert.equal(ok.length, 2 * 1024 * 1024);
    assert.equal((await up(ok, 'edge.png')).status, 201);
    const big = Buffer.concat([png(8, 8), Buffer.alloc(2 * 1024 * 1024 - png(8, 8).length + 1024)]);
    const r = await up(big, "big.png"); assert.equal(r.status, 413); assert.match(r.json.error + " " + r.json.message, /2 MB/);
    const huge = await c2('POST', '/api/assets', { token: tok, body: { name: 'h', data: 'A'.repeat(5 * 1024 * 1024) } });
    assert.equal(huge.status, 413);
    const pix = await up(png(20000, 20000), 'bomb.png'); assert.equal(pix.status, 400, 'absurd dimensions are refused');
  });
  await t('assets: served with the detected type, nosniff, a sandboxing CSP and a long cache; never a scriptable type', async () => {
    const r = await app.inject({ method: 'GET', url: '/a/' + ws + '/' + id });
    assert.equal(r.statusCode, 200); assert.equal(r.headers['content-type'], 'image/png');
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.match(r.headers['content-security-policy'], /default-src 'none'; sandbox/);
    assert.match(r.headers['cache-control'], /max-age=31536000/); assert.match(r.headers['cache-control'], /immutable/);
    assert.match(r.headers['content-disposition'], /^inline; filename="asset\.png"$/);
    assert.equal(r.headers['cross-origin-resource-policy'], 'cross-origin');
    assert.equal(r.rawPayload.subarray(0, 4).toString('latin1'), '\x89PNG');
    const again = await app.inject({ method: 'GET', url: '/a/' + ws + '/' + id, headers: { 'if-none-match': r.headers.etag } });
    assert.equal(again.statusCode, 304);
    // whatever the row says, a stored non-image is not served (defence in depth), and the table refuses non-image types
    await assert.rejects(() => pool.query("INSERT INTO assets(id,workspace_id,mime,width,height,size,sha256,data) VALUES(gen_random_uuid(),$1,'text/html',1,1,1,'x','x')", [ws]));
    const evil = '00000000-0000-4000-8000-000000000001';
    await pool.query("INSERT INTO assets(id,workspace_id,mime,width,height,size,sha256,data) VALUES($1,$2,'image/png',1,1,5,'abc',$3)", [evil, ws, Buffer.from('<svg/>')]);
    assert.equal((await app.inject({ method: 'GET', url: '/a/' + ws + '/' + evil })).statusCode, 404);
    await pool.query('DELETE FROM assets WHERE id=$1', [evil]);
  });
  await t('assets: bad ids, other workspaces and removed images are 404', async () => {
    const o = (await c2('POST', '/api/workspaces', { body: { name: 'Other' } })).json;
    for (const u of ['/a/not-a-uuid/' + id, '/a/' + ws + '/nope', '/a/' + o.workspace.id + '/' + id, '/a/' + ws + '/00000000-0000-4000-8000-000000000009']) assert.equal((await app.inject({ method: 'GET', url: u })).statusCode, 404, u);
    assert.equal((await c2('DELETE', '/api/assets/' + id, { token: o.token })).status, 404, 'another workspace cannot delete it');
    assert.equal((await J('DELETE', '/api/assets/' + id)).status, 200);
    assert.equal((await app.inject({ method: 'GET', url: '/a/' + ws + '/' + id })).statusCode, 404);
    assert.equal((await J('DELETE', '/api/assets/' + id)).status, 404);
  });
  await t('assets: a token is needed to upload; read-only tokens cannot', async () => {
    assert.equal((await c2('POST', '/api/assets', { body: { name: 'x', data: b64(png(4, 4)) } })).status, 401);
    assert.equal((await up(png(4, 4), 'v.png', viewer)).status, 403);
    assert.equal((await c2('GET', '/api/assets', { token: viewer })).status, 200);
    const r = (await J('GET', '/api/audit?limit=20')).json.items.map(x => x.action);
    assert.ok(r.includes('asset.upload') && r.includes('asset.delete'), 'uploads and removals are in the audit log');
  });
};
