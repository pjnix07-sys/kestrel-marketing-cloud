'use strict';
module.exports = {
  id: 'googleads', name: 'Google Ads', comingNext: true,
  brings: 'Spend, clicks and conversions by campaign and day',
  fields: [{ key: 'oauth', label: 'Connect with Google', secret: false, help: 'Needs an OAuth app' }],
  async verify() { return { ok: false, error: 'Coming next: needs an OAuth app' }; },
  async sync() { return { counts: {} }; },
  async webhook() { return { status: 404, body: {} }; },
  verifyWebhook() { return false; },
};
