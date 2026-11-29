'use strict';
// Phase 7 lane N5 (F16): one-click unsubscribe (RFC 8058) and the plain preference page.
//   Every live marketing email carries List-Unsubscribe (an https link) and List-Unsubscribe-Post: List-Unsubscribe=One-Click, plus a body link.
//   The link is /u/:ws/:profile/:channel/:sig where sig is an HMAC of workspace, profile and channel under the server key, so it cannot be
//   guessed or reused for another person. GET only shows a page (mail scanners fetch links, so GET never changes anything); POST with
//   List-Unsubscribe=One-Click (what mailbox providers send) or the page's button unsubscribes. Every change lands in consent_log with its
//   source and proof, and in suppressions, so the next send and the browser's snapshot both see it.
const crypto = require('crypto');
const { makeCtx, normEmail, normPhone } = require('./ctx');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CHANNELS = ['email', 'sms'];
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function sign(key, ws, profileId, channel) {
  return crypto.createHmac('sha256', key).update(['unsub', ws, profileId, channel].join('|')).digest('base64url');
}
function verify(key, ws, profileId, channel, sig) {
  if (!key || typeof sig !== 'string') return false;
  const a = Buffer.from(sign(key, ws, profileId, channel)), b = Buffer.from(sig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function urlFor(base, key, ws, profileId, channel) {
  return base.replace(/\/$/, '') + '/u/' + ws + '/' + profileId + '/' + channel + '/' + sign(key, ws, profileId, channel);
}
// The two headers a mailbox provider needs for one-click unsubscribe.
function headersFor(url) {
  return { 'List-Unsubscribe': '<' + url + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
}
// Puts the person's own link in the body: {unsubscribe_link} (or {unsubscribe}) is replaced; with no placeholder a footer line is added.
function withBodyLink(content, url) {
  const out = { ...content };
  const ph = /\{unsubscribe(?:_link)?\}/g;
  let found = false;
  const sub = t => (typeof t === 'string' ? t.replace(ph, () => { found = true; return url; }) : t);
  out.body = sub(content.body); if (content.html != null) out.html = sub(content.html);
  const hasLink = (t) => typeof t === 'string' && t.includes(url);
  if (!hasLink(out.body)) out.body = out.body + '\n\nUnsubscribe: ' + url;
  if (out.html != null && !hasLink(out.html)) {
    const line = '<p style="font-size:12px;color:#53645a;text-align:center"><a href="' + esc(url) + '">Unsubscribe</a></p>';
    out.html = /<\/body>/i.test(out.html) ? out.html.replace(/<\/body>/i, line + '</body>') : out.html + line;
  }
  return out;
}

const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const HEAD = { 'Content-Security-Policy': PAGE_CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store' };
const CSS = 'body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#f4f6f0;color:#112019}main{max-width:480px;margin:0 auto;padding:32px 20px}button{font:inherit;padding:10px 16px;border:0;background:#1f5c46;color:#fff;cursor:pointer;min-height:44px}label{display:block;margin:8px 0}h1{font-size:24px}@media (prefers-color-scheme:dark){body{background:#0f1612;color:#e7ebe3}}';
const page = (title, inner) => '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title><style>' + CSS + '</style></head><body><main>' + inner + '</main></body></html>';

function mount(app, { pool, key }) {
  async function load(req, reply) {
    const { ws, pid, ch, sig } = req.params;
    if (!UUID.test(ws) || !UUID.test(pid) || !CHANNELS.includes(ch) || !verify(key, ws, pid, ch, sig)) { reply.code(404).send({ error: 'not found' }); return null; }
    const p = (await pool.query('SELECT id,email,phone,consent FROM profiles WHERE workspace_id=$1 AND id=$2', [ws, pid])).rows[0];
    if (!p) { reply.code(404).send({ error: 'not found' }); return null; }
    return { ws, p, ch };
  }
  async function unsubscribe({ ws, p, ch }, source, proof) {
    const addr = ch === 'sms' ? normPhone(p.phone) : normEmail(p.email);
    const ctx = makeCtx(pool, ws);
    if (addr) await ctx.suppress({ channel: ch, address: addr, reason: source });
    await ctx.logConsent({ profileId: p.id, address: addr, channel: ch, status: 'unsubscribed', source, proof });
  }
  const topicsOf = async ws => {
    const s = ((await pool.query('SELECT settings FROM workspaces WHERE id=$1', [ws])).rows[0] || {}).settings || {};
    return Array.isArray(s.preferenceTopics) ? s.preferenceTopics : [];
  };
  const url = r => '/u/' + r.params.ws + '/' + r.params.pid + '/' + r.params.ch + '/' + r.params.sig;

  app.get('/u/:ws/:pid/:ch/:sig', async (req, reply) => {
    const c = await load(req, reply); if (!c) return;
    const topics = await topicsOf(c.ws), chosen = (c.p.consent && c.p.consent.topics) || null;
    const list = topics.map(t => '<label><input type="checkbox" name="topic" value="' + esc(t.id) + '"' + ((chosen ? chosen.includes(t.id) : t.default) ? ' checked' : '') + '> ' + esc(t.label) + (t.description ? ' <small>' + esc(t.description) + '</small>' : '') + '</label>').join('');
    reply.headers(HEAD).type('text/html').send(page('Your email preferences',
      '<h1>Your email preferences</h1><p>Choose what you hear about, or stop all ' + (c.ch === 'sms' ? 'text messages' : 'email') + ' from us.</p>' +
      (list ? '<form method="post" action="' + esc(url(req)) + '"><input type="hidden" name="action" value="topics">' + list + '<button type="submit">Save my choices</button></form>' : '') +
      '<form method="post" action="' + esc(url(req)) + '"><input type="hidden" name="action" value="unsubscribe"><p><button type="submit">Unsubscribe from everything</button></p></form>'));
  });
  app.post('/u/:ws/:pid/:ch/:sig', async (req, reply) => {
    const c = await load(req, reply); if (!c) return;
    const b = req.body || {}, ua = String(req.headers['user-agent'] || '').slice(0, 120);
    const oneClick = b['List-Unsubscribe'] === 'One-Click';
    if (oneClick || b.action === 'unsubscribe') {
      await unsubscribe(c, oneClick ? 'one_click' : 'preference_centre', { method: oneClick ? 'RFC 8058 one-click' : 'preference page button', userAgent: ua });
      if (oneClick) return reply.code(200).send({ ok: true });
      return reply.headers(HEAD).type('text/html').send(page('Unsubscribed', '<h1>You are unsubscribed</h1><p>You will not get more ' + (c.ch === 'sms' ? 'text messages' : 'email') + ' from us.</p>'));
    }
    if (b.action === 'topics') {
      const allowed = (await topicsOf(c.ws)).map(t => t.id), picked = [].concat(b.topic || []).map(String).filter(t => allowed.includes(t));
      const ctx = makeCtx(pool, c.ws);
      await ctx.logConsent({ profileId: c.p.id, channel: c.ch, status: 'subscribed', source: 'preference_centre', proof: { topics: picked, userAgent: ua } });
      await pool.query("UPDATE profiles SET consent = consent || $3::jsonb WHERE workspace_id=$1 AND id=$2", [c.ws, c.p.id, JSON.stringify({ topics: picked })]);
      return reply.headers(HEAD).type('text/html').send(page('Saved', '<h1>Saved</h1><p>We will only send what you chose.</p>'));
    }
    return reply.code(400).send({ error: 'unknown action' });
  });
}
module.exports = { mount, sign, verify, urlFor, headersFor, withBodyLink };
