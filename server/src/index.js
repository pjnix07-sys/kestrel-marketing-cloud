'use strict';
const { makePool } = require('./db');
const { buildApp } = require('./app');
(async () => {
  const production = process.env.NODE_ENV === 'production';
  const pool = makePool();
  const app = await buildApp({ pool, secretKey: process.env.SECRET_KEY, production, logger: true });
  await app.listen({ port: Number(process.env.PORT) || 10000, host: '0.0.0.0' });
})().catch(e => { console.error('startup failed:', e.message); process.exit(1); });
