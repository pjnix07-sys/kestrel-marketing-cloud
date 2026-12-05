'use strict';
// Server-side "inspect a public website" with SSRF protection. Pure helpers are exported for tests.
const http = require('http'), https = require('https'), net = require('net'), dns = require('dns').promises;

const MAX_BYTES = 2 * 1024 * 1024, TIMEOUT_MS = 5000, MAX_REDIRECTS = 3, PORTS = new Set(['', '80', '443', '8080', '8443']);
const fail = (code, msg) => { const e = new Error(msg); e.statusCode = code; return e; };

function v4Blocked(ip) {
  const [a, b, c] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);
}
function isBlockedIp(ip) {
  ip = String(ip).replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  if (net.isIPv4(ip)) return v4Blocked(ip);
  if (!net.isIPv6(ip)) return true;
  const m = /^(?:::ffff:|::)(\d+\.\d+\.\d+\.\d+)$/.exec(ip); if (m) return v4Blocked(m[1]);
  const h = /^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip);
  if (h) { const x = parseInt(h[1], 16), y = parseInt(h[2], 16); return v4Blocked([x >> 8, x & 255, y >> 8, y & 255].join('.')); }
  if (ip === '::' || ip === '::1') return true;
  const first = parseInt(ip.split(':')[0] || '0', 16);
  return (first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xff00) === 0xff00 || /^2001:(0?db8)(:|$)/.test(ip);
}

// Validate a URL and resolve it; returns {url, ip}. Throws 400 on anything not clearly public http(s).
async function checkTarget(raw, resolve) {
  let u; try { u = new URL(raw); } catch (e) { throw fail(400, 'Enter a full web address, like https://example.com'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw fail(400, 'Only http and https addresses can be read');
  if (u.username || u.password) throw fail(400, 'Addresses with a login in them are not allowed');
  if (!PORTS.has(u.port)) throw fail(400, 'That port is not allowed');
  const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(host) || (!net.isIP(host) && !host.includes('.')))
    throw fail(400, 'That address is not a public website');
  let addrs;
  if (net.isIP(host)) addrs = [host];
  else {
    try { addrs = (await (resolve || (h => dns.lookup(h, { all: true })))(host)).map(a => (typeof a === 'string' ? a : a.address)); }
    catch (e) { throw fail(400, 'Could not find that website'); }
  }
  if (!addrs.length || addrs.some(isBlockedIp)) throw fail(400, 'That address is not a public website');
  return { url: u, ip: addrs[0] };
}

// Default transport: connect to the already-checked IP (no second DNS lookup, so no rebinding), keep Host/SNI.
function transport(target, deadline) {
  return new Promise((resolve, reject) => {
    const u = target.url, mod = u.protocol === 'https:' ? https : http;
    const left = deadline - Date.now(); if (left <= 0) return reject(fail(504, 'The website took too long to answer'));
    const req = mod.request({
      host: target.ip, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search, method: 'GET', servername: net.isIP(u.hostname) ? undefined : u.hostname,
      headers: Object.assign({ 'User-Agent': 'KestrelBot/1.0 (+site inspect)', Accept: 'text/html,application/xhtml+xml' }, target.headers || {}, { Host: u.host, 'Accept-Encoding': 'identity' }), timeout: left
    }, res => {
      const chunks = []; let n = 0, done = false;
      const finish = () => { if (done) return; done = true; resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }); };
      res.on('data', d => { n += d.length; if (n > MAX_BYTES) { chunks.push(d.subarray(0, d.length - (n - MAX_BYTES))); res.destroy(); finish(); } else chunks.push(d); });
      res.on('end', finish); res.on('close', finish); res.on('error', finish);
    });
    req.on('timeout', () => req.destroy(fail(504, 'The website took too long to answer')));
    req.on('error', e => reject(e.statusCode ? e : fail(502, 'Could not reach that website')));
    const t = setTimeout(() => req.destroy(fail(504, 'The website took too long to answer')), left); req.on('close', () => clearTimeout(t));
    req.end();
  });
}

async function fetchPage(raw, opts = {}) {
  const deadline = Date.now() + (opts.timeoutMs || TIMEOUT_MS), send = opts.transport || transport;
  let cur = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const target = await checkTarget(cur, opts.resolve);
    const r = await send(target, deadline);
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location) {
      if (hop === MAX_REDIRECTS) throw fail(502, 'Too many redirects');
      try { cur = new URL(r.headers.location, target.url).toString(); } catch (e) { throw fail(502, 'Bad redirect'); }
      continue;
    }
    if (r.status >= 400) throw fail(502, 'The website answered with an error (' + r.status + ')');
    const ct = String(r.headers['content-type'] || 'text/html');
    if (!/html|xml/i.test(ct)) throw fail(422, 'That address is not a web page');
    return { html: r.body, url: target.url };
  }
  throw fail(502, 'Too many redirects');
}

// P9-E: the same SSRF-safe fetch for data sources (JSON feeds): public http(s) only, the resolved address is the one connected to, redirects re-checked,
// size and time capped. Extra request headers (an API key) go only to the first host: they are dropped on a redirect to another host.
async function fetchSafe(raw, opts = {}) {
  const deadline = Date.now() + (opts.timeoutMs || TIMEOUT_MS), send = opts.transport || transport;
  let cur = raw, first = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const target = await checkTarget(cur, opts.resolve);
    if (!first) first = target.url.host;
    target.headers = Object.assign({ Accept: opts.accept || 'application/json' }, target.url.host === first ? (opts.headers || {}) : {});
    const r = await send(target, deadline);
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.location) {
      if (hop === MAX_REDIRECTS) throw fail(502, 'Too many redirects');
      try { cur = new URL(r.headers.location, target.url).toString(); } catch (e) { throw fail(502, 'Bad redirect'); }
      continue;
    }
    return { status: r.status, headers: r.headers, body: r.body, url: target.url };
  }
  throw fail(502, 'Too many redirects');
}

// ---- HTML parsing (regex based, tolerant)
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", mdash: '-', ndash: '-', hellip: '...', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"' };
const decode = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const c = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }
  return ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : m;
});
const clean = (s, n) => decode(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, n || 300);
function attrs(tag) {
  const o = {}; const re = /([a-zA-Z_:][-\w:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g; let m;
  tag = tag.replace(/^<\s*[a-zA-Z0-9]+/, '');
  while ((m = re.exec(tag))) { const k = m[1].toLowerCase(); if (!(k in o)) o[k] = decode(m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] || ''); }
  return o;
}
function normHex(h) {
  h = h.replace('#', '').toLowerCase();
  if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split('').map(c => c + c).join('');
  else if (h.length === 8) h = h.slice(0, 6);
  return h.length === 6 ? '#' + h : null;
}
function isGrayish(hex) {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  return Math.max(r, g, b) - Math.min(r, g, b) < 24;
}
function extractColors(html) {
  const out = [], seen = new Set(), score = new Map();
  const add = (h, w) => { const n = h && normHex(h); if (!n || isGrayish(n)) return; score.set(n, (score.get(n) || 0) + w); };
  const first = [];
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) { const a = attrs(m[0]); if (/^(theme-color|msapplication-tilecolor)$/i.test(a.name || '') && /^#[0-9a-f]{3,8}$/i.test(a.content || '')) { const n = normHex(a.content); if (n && !seen.has(n)) { seen.add(n); first.push(n); } } }
  const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).concat([...html.matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)].map(m => m[1] || m[2]));
  for (const c of css) {
    for (const m of c.matchAll(/--[\w-]+\s*:\s*(#[0-9a-f]{3,8})\b/gi)) add(m[1], 3);
    for (const m of c.matchAll(/#[0-9a-f]{3,8}\b/gi)) if ([3, 4, 6, 8].includes(m[0].length - 1)) add(m[0], 1);
  }
  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
  for (const h of first.concat(ranked)) if (!out.includes(h)) out.push(h);
  return out.slice(0, 6);
}
function abs(href, base) { try { const u = new URL(decode(href), base); return /^https?:$/.test(u.protocol) ? u.toString() : null; } catch (e) { return null; } }
const PRODUCTISH = /\/(products?|collections?|shop|catalogu?e?|categor(?:y|ies)|store|items?|p|c|women|men|new-arrivals|sale|all)(?:\/|$|\?)/i;

function parseSite(html, baseUrl) {
  const base = baseUrl.toString();
  const metas = {}; for (const m of html.matchAll(/<meta\b[^>]*>/gi)) { const a = attrs(m[0]); const k = (a.property || a.name || '').toLowerCase(); if (k && a.content !== undefined && !(k in metas)) metas[k] = a.content; }
  const t = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = clean(metas['og:title'] || (t && t[1]) || '', 200);
  const description = clean(metas.description || metas['og:description'] || '', 400);
  const siteName = clean(metas['og:site_name'] || metas['application-name'] || '', 120) || null;
  let logo = metas['og:image'] ? abs(metas['og:image'], base) : null;
  if (!logo) {
    const icons = [...html.matchAll(/<link\b[^>]*>/gi)].map(m => attrs(m[0])).filter(a => /icon/i.test(a.rel || '') && a.href);
    const pick = icons.find(a => /apple-touch/i.test(a.rel)) || icons[0];
    logo = pick ? abs(pick.href, base) : abs('/favicon.ico', base);
  }
  const body = (/<body\b[\s\S]*$/i.exec(html) || [html])[0];
  const stripped = body.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const headings = []; for (const m of stripped.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi)) { const h = clean(m[2], 160); if (h && headings.length < 10) headings.push(h); }
  const textSample = clean(stripped.replace(/<\/(p|div|li|h[1-6]|section|br|tr)\s*>/gi, ' ').replace(/<br\s*\/?>/gi, ' '), 1500);
  const links = [], seenL = new Set();
  for (const m of stripped.matchAll(/<a\b[^>]*>/gi)) {
    const a = attrs(m[0]); if (!a.href) continue; const u = abs(a.href, base); if (!u) continue;
    const x = new URL(u); x.hash = ''; if (x.host !== baseUrl.host) continue; const s = x.toString();
    if (PRODUCTISH.test(x.pathname + '/') && x.pathname !== '/' && !seenL.has(s)) { seenL.add(s); links.push(s); if (links.length >= 20) break; }
  }
  return { title, description, siteName, colors: extractColors(html), logo, headings, textSample, links };
}

async function inspect(url, opts) {
  const page = await fetchPage(url, opts);
  return parseSite(page.html, page.url);
}
module.exports = { _transport: transport, inspect, fetchPage, fetchSafe, checkTarget, isBlockedIp, parseSite };
