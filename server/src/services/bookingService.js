const Booking = require('../models/Booking');
const Facility = require('../models/Facility');
const Payment = require('../models/Payment');
const { ApiError, badRequest, conflict, notFound } = require('../utils/errors');
const { validateRangePolicy, findConflict } = require('./availabilityService');
const { priceForRange, refundForCancellation } = require('../utils/pricing');
const { withFacilityLock } = require('../utils/mutex');
const { randomCode } = require('../utils/codes');
const { notify } = require('../utils/notify');
const { expireHolds } = require('../jobs/expireHolds');
const paymentService = require('./paymentService');

const HOLD_MINUTES = 10;

async function uniqueBookingCode() {
  for (let i = 0; i < 10; i += 1) {
    const code = randomCode('HA', 8);
    const exists = await Booking.exists({ bookingCode: code });
    if (!exists) return code;
  }
  return randomCode('HA', 12);
}

async function loadFacilityAndValidate({ facilityId, sportId, startAt, endAt }) {
  const facility = await Facility.findById(facilityId);
  if (!facility) throw notFound('Facility not found');
  if (facility.status !== 'active') throw badRequest('Facility is not bookable', 'FACILITY_UNAVAILABLE');
  const supported = (facility.supportedSports || []).some((s) => String(s) === String(sportId));
  if (!supported) throw badRequest('Sport is not supported at this facility', 'SPORT_NOT_SUPPORTED');
  const policyError = validateRangePolicy(facility, startAt, endAt);
  if (policyError) throw badRequest(policyError.message, policyError.code);
  return facility;
}

// Create a 10-minute hold. Runs inside the per-facility mutex so two
// concurrent requests for the same slot cannot both succeed.
async function createHold({ user, facilityId, sportId, startAt, endAt }) {
  return withFacilityLock(facilityId, async () => {
    const facility = await loadFacilityAndValidate({ facilityId, sportId, startAt, endAt });
    const clash = await findConflict(facility, startAt, endAt);
    if (clash) throw conflict('Slot is no longer available', 'SLOT_CONFLICT');
    const booking = await Booking.create({
      bookingCode: await uniqueBookingCode(),
      userId: user._id,
      venueId: facility.venueId,
      facilityId: facility._id,
      sportId,
      startAt,
      endAt,
      status: 'hold',
      priceBreakdown: priceForRange(facility, startAt, endAt),
      paymentStatus: 'unpaid',
      holdExpiresAt: new Date(Date.now() + HOLD_MINUTES * 60000),
    });
    return booking;
  });
}

// Create a booking (optionally converting the caller's hold).
// Concurrency approach: per-facility in-process mutex + overlap re-check
// immediately before insert. This guarantees single-instance correctness
// (dev/in-memory). Multi-instance production should use a MongoDB
// transaction on a replica set or a distributed lock around the same
// check-then-insert sequence.
async function createBooking({ user, facilityId, sportId, startAt, endAt, paymentMethod, holdId, notes, createdByAdminId }) {
  return withFacilityLock(facilityId, async () => {
    const facility = await loadFacilityAndValidate({ facilityId, sportId, startAt, endAt });

    let hold = null;
    if (holdId) {
      await expireHolds();
      hold = await Booking.findById(holdId);
      if (!hold || String(hold.userId) !== String(user._id)) throw badRequest('Hold not found for this user', 'HOLD_NOT_FOUND');
      if (hold.status !== 'hold') throw badRequest('Hold is no longer active', 'HOLD_EXPIRED');
      if (String(hold.facilityId) !== String(facilityId)) throw badRequest('Hold facility mismatch', 'HOLD_MISMATCH');
    }

    const clash = await findConflict(facility, startAt, endAt, hold ? hold._id : undefined);
    if (clash) throw conflict('Slot is no longer available', 'SLOT_CONFLICT');

    const priceBreakdown = priceForRange(facility, startAt, endAt);
    // Fail closed: eSewa must be configured, and demo card requires
    // ALLOW_MOCK_PAYMENTS=true, before we create a booking that depends
    // on them. Bookings stay pending_payment until payment is verified
    // (eSewa) or approved (demo card) — there is no pay-at-venue path.
    paymentService.assertProviderAvailable(paymentMethod);
    const status = 'pending_payment';

    let booking;
    if (hold) {
      hold.sportId = sportId;
      hold.startAt = startAt;
      hold.endAt = endAt;
      hold.status = status;
      hold.priceBreakdown = priceBreakdown;
      hold.paymentMethod = paymentMethod;
      hold.holdExpiresAt = undefined;
      if (notes) hold.notes = notes;
      if (createdByAdminId) hold.createdByAdminId = createdByAdminId;
      await hold.save();
      booking = hold;
    } else {
      booking = await Booking.create({
        bookingCode: await uniqueBookingCode(),
        userId: user._id,
        venueId: facility.venueId,
        facilityId: facility._id,
        sportId,
        startAt,
        endAt,
        status,
        priceBreakdown,
        paymentStatus: 'unpaid',
        paymentMethod,
        notes: notes || '',
        createdByAdminId,
      });
    }

    // Server-created payment attempt; amount comes from the booking total.
    const payment = await paymentService.createAttempt({ booking, provider: paymentMethod });

    await notify(user._id, {
      type: 'booking_created',
      title: 'Booking created — payment needed',
      message: `Booking ${booking.bookingCode} is waiting for payment. Pay with eSewa or demo card to confirm your slot.`,
      relatedEntityType: 'Booking',
      relatedEntityId: String(booking._id),
      email: user.email,
    });
    return { booking, payment };
  });
}

async function cancelBooking(booking, { reason, byAdmin = false } = {}) {
  const cancellable = ['hold', 'pending_payment', 'confirmed', 'checked_in'];
  if (!cancellable.includes(booking.status)) {
    throw badRequest(`Booking in status ${booking.status} cannot be cancelled`, 'INVALID_TRANSITION');
  }
  const totalPaisa = booking.priceBreakdown ? booking.priceBreakdown.totalPaisa : 0;
  const { refundPaisa, percent } = refundForCancellation(totalPaisa, booking.startAt);
  booking.cancellationReason = reason || '';
  booking.cancelledAt = new Date();
  booking.refundPaisa = booking.paymentStatus === 'paid' ? refundPaisa : 0;
  if (booking.paymentStatus === 'paid' && refundPaisa > 0) {
    booking.status = 'refund_pending';
    booking.paymentStatus = 'refund_pending';
    await Payment.updateOne(
      { _id: booking.paymentId },
      { $set: { status: 'refund_requested', 'refundRequest.reason': reason || 'Cancellation refund', 'refundRequest.requestedAt': new Date(), 'refundRequest.status': 'pending' } }
    );
  } else {
    booking.status = byAdmin ? 'cancelled_by_admin' : 'cancelled_by_user';
  }
  await booking.save();
  await notify(booking.userId, {
    type: 'booking_cancelled',
    title: 'Booking cancelled',
    message: `Booking ${booking.bookingCode} was cancelled. Refund: ${booking.refundPaisa} paisa (${percent}% policy).`,
    relatedEntityType: 'Booking',
    relatedEntityId: String(booking._id),
  });
  return booking;
}

module.exports = { createHold, createBooking, cancelBooking, uniqueBookingCode, HOLD_MINUTES };
