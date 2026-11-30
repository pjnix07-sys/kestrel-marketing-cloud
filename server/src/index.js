'use strict';
const { makePool } = require('./db');
const { buildApp } = require('./app');
(async () => {
  const production = process.env.NODE_ENV === 'production';
  const pool = makePool();
  const app = await buildApp({ pool, secretKey: process.env.SECRET_KEY, production, logger: true });
  setInterval(() => { app.webhooks.processDue().catch(e => console.error('webhook retry failed:', e.message)); }, 15000).unref();   // Phase 7 N3: retry failed webhook deliveries on their backoff
  setInterval(() => { app.admin.processSchedules().catch(e => console.error('schedule run failed:', e.message)); }, 60000).unref();   // P7B-W6: sync schedules
  setInterval(async () => { try { for (const w of (await pool.query("SELECT id FROM workspaces WHERE retention <> '{}'::jsonb")).rows) await app.admin.applyRetention(w.id, false); } catch (e) { console.error('retention failed:', e.message); } }, 6 * 3600000).unref();   // P7B-W6: retention policies
  setInterval(async () => { try { await app.forms.applyRetention(); } catch (e) { console.error('forms retention failed:', e.message); } }, 6 * 3600000).unref();   // P8-C: form answers are kept for each form's retention period
  await app.listen({ port: Number(process.env.PORT) || 10000, host: '0.0.0.0' });
})().catch(e => { console.error('startup failed:', e.message); process.exit(1); });
