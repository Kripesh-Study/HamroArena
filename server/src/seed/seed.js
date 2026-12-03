const { connectDB, disconnectDB } = require('../config/db');
const { runSeed } = require('./seedData');

async function main() {
  await connectDB();
  const result = await runSeed();
  console.log('[seed] Done. Demo accounts:');
  console.log('  admin@hamroarena.local / Admin@12345 (admin)');
  console.log('  user@hamroarena.local / User@12345 (user)');
  console.log(`[seed] Venues: ${result.venues.length}, facilities: ${result.facilities.length}`);
  await disconnectDB();
  process.exit(0);
}

main().catch((err) => {
  console.error('[seed] Failed', err);
  process.exit(1);
});
