// In-process per-key mutex. Guarantees booking conflict safety in a
// single-instance deployment (dev / in-memory DB). A multi-instance
// production deployment must replace this with a MongoDB transaction on a
// replica set or a distributed lock — see server/PAYMENTS.md notes and the
// booking service comments.
const chains = new Map();

function withLock(key, fn) {
  const previous = chains.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  chains.set(key, previous.then(() => current));
  return previous.then(async () => {
    try {
      return await fn();
    } finally {
      release();
      if (chains.get(key) === current) chains.delete(key);
    }
  });
}

function withFacilityLock(facilityId, fn) {
  return withLock(`facility:${facilityId}`, fn);
}

module.exports = { withLock, withFacilityLock };
