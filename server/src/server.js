const app = require('./app');
const env = require('./config/env');
const { connectDB } = require('./config/db');
const { expireHolds } = require('./jobs/expireHolds');
const { reconcileStalePayments } = require('./jobs/reconcilePayments');
const { runSeed } = require('./seed/seedData');

async function start() {
  if (env.isProduction && !process.env.SMTP_HOST) {
    console.error('[email] WARNING: SMTP_HOST is not set — password-reset and notification emails will be logged to file, not delivered. Set SMTP_* and EMAIL_FROM in the host env before taking real users.');
  }
  await connectDB();
  if (env.seedOnBoot) {
    await runSeed();
    console.log('[seed] SEED_ON_BOOT: demo data loaded');
  }
  // Expire booking holds every minute.
  setInterval(() => {
    expireHolds().catch((err) => console.error('[jobs] expireHolds failed', err.message));
  }, 60 * 1000);
  // Reconcile stale pending payments every 5 minutes.
  setInterval(() => {
    reconcileStalePayments()
      .then((summary) => { if (summary.checked) console.log('[jobs] reconcilePayments', summary); })
      .catch((err) => console.error('[jobs] reconcilePayments failed', err.message));
  }, 5 * 60 * 1000);

  app.listen(env.port, () => {
    console.log(`[server] HamroArena API listening on http://localhost:${env.port}/api/v1`);
  });
}

start().catch((err) => {
  console.error('[server] Failed to start', err);
  process.exit(1);
});
