const Booking = require('../models/Booking');

// Expire holds whose holdExpiresAt has passed. Called on an interval from
// server.js and lazily before availability/booking reads.
async function expireHolds(now = new Date()) {
  const result = await Booking.updateMany(
    { status: 'hold', holdExpiresAt: { $lt: now } },
    { $set: { status: 'expired' } }
  );
  return result.modifiedCount || 0;
}

module.exports = { expireHolds };
