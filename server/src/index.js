'use strict';
const { makePool } = require('./db');
const { buildApp } = require('./app');
(async () => {
  const production = process.env.NODE_ENV === 'production';
  const pool = makePool();
  const app = await buildApp({ pool, secretKey: process.env.SECRET_KEY, production, logger: true });
  setInterval(() => { app.webhooks.processDue().catch(e => console.error('webhook retry failed:', e.message)); }, 15000).unref();   // Phase 7 N3: retry failed webhook deliveries on their backoff
  await app.listen({ port: Number(process.env.PORT) || 10000, host: '0.0.0.0' });
})().catch(e => { console.error('startup failed:', e.message); process.exit(1); });
