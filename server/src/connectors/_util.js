'use strict';
const crypto = require('node:crypto');

// Calls provider.fetchImpl (tests) or the global fetch. Returns {status, ok, headers, json, text}.
async function http(provider, url, opts) {
  const f = provider.fetchImpl || fetch;
  const res = await f(url, opts || {});
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
  return { status: res.status, ok: res.status >= 200 && res.status < 300, headers: res.headers, json, text };
}
function hdr(res, name) { return res.headers && res.headers.get ? res.headers.get(name) : null; }
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function rawOf(req) { return Buffer.isBuffer(req.rawBody) ? req.rawBody : Buffer.from(req.rawBody || ''); }
function maskHint(s) { s = String(s || ''); return s.length > 8 ? s.slice(0, 3) + '…' + s.slice(-4) : '••••'; }
const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
module.exports = { http, hdr, safeEqual, rawOf, maskHint, b64url };
