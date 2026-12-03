const Payment = require('../models/Payment');
const Booking = require('../models/Booking');
const { getPaymentConfig } = require('../config/payments');
const { ApiError, badRequest, notFound } = require('../utils/errors');
const { notify } = require('../utils/notify');
const esewa = require('./payments/esewa');
const cardDemo = require('./payments/cardDemo');
const providerClient = require('./payments/providerClient');

const UNPAID_STATES = ['created', 'pending'];
const TERMINAL_STATES = ['paid', 'failed', 'cancelled', 'expired', 'refunded'];
const PROVIDERS = ['esewa', 'card_demo'];

function providerUnavailable(provider) {
  const reasons = {
    esewa: 'eSewa is not configured yet — add ESEWA_SECRET_KEY',
    card_demo: 'Demo card payments are off (set ALLOW_MOCK_PAYMENTS=true for testing)',
  };
  return new ApiError(400, 'PROVIDER_UNAVAILABLE', reasons[provider] || `Payment provider ${provider} is not available`);
}

function assertProviderAvailable(provider) {
  if (!PROVIDERS.includes(provider)) {
    throw badRequest(`Payment method ${provider} is not supported. Use eSewa or demo card.`, 'PROVIDER_NOT_SUPPORTED');
  }
  const cfg = getPaymentConfig();
  if (provider === 'esewa' && !cfg.esewa.available) throw providerUnavailable('esewa');
  if (provider === 'card_demo' && !cfg.cardDemo.available) throw providerUnavailable('card_demo');
  return cfg;
}

function sanitizeRefPart(value) {
  return String(value || '').replace(/[^A-Za-z0-9-]/g, '-');
}

// Create a payment attempt for a booking. Amount is always the
// server-calculated booking total — never client-supplied.
async function createAttempt({ booking, provider }) {
  assertProviderAvailable(provider);
  const attemptNo = (await Payment.countDocuments({ bookingId: booking._id })) + 1;
  const refBase = `HA-${sanitizeRefPart(booking.bookingCode)}-${attemptNo}`;
  const payment = await Payment.create({
    bookingId: booking._id,
    userId: booking.userId,
    provider,
    providerRef: provider === 'esewa' ? refBase : undefined,
    amountPaisa: booking.priceBreakdown.totalPaisa,
    currency: 'NPR',
    status: 'created',
  });
  payment.logEvent('attempt_created', { provider, amountPaisa: payment.amountPaisa });
  await payment.save();
  booking.paymentId = payment._id;
  booking.paymentMethod = provider;
  await booking.save();
  return payment;
}

// Idempotent mark-paid: atomic transition only from unpaid states.
// Side effects (booking confirmation + notifications) run exactly once,
// on the call that wins the transition.
async function markPaid(paymentId, { providerTxnId, providerRef, rawStatus, feePaisa, cardLast4, cardBrand } = {}) {
  const update = { status: 'paid', paidAt: new Date(), rawStatus: rawStatus || 'paid' };
  if (providerTxnId) update.providerTxnId = String(providerTxnId);
  if (providerRef) update.providerRef = String(providerRef);
  if (feePaisa != null) update.feePaisa = feePaisa;
  if (cardLast4) update.cardLast4 = cardLast4;
  if (cardBrand) update.cardBrand = cardBrand;
  const transitioned = await Payment.findOneAndUpdate(
    { _id: paymentId, status: { $in: UNPAID_STATES } },
    { $set: update, $push: { eventLog: { event: 'paid', at: new Date(), detail: { rawStatus: update.rawStatus } } } },
    { new: true }
  );
  if (!transitioned) {
    const existing = await Payment.findById(paymentId);
    return { payment: existing, transitioned: false };
  }
  const booking = await Booking.findById(transitioned.bookingId);
  if (booking) {
    if (['pending_payment', 'hold'].includes(booking.status)) booking.status = 'confirmed';
    booking.paymentStatus = 'paid';
    booking.paymentId = transitioned._id;
    booking.paymentMethod = transitioned.provider;
    await booking.save();
    const methodLabel = transitioned.provider === 'card_demo' ? 'demo card' : 'eSewa';
    await notify(booking.userId, {
      type: 'payment_paid',
      title: 'Payment successful',
      message: `Payment for booking ${booking.bookingCode} succeeded via ${methodLabel}. Booking confirmed.`,
      relatedEntityType: 'Booking',
      relatedEntityId: String(booking._id),
    });
  }
  return { payment: transitioned, transitioned: true, booking };
}

async function setPaymentState(payment, status, { rawStatus, event, detail, needsReview, flagReason } = {}) {
  payment.status = status;
  if (rawStatus != null) payment.rawStatus = rawStatus;
  if (needsReview != null) payment.needsReview = needsReview;
  if (flagReason != null) payment.flagReason = flagReason;
  payment.logEvent(event || `status_${status}`, detail || { rawStatus });
  await payment.save();
  return payment;
}

// --- Demo card (test mode only) ---

// Pay an attempt with a demo card. The full card number and CVC are
// validated in memory and discarded — only last4/brand/reference persist.
async function payWithDemoCard(payment, cardInput) {
  assertProviderAvailable('card_demo');
  if (payment.provider !== 'card_demo') throw badRequest('Payment is not a demo card attempt', 'WRONG_PROVIDER');
  if (payment.status === 'paid') return { payment, outcome: 'paid', alreadyPaid: true };
  const check = cardDemo.validateDemoCard(cardInput || {});
  if (!check.ok) throw badRequest(check.message, check.code);
  if (!check.approved) {
    payment.cardLast4 = check.last4;
    payment.cardBrand = check.brand;
    await setPaymentState(payment, 'failed', {
      rawStatus: check.declineReason,
      event: 'card_demo_declined',
      detail: { last4: check.last4, brand: check.brand, reason: check.declineReason },
    });
    return {
      payment,
      outcome: 'declined',
      message: 'That card was declined in demo mode. Try the test card 4242 4242 4242 4242.',
    };
  }
  const ref = cardDemo.demoReference();
  const { payment: paid, booking } = await markPaid(payment._id, {
    providerRef: ref,
    providerTxnId: ref,
    rawStatus: 'demo_approved',
    cardLast4: check.last4,
    cardBrand: check.brand,
  });
  return { payment: paid, booking, outcome: 'paid', message: 'Demo card payment approved. No real money was charged.' };
}

// --- eSewa ---

async function initiateEsewa(payment) {
  const cfg = assertProviderAvailable('esewa');
  if (payment.provider !== 'esewa') throw badRequest('Payment is not an eSewa attempt', 'WRONG_PROVIDER');
  if (!payment.providerRef) {
    const attemptNo = (await Payment.countDocuments({ bookingId: payment.bookingId })) + 1;
    payment.providerRef = `HA-${payment._id.toString().slice(-8)}-${attemptNo}`;
  }
  const fields = esewa.buildFormFields({
    amountPaisa: payment.amountPaisa,
    transactionUuid: payment.providerRef,
    productCode: cfg.esewa.productCode,
    secret: cfg.esewa.secret,
    successUrl: `${cfg.apiPublicUrl}/api/v1/payments/esewa/return/${payment._id}`,
    failureUrl: `${cfg.apiPublicUrl}/api/v1/payments/esewa/failure/${payment._id}`,
  });
  await setPaymentState(payment, 'pending', { event: 'esewa_initiated', detail: { transactionUuid: payment.providerRef } });
  return { formAction: cfg.esewa.formUrl, fields };
}

// Interpret an eSewa status-API response body.
function interpretEsewaStatus(body, expectedAmountPaisa) {
  if (!body || typeof body !== 'object') return { outcome: 'unknown' };
  const status = body.status || '';
  const amountPaisa = esewa.parseRupeeToPaisa(body.total_amount);
  if (status === 'COMPLETE') {
    if (amountPaisa !== expectedAmountPaisa) {
      return { outcome: 'flagged', reason: 'amount_mismatch', rawStatus: status, providerTxnId: body.ref_id || body.transaction_code || null };
    }
    return { outcome: 'paid', rawStatus: status, providerTxnId: body.ref_id || body.transaction_code || null };
  }
  if (status === 'PENDING') return { outcome: 'pending', rawStatus: status };
  if (status === 'NOT_FOUND') return { outcome: 'failed', rawStatus: status };
  if (status === 'CANCELED') return { outcome: 'cancelled', rawStatus: status };
  if (status === 'AMBIGUOUS') return { outcome: 'flagged', reason: 'ambiguous', rawStatus: status };
  if (status === 'FULL_REFUND') return { outcome: 'refunded', rawStatus: status };
  if (status === 'PARTIAL_REFUND') return { outcome: 'partially_refunded', rawStatus: status };
  return { outcome: 'unknown', rawStatus: status };
}

async function applyEsewaStatus(payment) {
  const cfg = getPaymentConfig();
  const result = await providerClient.esewaTransactionStatus({
    statusUrl: cfg.esewa.statusUrl,
    productCode: cfg.esewa.productCode,
    totalAmount: esewa.paisaToRupeeString(payment.amountPaisa),
    transactionUuid: payment.providerRef,
  });
  if (result.error || !result.body || /currently unavailable/i.test(result.rawText || '')) {
    payment.logEvent('esewa_status_unknown', { error: result.error || 'unavailable' });
    await payment.save();
    return { payment, outcome: 'unknown' };
  }
  const interpreted = interpretEsewaStatus(result.body, payment.amountPaisa);
  return applyOutcome(payment, interpreted, 'esewa');
}

// Verify an eSewa success return: signature first (exact strings,
// constant-time), then the authoritative status API. A bad signature
// never marks paid.
async function verifyEsewaReturn(payment, dataParam) {
  const cfg = getPaymentConfig();
  if (TERMINAL_STATES.includes(payment.status)) return { payment, outcome: payment.status };
  const decoded = esewa.decodeReturnData(dataParam);
  if (!decoded) {
    await setPaymentState(payment, payment.status, {
      event: 'esewa_return_undecodable', needsReview: true, flagReason: 'undecodable_return',
    });
    return { payment, outcome: 'flagged' };
  }
  const signatureOk = esewa.verifyResponseSignature(cfg.esewa.secret, decoded);
  const refMatches = String(decoded.transaction_uuid || '') === String(payment.providerRef);
  const productMatches = String(decoded.product_code || '') === String(cfg.esewa.productCode);
  if (!signatureOk || !refMatches || !productMatches) {
    await setPaymentState(payment, payment.status, {
      event: 'esewa_signature_failed',
      detail: { signatureOk, refMatches, productMatches },
      needsReview: true,
      flagReason: 'signature_failed',
    });
    return { payment, outcome: 'flagged' };
  }
  payment.logEvent('esewa_return_verified', { status: decoded.status || '' });
  await payment.save();
  return applyEsewaStatus(payment);
}

async function handleEsewaFailure(payment) {
  if (TERMINAL_STATES.includes(payment.status)) return { payment, outcome: payment.status };
  const checked = await applyEsewaStatus(payment);
  if (checked.outcome === 'paid') return checked;
  if (['pending', 'unknown'].includes(checked.outcome)) {
    await setPaymentState(payment, 'cancelled', { event: 'esewa_failure_return', rawStatus: payment.rawStatus || 'CANCELED' });
    return { payment, outcome: 'cancelled' };
  }
  return checked;
}

// --- Shared outcome application ---

async function applyOutcome(payment, interpreted, provider) {
  const { outcome } = interpreted;
  if (outcome === 'paid') {
    const { payment: paid } = await markPaid(payment._id, {
      providerTxnId: interpreted.providerTxnId,
      rawStatus: interpreted.rawStatus,
      feePaisa: interpreted.feePaisa,
    });
    return { payment: paid, outcome: 'paid' };
  }
  if (outcome === 'pending') {
    await setPaymentState(payment, 'pending', { rawStatus: interpreted.rawStatus, event: `${provider}_pending` });
    return { payment, outcome };
  }
  if (outcome === 'flagged') {
    await setPaymentState(payment, 'pending', {
      rawStatus: interpreted.rawStatus,
      event: `${provider}_flagged`,
      detail: { reason: interpreted.reason },
      needsReview: true,
      flagReason: interpreted.reason,
    });
    return { payment, outcome };
  }
  if (['failed', 'cancelled', 'expired', 'refunded', 'partially_refunded'].includes(outcome)) {
    await setPaymentState(payment, outcome, { rawStatus: interpreted.rawStatus, event: `${provider}_${outcome}` });
    if (outcome === 'refunded' || outcome === 'partially_refunded') {
      const booking = await Booking.findById(payment.bookingId);
      if (booking) {
        booking.paymentStatus = outcome;
        if (outcome === 'refunded') booking.status = 'refunded';
        await booking.save();
      }
    }
    return { payment, outcome };
  }
  payment.logEvent(`${provider}_status_unknown`, { rawStatus: interpreted.rawStatus || '' });
  await payment.save();
  return { payment, outcome: 'unknown' };
}

// Re-check a pending attempt against its provider. Safe to call repeatedly.
// Demo card attempts settle instantly, so only eSewa needs rechecks.
async function recheckPayment(payment) {
  if (TERMINAL_STATES.includes(payment.status)) return { payment, outcome: payment.status };
  if (payment.provider === 'esewa') return applyEsewaStatus(payment);
  return { payment, outcome: payment.status };
}

// Validate that a booking can accept a payment attempt right now.
// Expired holds cannot pay.
async function assertBookingPayable(booking) {
  if (!booking) throw notFound('Booking not found');
  if (booking.paymentStatus === 'paid') throw badRequest('Booking already paid', 'ALREADY_PAID');
  if (booking.status === 'hold') {
    if (booking.holdExpiresAt && booking.holdExpiresAt < new Date()) {
      booking.status = 'expired';
      await booking.save();
      throw badRequest('Hold has expired; please choose a slot again', 'HOLD_EXPIRED');
    }
    return;
  }
  if (booking.status === 'pending_payment') return;
  if (booking.status === 'confirmed' && booking.paymentStatus === 'unpaid') return;
  throw badRequest(`Booking in status ${booking.status} cannot accept payment`, 'NOT_PAYABLE');
}

module.exports = {
  UNPAID_STATES,
  TERMINAL_STATES,
  PROVIDERS,
  assertProviderAvailable,
  createAttempt,
  markPaid,
  setPaymentState,
  payWithDemoCard,
  initiateEsewa,
  verifyEsewaReturn,
  handleEsewaFailure,
  interpretEsewaStatus,
  recheckPayment,
  assertBookingPayable,
};
