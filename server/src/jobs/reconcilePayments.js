const Payment = require('../models/Payment');
const paymentService = require('../services/paymentService');

// Reconciliation: re-check eSewa attempts still pending past the
// provider session window (~15 min). Attempts younger than 2 minutes
// are left to their in-flight browser flow. Provider timeouts are
// treated as unknown and retried on the next run. Demo card attempts
// settle instantly and never need reconciliation.
const ESEWA_WINDOW_MS = 15 * 60 * 1000;
const MIN_AGE_MS = 2 * 60 * 1000;

async function reconcileStalePayments(now = new Date()) {
  const candidates = await Payment.find({
    provider: 'esewa',
    status: { $in: ['created', 'pending'] },
    createdAt: { $lt: new Date(now.getTime() - MIN_AGE_MS) },
  }).limit(200);

  const summary = { checked: 0, paid: 0, failed: 0, stillPending: 0, flagged: 0, unknown: 0 };
  for (const payment of candidates) {
    const ageMs = now.getTime() - payment.createdAt.getTime();
    summary.checked += 1;
    try {
      const { outcome } = await paymentService.recheckPayment(payment);
      if (outcome === 'paid') summary.paid += 1;
      else if (['failed', 'cancelled', 'expired'].includes(outcome)) summary.failed += 1;
      else if (outcome === 'flagged') summary.flagged += 1;
      else if (outcome === 'unknown') summary.unknown += 1;
      else {
        summary.stillPending += 1;
        if (ageMs > ESEWA_WINDOW_MS && payment.status === 'pending') {
          payment.logEvent('reconcile_past_window', { ageMinutes: Math.round(ageMs / 60000) });
          await payment.save();
        }
      }
    } catch (err) {
      summary.unknown += 1;
      console.error('[reconcile] payment', String(payment._id), err.message);
    }
  }
  return summary;
}

module.exports = { reconcileStalePayments, ESEWA_WINDOW_MS };
