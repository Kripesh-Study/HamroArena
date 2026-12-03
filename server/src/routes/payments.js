const express = require('express');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const Payment = require('../models/Payment');
const Booking = require('../models/Booking');
const env = require('../config/env');
const { getPaymentConfig, providersAvailability } = require('../config/payments');
const { asyncHandler, sendSuccess, notFound, forbidden, badRequest } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { authenticate, isAdmin } = require('../middleware/auth');
const paymentService = require('../services/paymentService');

const router = express.Router();

const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
// HamroArena accepts eSewa (real) and demo card (test mode) only.
const checkoutSchema = z.object({
  bookingId: objectId,
  provider: z.enum(['esewa', 'card_demo']),
});
const initiateSchema = z.object({ bookingId: objectId });
const cardDemoSchema = z.object({
  bookingId: objectId,
  cardNumber: z.string().min(12).max(30),
  expiry: z.string().min(4).max(10),
  cvc: z.string().min(3).max(4),
  cardholderName: z.string().max(120).optional(),
});
const refundRequestSchema = z.object({ reason: z.string().min(3).max(1000) });

const recheckLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.nodeEnv === 'test' ? 10000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many recheck requests' } },
});

const cardLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.nodeEnv === 'test' ? 10000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many payment attempts. Please wait a minute and try again.' } },
});

async function loadOwnedBooking(req, bookingId) {
  const booking = await Booking.findById(bookingId);
  if (!booking) throw notFound('Booking not found');
  if (String(booking.userId) !== String(req.user._id) && !isAdmin(req.user)) {
    throw forbidden('Not your booking');
  }
  return booking;
}

async function loadOwnedPayment(req, paymentId) {
  const payment = await Payment.findById(paymentId);
  if (!payment) throw notFound('Payment not found');
  if (String(payment.userId) !== String(req.user._id) && !isAdmin(req.user)) {
    throw forbidden('Not your payment');
  }
  return payment;
}

async function findPaidPayment(booking) {
  if (booking.paymentId) {
    const byId = await Payment.findById(booking.paymentId);
    if (byId && byId.status === 'paid') return byId;
  }
  return Payment.findOne({ bookingId: booking._id, status: 'paid' }).sort({ createdAt: -1 });
}

// Create (or reuse the current unpaid) eSewa attempt and start the
// signed-form flow. Returns the provider payload for the frontend.
async function startEsewaCheckout(booking) {
  await paymentService.assertBookingPayable(booking);
  let payment = await Payment.findOne({ bookingId: booking._id, provider: 'esewa', status: { $in: ['created', 'pending'] } })
    .sort({ createdAt: -1 });
  if (!payment) payment = await paymentService.createAttempt({ booking, provider: 'esewa' });
  if (booking.status === 'hold' || booking.status === 'confirmed') {
    booking.status = 'pending_payment';
    await booking.save();
  }
  const { formAction, fields } = await paymentService.initiateEsewa(payment);
  return { payment, booking, checkout: { type: 'esewa_form', formAction, fields } };
}

router.get('/providers', (req, res) => {
  return sendSuccess(res, 200, providersAvailability());
});

router.post('/checkout', authenticate, validate({ body: checkoutSchema }), asyncHandler(async (req, res) => {
  const booking = await loadOwnedBooking(req, req.body.bookingId);
  if (req.body.provider === 'card_demo') {
    // Demo card needs card details; point the client at the pay endpoint.
    await paymentService.assertBookingPayable(booking);
    paymentService.assertProviderAvailable('card_demo');
    let payment = await Payment.findOne({ bookingId: booking._id, provider: 'card_demo', status: { $in: ['created', 'pending'] } })
      .sort({ createdAt: -1 });
    if (!payment) payment = await paymentService.createAttempt({ booking, provider: 'card_demo' });
    if (booking.status === 'hold' || booking.status === 'confirmed') {
      booking.status = 'pending_payment';
      await booking.save();
    }
    return sendSuccess(res, 201, {
      payment, booking,
      checkout: { type: 'card_demo', testMode: true, payUrl: '/api/v1/payments/card-demo/pay' },
    }, 'Demo card checkout ready');
  }
  const result = await startEsewaCheckout(booking);
  return sendSuccess(res, 201, result, 'Checkout started');
}));

router.post('/esewa/initiate', authenticate, validate({ body: initiateSchema }), asyncHandler(async (req, res) => {
  const booking = await loadOwnedBooking(req, req.body.bookingId);
  const result = await startEsewaCheckout(booking);
  return sendSuccess(res, 201, {
    payment: result.payment,
    formAction: result.checkout.formAction,
    fields: result.checkout.fields,
  }, 'eSewa checkout ready');
}));

// Demo card payment (TEST MODE — no real money). The server computes
// the amount from the booking; the client never sends an amount.
// Full card numbers and CVCs are validated in memory and discarded.
router.post('/card-demo/pay', authenticate, cardLimiter, validate({ body: cardDemoSchema }), asyncHandler(async (req, res) => {
  paymentService.assertProviderAvailable('card_demo');
  const booking = await loadOwnedBooking(req, req.body.bookingId);

  // Idempotent: paying an already-paid booking returns the paid state
  // without creating a second charge record.
  if (booking.paymentStatus === 'paid') {
    const paid = await findPaidPayment(booking);
    return sendSuccess(res, 200, {
      payment: paid, booking, outcome: 'paid', alreadyPaid: true,
      message: 'This booking is already paid.',
    }, 'Already paid');
  }

  await paymentService.assertBookingPayable(booking);
  paymentService.assertProviderAvailable('card_demo');

  let payment = await Payment.findOne({ bookingId: booking._id, provider: 'card_demo', status: { $in: ['created', 'pending'] } })
    .sort({ createdAt: -1 });
  if (!payment) payment = await paymentService.createAttempt({ booking, provider: 'card_demo' });
  if (booking.status === 'hold' || booking.status === 'confirmed') {
    booking.status = 'pending_payment';
    await booking.save();
  }

  const result = await paymentService.payWithDemoCard(payment, {
    cardNumber: req.body.cardNumber,
    expiry: req.body.expiry,
    cvc: req.body.cvc,
  });
  const freshBooking = await Booking.findById(booking._id);
  const statusCode = result.outcome === 'paid' ? 200 : 200;
  return sendSuccess(res, statusCode, {
    payment: result.payment,
    booking: freshBooking,
    outcome: result.outcome,
    message: result.message,
  }, result.outcome === 'paid' ? 'Demo card payment approved' : 'Demo card declined');
}));

function resultRedirect(res, payment) {
  const cfg = getPaymentConfig();
  const url = `${cfg.clientUrl}/payment-result?paymentId=${payment._id}&status=${payment.status}`;
  return res.redirect(302, url);
}

// eSewa browser return: verify signature, then status API, then redirect
// to the frontend result page. Never trusts the redirect alone.
router.get('/esewa/return/:paymentId', asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.paymentId);
  if (!payment) throw notFound('Payment not found');
  const { payment: updated } = await paymentService.verifyEsewaReturn(payment, req.query.data);
  return resultRedirect(res, updated);
}));

router.get('/esewa/failure/:paymentId', asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.paymentId);
  if (!payment) throw notFound('Payment not found');
  const { payment: updated } = await paymentService.handleEsewaFailure(payment);
  return resultRedirect(res, updated);
}));

router.get('/:id/status', authenticate, asyncHandler(async (req, res) => {
  let payment = await loadOwnedPayment(req, req.params.id);
  if (['created', 'pending'].includes(payment.status)) {
    const checked = await paymentService.recheckPayment(payment);
    payment = checked.payment;
  }
  const booking = await Booking.findById(payment.bookingId).select('bookingCode status paymentStatus');
  return sendSuccess(res, 200, { payment, booking });
}));

router.post('/:id/recheck', authenticate, recheckLimiter, asyncHandler(async (req, res) => {
  const payment = await loadOwnedPayment(req, req.params.id);
  const checked = await paymentService.recheckPayment(payment);
  const booking = await Booking.findById(payment.bookingId).select('bookingCode status paymentStatus');
  return sendSuccess(res, 200, { payment: checked.payment, outcome: checked.outcome, booking });
}));

router.get('/:id', authenticate, asyncHandler(async (req, res) => {
  const payment = await loadOwnedPayment(req, req.params.id);
  return sendSuccess(res, 200, payment);
}));

router.post('/:id/refund-request', authenticate, validate({ body: refundRequestSchema }), asyncHandler(async (req, res) => {
  const payment = await loadOwnedPayment(req, req.params.id);
  if (String(payment.userId) !== String(req.user._id)) throw forbidden('Not your payment');
  if (payment.status !== 'paid') throw badRequest('Only paid payments can request a refund', 'INVALID_TRANSITION');
  payment.status = 'refund_requested';
  payment.refundRequest = { reason: req.body.reason, requestedAt: new Date(), status: 'pending' };
  payment.logEvent('refund_requested', { reason: req.body.reason });
  await payment.save();
  const booking = await Booking.findById(payment.bookingId);
  if (booking) {
    booking.paymentStatus = 'refund_pending';
    if (booking.status === 'confirmed') booking.status = 'refund_pending';
    await booking.save();
  }
  return sendSuccess(res, 200, payment, 'Refund requested');
}));

module.exports = router;
