'use strict';
module.exports = {
  id: 'meta', name: 'Meta Ads', comingNext: true,
  brings: 'Spend, reach and results by campaign and day',
  fields: [{ key: 'oauth', label: 'Connect with Meta', secret: false, help: 'Needs an OAuth app' }],
  async verify() { return { ok: false, error: 'Coming next: needs an OAuth app' }; },
  async sync() { return { counts: {} }; },
  async webhook() { return { status: 404, body: {} }; },
  verifyWebhook() { return false; },
};
