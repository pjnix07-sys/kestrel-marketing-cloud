'use strict';
const crypto = require('crypto');
function loadKey(raw, production) {
  if (!raw) { if (production) throw new Error('SECRET_KEY is required in production'); return null; }
  let k = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (k.length !== 32) throw new Error('SECRET_KEY must be 32 bytes (64 hex chars or base64)');
  return k;
}
function make(key) {
  if (!key) throw new Error('SECRET_KEY not configured');
  return {
    encrypt(obj) {
      const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
      return Buffer.concat([Buffer.from([1]), iv, c.getAuthTag(), ct]);
    },
    decrypt(buf) {
      const iv = buf.subarray(1, 13), tag = buf.subarray(13, 29), d = crypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAuthTag(tag);
      return JSON.parse(Buffer.concat([d.update(buf.subarray(29)), d.final()]).toString('utf8'));
    }
  };
}
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
module.exports = { loadKey, make, sha256, newToken };
