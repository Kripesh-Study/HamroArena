const Booking = require('../models/Booking');
const MaintenanceBlock = require('../models/MaintenanceBlock');
const { BLOCKING_STATUSES } = require('../models/Booking');
const { expireHolds } = require('../jobs/expireHolds');
const {
  kathmanduToUTC, kathmanduParts, weekdayKeyForDateStr,
  minutesOfDay, timeStrFromMinutes, diffDays,
} = require('../utils/timezone');
const { overlapsWithBuffer, overlaps } = require('../utils/overlap');
const { priceForSlot } = require('../utils/pricing');

const TIMEZONE = 'Asia/Kathmandu';

// Generate raw slots for a facility on a Kathmandu date (YYYY-MM-DD).
function generateSlots(facility, dateStr) {
  const dayKey = weekdayKeyForDateStr(dateStr);
  const hours = (facility.operatingHours && facility.operatingHours[dayKey]) || {};
  if (hours.closed) return { slots: [], closed: true };
  const openMin = minutesOfDay(hours.open || '06:00');
  const closeMin = minutesOfDay(hours.close || '22:00');
  const duration = facility.slotDurationMinutes || 60;
  const step = duration + (facility.bufferMinutes || 0);
  const slots = [];
  for (let start = openMin; start + duration <= closeMin; start += step) {
    const startTime = timeStrFromMinutes(start);
    const endTime = timeStrFromMinutes(start + duration);
    slots.push({
      startTime,
      endTime,
      startAt: kathmanduToUTC(dateStr, startTime),
      endAt: kathmanduToUTC(dateStr, endTime),
    });
  }
  return { slots, closed: false };
}

function isSpecialClosure(facility, dateStr) {
  return (facility.specialClosures || []).some((c) => c.date === dateStr);
}

// Full availability for one facility/date. Lazily expires holds first.
async function getAvailability(facility, dateStr, now = new Date()) {
  await expireHolds(now);
  const { slots, closed } = generateSlots(facility, dateStr);
  const closure = isSpecialClosure(facility, dateStr);
  const todayStr = kathmanduParts(now).dateStr;
  const advanceDays = diffDays(todayStr, dateStr);
  const beyondAdvance = advanceDays > (facility.maxAdvanceDays ?? 30);
  const leadMs = (facility.bookingLeadTimeMinutes || 0) * 60 * 1000;
  const buffer = facility.bufferMinutes || 0;

  let bookings = [];
  let blocks = [];
  if (slots.length) {
    const dayStart = slots[0].startAt;
    const dayEnd = slots[slots.length - 1].endAt;
    bookings = await Booking.find({
      facilityId: facility._id,
      status: { $in: BLOCKING_STATUSES },
      startAt: { $lt: new Date(dayEnd.getTime() + buffer * 60000) },
      endAt: { $gt: new Date(dayStart.getTime() - buffer * 60000) },
    }).lean();
    blocks = await MaintenanceBlock.find({
      facilityId: facility._id,
      startAt: { $lt: dayEnd },
      endAt: { $gt: dayStart },
    }).lean();
  }

  const result = slots.map((slot) => {
    let status = 'available';
    if (closure) status = 'blocked';
    else if (facility.status !== 'active') status = 'unavailable';
    else if (beyondAdvance || slot.startAt.getTime() < now.getTime() + leadMs) status = 'unavailable';
    else if (blocks.some((b) => overlaps(slot.startAt, slot.endAt, new Date(b.startAt), new Date(b.endAt)))) status = 'blocked';
    else {
      const hit = bookings.find((b) =>
        overlapsWithBuffer(slot.startAt, slot.endAt, new Date(b.startAt), new Date(b.endAt), buffer));
      if (hit) status = hit.status === 'hold' ? 'held' : 'booked';
    }
    return {
      startAt: slot.startAt.toISOString(),
      endAt: slot.endAt.toISOString(),
      startTime: slot.startTime,
      endTime: slot.endTime,
      status,
      priceBreakdown: priceForSlot(facility, slot.startAt),
    };
  });

  return {
    facilityId: String(facility._id),
    date: dateStr,
    timezone: TIMEZONE,
    closed,
    specialClosure: closure,
    slots: result,
  };
}

// Validate a requested booking range against facility policy.
// Returns { ok } or throws via caller-provided error factory usage:
// this returns { error: {code,message} } instead of throwing.
function validateRangePolicy(facility, startAt, endAt, now = new Date()) {
  if (!(startAt instanceof Date) || Number.isNaN(startAt.getTime()) ||
      !(endAt instanceof Date) || Number.isNaN(endAt.getTime())) {
    return { code: 'VALIDATION_ERROR', message: 'Invalid startAt/endAt' };
  }
  if (endAt <= startAt) return { code: 'VALIDATION_ERROR', message: 'endAt must be after startAt' };
  const durationMin = (endAt - startAt) / 60000;
  if (facility.minDurationMinutes && durationMin < facility.minDurationMinutes) {
    return { code: 'VALIDATION_ERROR', message: `Minimum booking duration is ${facility.minDurationMinutes} minutes` };
  }
  if (facility.maxDurationMinutes && durationMin > facility.maxDurationMinutes) {
    return { code: 'VALIDATION_ERROR', message: `Maximum booking duration is ${facility.maxDurationMinutes} minutes` };
  }
  if (startAt.getTime() < now.getTime() + (facility.bookingLeadTimeMinutes || 0) * 60000) {
    return { code: 'LEAD_TIME', message: 'Booking start is too soon (lead time not met)' };
  }
  const startParts = kathmanduParts(startAt);
  const todayStr = kathmanduParts(now).dateStr;
  if (diffDays(todayStr, startParts.dateStr) > (facility.maxAdvanceDays ?? 30)) {
    return { code: 'TOO_FAR_AHEAD', message: 'Booking date exceeds maximum advance window' };
  }
  if (isSpecialClosure(facility, startParts.dateStr)) {
    return { code: 'FACILITY_CLOSED', message: 'Facility is closed on this date' };
  }
  const hours = (facility.operatingHours && facility.operatingHours[startParts.dayKey]) || {};
  if (hours.closed) return { code: 'FACILITY_CLOSED', message: 'Facility is closed on this weekday' };
  const openAt = kathmanduToUTC(startParts.dateStr, hours.open || '06:00');
  const closeAt = kathmanduToUTC(startParts.dateStr, hours.close || '22:00');
  if (startAt < openAt || endAt > closeAt) {
    return { code: 'OUTSIDE_OPERATING_HOURS', message: 'Booking must be within operating hours' };
  }
  return null;
}

// Find a conflicting booking/block for a range. excludeBookingId lets a
// hold convert into its own booking without self-conflicting.
async function findConflict(facility, startAt, endAt, excludeBookingId) {
  await expireHolds();
  const buffer = facility.bufferMinutes || 0;
  const query = {
    facilityId: facility._id,
    status: { $in: BLOCKING_STATUSES },
    startAt: { $lt: new Date(endAt.getTime() + buffer * 60000) },
    endAt: { $gt: new Date(startAt.getTime() - buffer * 60000) },
  };
  if (excludeBookingId) query._id = { $ne: excludeBookingId };
  const candidates = await Booking.find(query).lean();
  const hit = candidates.find((b) =>
    overlapsWithBuffer(startAt, endAt, new Date(b.startAt), new Date(b.endAt), buffer));
  if (hit) return { type: 'booking', booking: hit };
  const blocks = await MaintenanceBlock.find({
    facilityId: facility._id,
    startAt: { $lt: endAt },
    endAt: { $gt: startAt },
  }).lean();
  if (blocks.length) return { type: 'maintenance', block: blocks[0] };
  return null;
}

module.exports = { generateSlots, isSpecialClosure, getAvailability, validateRangePolicy, findConflict, TIMEZONE };
