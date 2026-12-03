const express = require('express');
const { z } = require('zod');
const Booking = require('../models/Booking');
const Facility = require('../models/Facility');
const Venue = require('../models/Venue');
const Payment = require('../models/Payment');
const { asyncHandler, sendSuccess, notFound, forbidden, badRequest } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { authenticate, isAdmin } = require('../middleware/auth');
const { parsePagination, listResponse } = require('../utils/pagination');
const { createHold, createBooking, cancelBooking } = require('../services/bookingService');
const { findConflict, validateRangePolicy } = require('../services/availabilityService');
const { priceForRange } = require('../utils/pricing');
const { withFacilityLock } = require('../utils/mutex');
const { buildIcs } = require('../utils/ics');
const { expireHolds } = require('../jobs/expireHolds');
const { audit } = require('../utils/audit');

const router = express.Router();
router.use(authenticate);

const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
const holdSchema = z.object({
  facilityId: objectId,
  sportId: objectId,
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
});
const createSchema = holdSchema.extend({
  paymentMethod: z.enum(['esewa', 'card_demo']),
  holdId: objectId.optional(),
  notes: z.string().max(1000).optional(),
});
const cancelSchema = z.object({ reason: z.string().max(1000).optional() });
const rescheduleSchema = z.object({ startAt: z.string().datetime(), endAt: z.string().datetime() });

async function loadBookingForUser(req, bookingId) {
  await expireHolds();
  const booking = await Booking.findById(bookingId)
    .populate('facilityId', 'name venueId')
    .populate('venueId', 'name city area')
    .populate('sportId', 'name slug');
  if (!booking) throw notFound('Booking not found');
  const isOwner = String(booking.userId) === String(req.user._id);
  // Owner or admin only — HamroArena has two roles (user/admin).
  if (isOwner || isAdmin(req.user)) return booking;
  throw forbidden('You do not have access to this booking');
}

router.post('/holds', validate({ body: holdSchema }), asyncHandler(async (req, res) => {
  const { facilityId, sportId, startAt, endAt } = req.body;
  const booking = await createHold({
    user: req.user, facilityId, sportId,
    startAt: new Date(startAt), endAt: new Date(endAt),
  });
  return sendSuccess(res, 201, booking, 'Hold created');
}));

router.post('/', validate({ body: createSchema }), asyncHandler(async (req, res) => {
  const { facilityId, sportId, startAt, endAt, paymentMethod, holdId, notes } = req.body;
  const { booking, payment } = await createBooking({
    user: req.user, facilityId, sportId,
    startAt: new Date(startAt), endAt: new Date(endAt),
    paymentMethod, holdId, notes,
  });
  return sendSuccess(res, 201, { booking, payment }, 'Booking created');
}));

router.get('/me', asyncHandler(async (req, res) => {
  await expireHolds();
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { userId: req.user._id };
  if (req.query.status) filter.status = req.query.status;
  const [items, total] = await Promise.all([
    Booking.find(filter).sort({ startAt: -1 }).skip(skip).limit(limit)
      .populate('facilityId', 'name venueId')
      .populate('venueId', 'name city area')
      .populate('sportId', 'name slug'),
    Booking.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const booking = await loadBookingForUser(req, req.params.id);
  return sendSuccess(res, 200, booking);
}));

router.post('/:id/cancel', validate({ body: cancelSchema }), asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw notFound('Booking not found');
  const isOwner = String(booking.userId) === String(req.user._id);
  const admin = isAdmin(req.user);
  if (!isOwner && !admin) throw forbidden('You do not have access to this booking');
  const updated = await cancelBooking(booking, { reason: req.body.reason, byAdmin: !isOwner });
  if (!isOwner) await audit(req, { action: 'booking.cancelled_by_admin', entityType: 'Booking', entityId: booking._id, reason: req.body.reason });
  return sendSuccess(res, 200, updated, 'Booking cancelled');
}));

router.post('/:id/reschedule', validate({ body: rescheduleSchema }), asyncHandler(async (req, res) => {
  const original = await Booking.findById(req.params.id);
  if (!original) throw notFound('Booking not found');
  const isOwner = String(original.userId) === String(req.user._id);
  if (!isOwner && !isAdmin(req.user)) throw forbidden('You do not have access to this booking');
  if (!['confirmed', 'pending_payment'].includes(original.status)) {
    throw badRequest(`Booking in status ${original.status} cannot be rescheduled`, 'INVALID_TRANSITION');
  }
  const newStart = new Date(req.body.startAt);
  const newEnd = new Date(req.body.endAt);

  const result = await withFacilityLock(original.facilityId, async () => {
    const facility = await Facility.findById(original.facilityId);
    const policyError = validateRangePolicy(facility, newStart, newEnd);
    if (policyError) throw badRequest(policyError.message, policyError.code);
    const clash = await findConflict(facility, newStart, newEnd, original._id);
    if (clash) throw badRequest('New slot is not available', 'SLOT_CONFLICT');

    // Cancel old (no refund: value transfers to the replacement), create new.
    const wasPaid = original.paymentStatus === 'paid';
    original.status = 'cancelled_by_user';
    original.cancellationReason = 'Rescheduled';
    original.cancelledAt = new Date();
    await original.save();

    const replacement = await Booking.create({
      bookingCode: `HA-R${Date.now().toString(36).toUpperCase()}`,
      userId: original.userId,
      venueId: original.venueId,
      facilityId: original.facilityId,
      sportId: original.sportId,
      startAt: newStart,
      endAt: newEnd,
      status: wasPaid ? 'confirmed' : 'pending_payment',
      priceBreakdown: priceForRange(facility, newStart, newEnd),
      paymentStatus: wasPaid ? 'paid' : 'unpaid',
      paymentMethod: ['esewa', 'card_demo'].includes(original.paymentMethod) ? original.paymentMethod : 'esewa',
      rescheduledFromId: original._id,
    });
    original.rescheduledToId = replacement._id;
    await original.save();
    if (wasPaid) {
      await Payment.updateOne({ _id: original.paymentId }, { $set: { bookingId: replacement._id } });
      replacement.paymentId = original.paymentId;
      await replacement.save();
    }
    return replacement;
  });

  await audit(req, { action: 'booking.rescheduled', entityType: 'Booking', entityId: original._id, after: { rescheduledToId: result._id } });
  return sendSuccess(res, 200, { booking: result, previousBookingId: original._id }, 'Booking rescheduled');
}));

router.post('/:id/refund-request', validate({ body: z.object({ reason: z.string().min(3).max(1000) }) }), asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw notFound('Booking not found');
  if (String(booking.userId) !== String(req.user._id)) throw forbidden('Not your booking');
  if (booking.paymentStatus !== 'paid') throw badRequest('Only paid bookings can request a refund', 'INVALID_TRANSITION');
  const payment = await Payment.findById(booking.paymentId) || await Payment.findOne({ bookingId: booking._id, status: 'paid' });
  if (!payment) throw notFound('Paid payment not found for this booking');
  payment.status = 'refund_requested';
  payment.refundRequest = { reason: req.body.reason, requestedAt: new Date(), status: 'pending' };
  payment.logEvent('refund_requested', { reason: req.body.reason });
  await payment.save();
  booking.paymentStatus = 'refund_pending';
  if (booking.status === 'confirmed') booking.status = 'refund_pending';
  await booking.save();
  return sendSuccess(res, 200, { booking, payment }, 'Refund requested');
}));

router.get('/:id/receipt', asyncHandler(async (req, res) => {
  const booking = await loadBookingForUser(req, req.params.id);
  const payment = booking.paymentId ? await Payment.findById(booking.paymentId) : await Payment.findOne({ bookingId: booking._id });
  const venue = booking.venueId && booking.venueId.name ? booking.venueId : await Venue.findById(booking.venueId);
  const facilityName = booking.facilityId && booking.facilityId.name ? booking.facilityId.name : '';
  return sendSuccess(res, 200, {
    receiptNumber: `RCPT-${booking.bookingCode}`,
    issuedAt: new Date().toISOString(),
    business: { name: 'HamroArena', contact: venue ? venue.contact : undefined },
    user: { id: booking.userId, name: isAdmin(req.user) || String(booking.userId) === String(req.user._id) ? req.user.name : undefined },
    bookingCode: booking.bookingCode,
    facility: facilityName,
    venue: venue ? { name: venue.name, city: venue.city, area: venue.area, address: venue.address } : null,
    startAt: booking.startAt,
    endAt: booking.endAt,
    timezone: booking.timezone,
    priceBreakdown: booking.priceBreakdown,
    payment: payment ? {
      id: payment._id, provider: payment.provider,
      providerRef: payment.providerRef, providerTxnId: payment.providerTxnId,
      status: payment.status, rawStatus: payment.rawStatus,
      amountPaisa: payment.amountPaisa, currency: payment.currency,
      cardLast4: payment.cardLast4, cardBrand: payment.cardBrand,
      paidAt: payment.paidAt,
    } : null,
    paymentStatus: booking.paymentStatus,
    status: booking.status,
    refundPaisa: booking.refundPaisa,
  });
}));

router.get('/:id/ics', asyncHandler(async (req, res) => {
  const booking = await loadBookingForUser(req, req.params.id);
  const facilityName = booking.facilityId && booking.facilityId.name ? booking.facilityId.name : 'Facility';
  const venueName = booking.venueId && booking.venueId.name ? booking.venueId.name : '';
  const ics = buildIcs({
    uid: booking.bookingCode,
    title: `HamroArena booking ${booking.bookingCode} at ${facilityName}`,
    description: `Booking ${booking.bookingCode}, status ${booking.status}`,
    location: venueName,
    startAt: booking.startAt,
    endAt: booking.endAt,
  });
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${booking.bookingCode}.ics"`);
  return res.status(200).send(ics);
}));

module.exports = router;
