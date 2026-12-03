const express = require('express');
const { z } = require('zod');
const mongoose = require('mongoose');
const User = require('../models/User');
const Sport = require('../models/Sport');
const Venue = require('../models/Venue');
const Facility = require('../models/Facility');
const MaintenanceBlock = require('../models/MaintenanceBlock');
const Booking = require('../models/Booking');
const { BOOKING_STATUSES } = require('../models/Booking');
const Payment = require('../models/Payment');
const Competition = require('../models/Competition');
const CompetitionRegistration = require('../models/CompetitionRegistration');
const { REGISTRATION_STATUSES } = require('../models/CompetitionRegistration');
const Fixture = require('../models/Fixture');
const Award = require('../models/Award');
const Review = require('../models/Review');
const SupportTicket = require('../models/SupportTicket');
const Announcement = require('../models/Announcement');
const AuditLog = require('../models/AuditLog');
const { asyncHandler, sendSuccess, notFound, forbidden, badRequest, conflict } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
const { normalizeRole } = require('../models/User');
const { normalizeAudience } = require('../models/Announcement');
const { parsePagination, listResponse } = require('../utils/pagination');
const { slugify } = require('../utils/codes');
const { audit } = require('../utils/audit');
const { notify } = require('../utils/notify');
const { toCsv } = require('../utils/csv');
const { createBooking, cancelBooking } = require('../services/bookingService');
const { generateSlots } = require('../services/availabilityService');
const { kathmanduParts, kathmanduToUTC, addDaysToDateStr } = require('../utils/timezone');
const { expireHolds } = require('../jobs/expireHolds');

const router = express.Router();
router.use(authenticate);

const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
const dayHours = z.object({ open: z.string().regex(/^\d{2}:\d{2}$/), close: z.string().regex(/^\d{2}:\d{2}$/), closed: z.boolean().optional() });
const operatingHours = z.object({
  mon: dayHours.optional(), tue: dayHours.optional(), wed: dayHours.optional(),
  thu: dayHours.optional(), fri: dayHours.optional(), sat: dayHours.optional(), sun: dayHours.optional(),
});

// ---------- Dashboard ----------
router.get('/dashboard', authorize('admin'), asyncHandler(async (req, res) => {
  await expireHolds();
  const now = new Date();
  const todayStr = kathmanduParts(now).dateStr;
  const dayStart = kathmanduToUTC(todayStr, '00:00');
  const dayEnd = kathmanduToUTC(addDaysToDateStr(todayStr, 1), '00:00');

  const weekStart = kathmanduToUTC(addDaysToDateStr(todayStr, -6), '00:00');
  const [bookingsToday, bookingsThisWeek, cancellations, noShows, revenueAgg, registrationsCount, upcomingBookings, facilities] = await Promise.all([
    Booking.countDocuments({ startAt: { $gte: dayStart, $lt: dayEnd }, status: { $in: ['confirmed', 'checked_in', 'completed', 'pending_payment'] } }),
    Booking.countDocuments({ startAt: { $gte: weekStart, $lt: dayEnd }, status: { $in: ['confirmed', 'checked_in', 'completed', 'pending_payment'] } }),
    Booking.countDocuments({ $or: [{ status: { $regex: '^cancelled_by_' } }, { status: { $in: ['refund_pending', 'refunded'] } }] }),
    Booking.countDocuments({ status: 'no_show' }),
    Payment.aggregate([
      { $match: { status: 'paid' } },
      { $group: { _id: null, total: { $sum: '$amountPaisa' } } },
    ]),
    CompetitionRegistration.countDocuments({ status: { $in: ['pending_review', 'approved', 'waitlisted'] } }),
    Booking.find({ startAt: { $gte: now }, status: { $in: ['confirmed', 'pending_payment'] } })
      .sort({ startAt: 1 }).limit(10)
      .populate('facilityId', 'name').populate('userId', 'name email'),
    Facility.find({ status: 'active' }).limit(50),
  ]);

  const occupancy = [];
  for (const facility of facilities) {
    const { slots } = generateSlots(facility, todayStr);
    const booked = await Booking.countDocuments({
      facilityId: facility._id,
      startAt: { $gte: dayStart, $lt: dayEnd },
      status: { $in: ['confirmed', 'checked_in', 'completed', 'pending_payment'] },
    });
    const rate = slots.length ? Math.round((booked / slots.length) * 1000) / 1000 : 0;
    occupancy.push({
      facilityId: facility._id,
      name: facility.name,
      facilityName: facility.name,
      bookedSlots: booked,
      totalSlots: slots.length,
      rate,
      occupancyRate: rate,
    });
  }

  const alerts = [];
  const pendingRefunds = await Payment.countDocuments({ status: 'refund_requested' });
  if (pendingRefunds) alerts.push({ type: 'refund_pending', count: pendingRefunds, message: `${pendingRefunds} refund request(s) awaiting decision` });
  const pendingReviews = await Review.countDocuments({ status: 'pending' });
  if (pendingReviews) alerts.push({ type: 'reviews_pending', count: pendingReviews, message: `${pendingReviews} review(s) awaiting moderation` });
  const openTickets = await SupportTicket.countDocuments({ status: { $in: ['open', 'in_progress'] } });
  if (openTickets) alerts.push({ type: 'support_open', count: openTickets, message: `${openTickets} open support ticket(s)` });

  return sendSuccess(res, 200, {
    bookingsToday,
    bookingsThisWeek,
    cancellations,
    noShows,
    revenuePaisaPaid: revenueAgg.length ? revenueAgg[0].total : 0,
    occupancy,
    registrationsCount,
    openTickets,
    upcomingBookingsCount: upcomingBookings.length,
    upcomingBookings,
    alerts,
  });
}));

// ---------- Venues ----------
const venueSchema = z.object({
  name: z.string().min(2).max(200),
  description: z.string().max(5000).optional(),
  address: z.string().max(500).optional(),
  area: z.string().max(200).optional(),
  city: z.string().max(200).optional(),
  amenities: z.array(z.string()).optional(),
  photos: z.array(z.string()).optional(),
  contact: z.object({ phone: z.string().optional(), email: z.string().optional() }).optional(),
  coordinates: z.object({ lat: z.number().optional(), lng: z.number().optional() }).optional(),
  operatingHours: operatingHours.optional(),
  status: z.enum(['active', 'closed', 'inactive']).optional(),
});
const venuePatchSchema = venueSchema.partial().refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });

router.get('/venues', authorize('admin'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { status: { $ne: 'archived' } };
  const [items, total] = await Promise.all([
    Venue.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Venue.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

router.post('/venues', authorize('admin'), validate({ body: venueSchema }), asyncHandler(async (req, res) => {
  const slug = slugify(req.body.name);
  const existing = await Venue.findOne({ slug });
  if (existing) throw conflict('Venue slug already exists', 'DUPLICATE');
  const venue = await Venue.create({ ...req.body, slug });
  return sendSuccess(res, 201, venue, 'Venue created');
}));

router.patch('/venues/:id', authorize('admin'), validate({ body: venuePatchSchema }), asyncHandler(async (req, res) => {
  const venue = await Venue.findById(req.params.id);
  if (!venue) throw notFound('Venue not found');
  Object.assign(venue, req.body);
  if (req.body.name) venue.slug = slugify(req.body.name);
  await venue.save();
  return sendSuccess(res, 200, venue, 'Venue updated');
}));

router.delete('/venues/:id', authorize('admin'), asyncHandler(async (req, res) => {
  const venue = await Venue.findById(req.params.id);
  if (!venue) throw notFound('Venue not found');
  venue.status = 'archived';
  await venue.save();
  await Facility.updateMany({ venueId: venue._id }, { $set: { status: 'archived' } });
  return sendSuccess(res, 200, venue, 'Venue archived');
}));

// ---------- Facilities ----------
const facilitySchema = z.object({
  venueId: objectId,
  name: z.string().min(2).max(200),
  description: z.string().max(5000).optional(),
  supportedSports: z.array(objectId).min(1),
  surface: z.string().max(200).optional(),
  facilityType: z.enum(['indoor', 'outdoor']).optional(),
  capacity: z.number().int().min(0).optional(),
  slotDurationMinutes: z.number().int().min(5).max(480).optional(),
  minDurationMinutes: z.number().int().min(5).optional(),
  maxDurationMinutes: z.number().int().min(5).optional(),
  bufferMinutes: z.number().int().min(0).max(240).optional(),
  bookingLeadTimeMinutes: z.number().int().min(0).optional(),
  maxAdvanceDays: z.number().int().min(0).max(365).optional(),
  basePricePaisa: z.number().int().min(0),
  weekendMultiplierBps: z.number().int().min(0).max(100000).optional(),
  peak: z.object({
    peakStartHour: z.number().int().min(0).max(23).optional(),
    peakEndHour: z.number().int().min(0).max(24).optional(),
    peakMultiplierBps: z.number().int().min(0).max(100000).optional(),
  }).optional(),
  operatingHours: operatingHours.optional(),
  specialClosures: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().optional() })).optional(),
  status: z.enum(['active', 'closed', 'inactive']).optional(),
  amenities: z.array(z.string()).optional(),
  photos: z.array(z.string()).optional(),
  rules: z.string().max(5000).optional(),
  cancellationPolicy: z.string().max(2000).optional(),
});
const facilityPatchSchema = facilitySchema.partial().omit({ venueId: true }).refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });

router.get('/facilities', authorize('admin'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { status: { $ne: 'archived' } };
  const [items, total] = await Promise.all([
    Facility.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate('venueId', 'name slug city area')
      .populate('supportedSports', 'name slug'),
    Facility.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

router.post('/facilities', authorize('admin'), validate({ body: facilitySchema }), asyncHandler(async (req, res) => {
  const venue = await Venue.findById(req.body.venueId);
  if (!venue) throw notFound('Venue not found');
  const facility = await Facility.create({ ...req.body, slug: slugify(req.body.name) });
  return sendSuccess(res, 201, facility, 'Facility created');
}));

router.patch('/facilities/:id', authorize('admin'), validate({ body: facilityPatchSchema }), asyncHandler(async (req, res) => {
  const facility = await Facility.findById(req.params.id);
  if (!facility) throw notFound('Facility not found');
  Object.assign(facility, req.body);
  await facility.save();
  return sendSuccess(res, 200, facility, 'Facility updated');
}));

router.delete('/facilities/:id', authorize('admin'), asyncHandler(async (req, res) => {
  const facility = await Facility.findById(req.params.id);
  if (!facility) throw notFound('Facility not found');
  facility.status = 'archived';
  await facility.save();
  return sendSuccess(res, 200, facility, 'Facility archived');
}));

const maintenanceSchema = z.object({
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  reason: z.string().max(1000).optional(),
});

router.post('/facilities/:id/maintenance-blocks', authorize('admin'), validate({ body: maintenanceSchema }), asyncHandler(async (req, res) => {
  const facility = await Facility.findById(req.params.id);
  if (!facility) throw notFound('Facility not found');
  const startAt = new Date(req.body.startAt);
  const endAt = new Date(req.body.endAt);
  if (endAt <= startAt) throw badRequest('endAt must be after startAt', 'VALIDATION_ERROR');
  const block = await MaintenanceBlock.create({
    facilityId: facility._id, venueId: facility.venueId, startAt, endAt,
    reason: req.body.reason || '', createdBy: req.user._id,
  });
  const impacted = await Booking.find({
    facilityId: facility._id,
    status: { $in: ['confirmed', 'pending_payment', 'hold'] },
    startAt: { $lt: endAt }, endAt: { $gt: startAt },
  }).select('bookingCode userId');
  return sendSuccess(res, 201, { block, impactedBookings: impacted }, 'Maintenance block created');
}));

router.delete('/maintenance-blocks/:id', authorize('admin'), asyncHandler(async (req, res) => {
  const block = await MaintenanceBlock.findById(req.params.id);
  if (!block) throw notFound('Maintenance block not found');
  await block.deleteOne();
  return sendSuccess(res, 200, {}, 'Maintenance block removed');
}));

// ---------- Bookings (admin) ----------
router.get('/bookings', authorize('admin'), asyncHandler(async (req, res) => {
  await expireHolds();
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.facilityId) filter.facilityId = req.query.facilityId;
  if (req.query.venueId) filter.venueId = req.query.venueId;
  if (req.query.sportId) filter.sportId = req.query.sportId;
  if (req.query.userId) filter.userId = req.query.userId;
  if (req.query.date) {
    const start = kathmanduToUTC(req.query.date, '00:00');
    const end = kathmanduToUTC(addDaysToDateStr(req.query.date, 1), '00:00');
    filter.startAt = { $gte: start, $lt: end };
  }
  if (req.query.from || req.query.to) {
    filter.startAt = {};
    if (req.query.from) filter.startAt.$gte = new Date(req.query.from);
    if (req.query.to) filter.startAt.$lte = new Date(req.query.to);
  }
  const [items, total] = await Promise.all([
    Booking.find(filter).sort({ startAt: -1 }).skip(skip).limit(limit)
      .populate('facilityId', 'name').populate('venueId', 'name city').populate('userId', 'name email phone').populate('sportId', 'name'),
    Booking.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

const adminBookingSchema = z.object({
  userId: objectId,
  facilityId: objectId,
  sportId: objectId,
  startAt: z.string().datetime(),
  endAt: z.string().datetime(),
  paymentMethod: z.enum(['esewa', 'card_demo']),
  notes: z.string().max(1000).optional(),
});

router.post('/bookings', authorize('admin'), validate({ body: adminBookingSchema }), asyncHandler(async (req, res) => {
  const targetUser = await User.findById(req.body.userId);
  if (!targetUser) throw notFound('User not found');
  const facility = await Facility.findById(req.body.facilityId);
  if (!facility) throw notFound('Facility not found');
  // Admin-created bookings follow the same payment flow: they start
  // pending_payment and the user pays (eSewa, or demo card in test mode).
  const { booking, payment } = await createBooking({
    user: targetUser,
    facilityId: req.body.facilityId,
    sportId: req.body.sportId,
    startAt: new Date(req.body.startAt),
    endAt: new Date(req.body.endAt),
    paymentMethod: req.body.paymentMethod,
    notes: req.body.notes,
    createdByAdminId: req.user._id,
  });
  return sendSuccess(res, 201, { booking, payment }, 'Booking created for user — waiting for payment');
}));

async function loadScopedBooking(req, bookingId) {
  const booking = await Booking.findById(bookingId);
  if (!booking) throw notFound('Booking not found');
  return booking;
}

const statusSchema = z.object({
  // Accept legacy cancel statuses from older clients, store the new names.
  status: z.preprocess(
    (v) => (v === 'cancelled_by_staff' ? 'cancelled_by_admin' : v === 'cancelled_by_customer' ? 'cancelled_by_user' : v),
    z.enum(BOOKING_STATUSES)
  ),
  reason: z.string().max(1000).optional(),
});

router.patch('/bookings/:id/status', authorize('admin'), validate({ body: statusSchema }), asyncHandler(async (req, res) => {
  const booking = await loadScopedBooking(req, req.params.id);
  const before = booking.status;
  const target = req.body.status;
  if (target === 'cancelled_by_admin') {
    await cancelBooking(booking, { reason: req.body.reason, byAdmin: true });
  } else {
    booking.status = target;
    if (target === 'checked_in') booking.checkedInAt = new Date();
    if (target === 'completed') booking.completedAt = new Date();
    if (target === 'refunded') { booking.paymentStatus = 'refunded'; }
    await booking.save();
  }
  await audit(req, { action: 'booking.status_changed', entityType: 'Booking', entityId: booking._id, before: { status: before }, after: { status: booking.status }, reason: req.body.reason });
  return sendSuccess(res, 200, booking, 'Booking status updated');
}));

router.post('/bookings/:id/check-in', authorize('admin'), asyncHandler(async (req, res) => {
  const booking = await loadScopedBooking(req, req.params.id);
  if (booking.status !== 'confirmed') throw badRequest(`Booking in status ${booking.status} cannot be checked in`, 'INVALID_TRANSITION');
  booking.status = 'checked_in';
  booking.checkedInAt = new Date();
  await booking.save();
  await audit(req, { action: 'booking.checked_in', entityType: 'Booking', entityId: booking._id });
  return sendSuccess(res, 200, booking, 'Checked in');
}));

router.post('/bookings/:id/complete', authorize('admin'), asyncHandler(async (req, res) => {
  const booking = await loadScopedBooking(req, req.params.id);
  if (!['checked_in', 'confirmed'].includes(booking.status)) throw badRequest(`Booking in status ${booking.status} cannot be completed`, 'INVALID_TRANSITION');
  booking.status = 'completed';
  booking.completedAt = new Date();
  await booking.save();
  await audit(req, { action: 'booking.completed', entityType: 'Booking', entityId: booking._id });
  return sendSuccess(res, 200, booking, 'Booking completed');
}));

router.post('/bookings/:id/no-show', authorize('admin'), asyncHandler(async (req, res) => {
  const booking = await loadScopedBooking(req, req.params.id);
  if (!['confirmed', 'checked_in'].includes(booking.status)) throw badRequest(`Booking in status ${booking.status} cannot be marked no-show`, 'INVALID_TRANSITION');
  booking.status = 'no_show';
  await booking.save();
  await audit(req, { action: 'booking.no_show', entityType: 'Booking', entityId: booking._id });
  return sendSuccess(res, 200, booking, 'Marked no-show');
}));

// ---------- Users ----------
router.get('/users', authorize('admin'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.role) filter.role = normalizeRole(req.query.role) === 'admin' ? 'admin' : { $ne: 'admin' };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.search) filter.$or = [{ name: new RegExp(escapeRegExp(req.query.search), 'i') }, { email: new RegExp(escapeRegExp(req.query.search), 'i') }];
  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(users.map((u) => u.toSafeJSON()), total, page, limit));
}));

const userPatchSchema = z.object({
  role: z.enum(['user', 'admin']).optional(),
  status: z.enum(['active', 'suspended', 'pending_verification']).optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });

router.patch('/users/:id', authorize('admin'), validate({ body: userPatchSchema }), asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw notFound('User not found');
  const before = { role: normalizeRole(user.role), status: user.status };
  if (req.body.role === 'user' && normalizeRole(user.role) === 'admin') {
    const adminCount = await User.countDocuments({ role: 'admin' });
    if (adminCount <= 1) throw badRequest('Cannot remove the last admin. Make another user admin first.', 'LAST_ADMIN');
  }
  Object.assign(user, req.body);
  await user.save();
  await audit(req, { action: 'user.updated', entityType: 'User', entityId: user._id, before, after: { role: user.role, status: user.status } });
  return sendSuccess(res, 200, user.toSafeJSON(), 'User updated');
}));

// ---------- Sports ----------
const sportSchema = z.object({
  name: z.string().min(2).max(100),
  icon: z.string().max(100).optional(),
  description: z.string().max(2000).optional(),
  isActive: z.boolean().optional(),
});

router.post('/sports', authorize('admin'), validate({ body: sportSchema }), asyncHandler(async (req, res) => {
  const slug = slugify(req.body.name);
  if (await Sport.findOne({ slug })) throw conflict('Sport already exists', 'DUPLICATE');
  const sport = await Sport.create({ ...req.body, slug });
  return sendSuccess(res, 201, sport, 'Sport created');
}));

router.patch('/sports/:id', authorize('admin'), validate({ body: sportSchema.partial() }), asyncHandler(async (req, res) => {
  const sport = await Sport.findById(req.params.id);
  if (!sport) throw notFound('Sport not found');
  Object.assign(sport, req.body);
  if (req.body.name) sport.slug = slugify(req.body.name);
  await sport.save();
  return sendSuccess(res, 200, sport, 'Sport updated');
}));

// ---------- Competitions ----------
const competitionSchema = z.object({
  title: z.string().min(3).max(200),
  sportId: objectId,
  description: z.string().max(10000).optional(),
  coverImage: z.string().max(500).optional(),
  venueId: objectId.optional(),
  facilityIds: z.array(objectId).optional(),
  participantType: z.enum(['individual', 'team']).optional(),
  format: z.string().max(100).optional(),
  eligibility: z.string().max(5000).optional(),
  registrationStartAt: z.string().datetime(),
  registrationEndAt: z.string().datetime(),
  startAt: z.string().datetime().optional(),
  endAt: z.string().datetime().optional(),
  capacity: z.number().int().min(1).max(10000).optional(),
  entryFeePaisa: z.number().int().min(0).optional(),
  prizes: z.array(z.object({ position: z.string().optional(), description: z.string().optional() })).optional(),
  rules: z.string().max(10000).optional(),
  registrationReviewMode: z.enum(['auto', 'manual']).optional(),
  visibility: z.enum(['public', 'private', 'invite_only']).optional(),
  contact: z.string().max(500).optional(),
});
const competitionPatchSchema = competitionSchema.partial().extend({
  status: z.enum(['draft', 'published', 'registration_open', 'registration_closed', 'in_progress', 'completed', 'cancelled']).optional(),
});

router.get('/competitions', authorize('admin'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const [items, total] = await Promise.all([
    Competition.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('sportId', 'name slug'),
    Competition.countDocuments({}),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

router.post('/competitions', authorize('admin'), validate({ body: competitionSchema }), asyncHandler(async (req, res) => {
  const slug = slugify(req.body.title);
  if (await Competition.findOne({ slug })) throw conflict('Competition slug already exists', 'DUPLICATE');
  const competition = await Competition.create({ ...req.body, slug, organizerId: req.user._id, status: 'draft' });
  return sendSuccess(res, 201, competition, 'Competition created');
}));

router.patch('/competitions/:id', authorize('admin'), validate({ body: competitionPatchSchema }), asyncHandler(async (req, res) => {
  const competition = await Competition.findById(req.params.id);
  if (!competition) throw notFound('Competition not found');
  Object.assign(competition, req.body);
  if (req.body.title) competition.slug = slugify(req.body.title);
  await competition.save();
  return sendSuccess(res, 200, competition, 'Competition updated');
}));

router.post('/competitions/:id/publish', authorize('admin'), asyncHandler(async (req, res) => {
  const competition = await Competition.findById(req.params.id);
  if (!competition) throw notFound('Competition not found');
  const now = new Date();
  competition.status = now >= competition.registrationStartAt && now <= competition.registrationEndAt ? 'registration_open' : 'published';
  await competition.save();
  await audit(req, { action: 'competition.published', entityType: 'Competition', entityId: competition._id, after: { status: competition.status } });
  return sendSuccess(res, 200, competition, 'Competition published');
}));

router.post('/competitions/:id/close-registration', authorize('admin'), asyncHandler(async (req, res) => {
  const competition = await Competition.findById(req.params.id);
  if (!competition) throw notFound('Competition not found');
  competition.status = 'registration_closed';
  await competition.save();
  await audit(req, { action: 'competition.registration_closed', entityType: 'Competition', entityId: competition._id });
  return sendSuccess(res, 200, competition, 'Registration closed');
}));

router.get('/competitions/:id/registrations', authorize('admin'), asyncHandler(async (req, res) => {
  const competition = await Competition.findById(req.params.id);
  if (!competition) throw notFound('Competition not found');
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { competitionId: competition._id };
  if (req.query.status) filter.status = req.query.status;
  const [items, total] = await Promise.all([
    CompetitionRegistration.find(filter).sort({ createdAt: 1 }).skip(skip).limit(limit)
      .populate('userId', 'name email').populate('teamId', 'name'),
    CompetitionRegistration.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

const registrationStatusSchema = z.object({
  status: z.enum(REGISTRATION_STATUSES),
  reviewNotes: z.string().max(2000).optional(),
});

router.patch('/registrations/:id/status', authorize('admin'), validate({ body: registrationStatusSchema }), asyncHandler(async (req, res) => {
  const registration = await CompetitionRegistration.findById(req.params.id);
  if (!registration) throw notFound('Registration not found');
  registration.status = req.body.status;
  registration.reviewNotes = req.body.reviewNotes || registration.reviewNotes;
  registration.reviewedBy = req.user._id;
  registration.reviewedAt = new Date();
  await registration.save();
  const targetUserId = registration.userId;
  if (targetUserId) {
    await notify(targetUserId, {
      type: 'registration_status',
      title: 'Registration status updated',
      message: `Your competition registration is now ${registration.status}.`,
      relatedEntityType: 'CompetitionRegistration',
      relatedEntityId: String(registration._id),
    });
  }
  await audit(req, { action: 'registration.status_changed', entityType: 'CompetitionRegistration', entityId: registration._id, after: { status: registration.status } });
  return sendSuccess(res, 200, registration, 'Registration updated');
}));

// ---------- Fixtures / Awards ----------
const fixtureSchema = z.object({
  round: z.string().max(100).optional(),
  participantAId: z.string().min(1),
  participantBId: z.string().min(1),
  participantAName: z.string().max(200).optional(),
  participantBName: z.string().max(200).optional(),
  scheduledAt: z.string().datetime().optional(),
  venueId: objectId.optional(),
  facilityId: objectId.optional(),
  notes: z.string().max(2000).optional(),
});

router.post('/competitions/:id/fixtures', authorize('admin'), validate({ body: fixtureSchema }), asyncHandler(async (req, res) => {
  const competition = await Competition.findById(req.params.id);
  if (!competition) throw notFound('Competition not found');
  if (req.body.participantAId === req.body.participantBId) throw badRequest('Participants must differ', 'VALIDATION_ERROR');
  const fixture = await Fixture.create({ ...req.body, competitionId: competition._id, status: 'scheduled' });
  return sendSuccess(res, 201, fixture, 'Fixture created');
}));

const fixturePatchSchema = fixtureSchema.partial().extend({
  status: z.enum(['scheduled', 'in_progress', 'completed', 'postponed', 'cancelled']).optional(),
});

router.patch('/fixtures/:id', authorize('admin'), validate({ body: fixturePatchSchema }), asyncHandler(async (req, res) => {
  const fixture = await Fixture.findById(req.params.id);
  if (!fixture) throw notFound('Fixture not found');
  Object.assign(fixture, req.body);
  await fixture.save();
  return sendSuccess(res, 200, fixture, 'Fixture updated');
}));

const resultSchema = z.object({ scoreA: z.number().int().min(0), scoreB: z.number().int().min(0) });

router.post('/fixtures/:id/result', authorize('admin'), validate({ body: resultSchema }), asyncHandler(async (req, res) => {
  const fixture = await Fixture.findById(req.params.id);
  if (!fixture) throw notFound('Fixture not found');
  fixture.scoreA = req.body.scoreA;
  fixture.scoreB = req.body.scoreB;
  fixture.status = 'completed';
  fixture.resultApproved = false;
  fixture.resultSubmittedBy = req.user._id;
  fixture.winnerId = req.body.scoreA > req.body.scoreB ? fixture.participantAId : req.body.scoreB > req.body.scoreA ? fixture.participantBId : undefined;
  await fixture.save();
  return sendSuccess(res, 200, fixture, 'Result submitted');
}));

router.post('/fixtures/:id/approve-result', authorize('admin'), asyncHandler(async (req, res) => {
  const fixture = await Fixture.findById(req.params.id);
  if (!fixture) throw notFound('Fixture not found');
  if (fixture.status !== 'completed' || fixture.scoreA == null) throw badRequest('Fixture has no result to approve', 'NO_RESULT');
  fixture.resultApproved = true;
  fixture.resultApprovedBy = req.user._id;
  await fixture.save();
  await audit(req, { action: 'fixture.result_approved', entityType: 'Fixture', entityId: fixture._id });
  return sendSuccess(res, 200, fixture, 'Result approved');
}));

const awardSchema = z.object({
  category: z.string().max(200).optional(),
  position: z.string().max(100).optional(),
  recipientUserId: objectId.optional(),
  recipientTeamId: objectId.optional(),
  recipientName: z.string().max(200).optional(),
  prizeDescription: z.string().max(2000).optional(),
  status: z.enum(['planned', 'approved', 'awarded', 'acknowledged']).optional(),
});

router.post('/competitions/:id/awards', authorize('admin'), validate({ body: awardSchema }), asyncHandler(async (req, res) => {
  const competition = await Competition.findById(req.params.id);
  if (!competition) throw notFound('Competition not found');
  const award = await Award.create({ ...req.body, competitionId: competition._id, awardedAt: req.body.status === 'awarded' ? new Date() : undefined });
  return sendSuccess(res, 201, award, 'Award created');
}));

router.patch('/awards/:id', authorize('admin'), validate({ body: awardSchema.partial() }), asyncHandler(async (req, res) => {
  const award = await Award.findById(req.params.id);
  if (!award) throw notFound('Award not found');
  Object.assign(award, req.body);
  if (req.body.status === 'awarded' && !award.awardedAt) award.awardedAt = new Date();
  if (req.body.status === 'acknowledged') award.acknowledgedAt = new Date();
  await award.save();
  return sendSuccess(res, 200, award, 'Award updated');
}));

// ---------- Reviews ----------
router.get('/reviews', authorize('admin'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.facilityId) filter.facilityId = req.query.facilityId;
  const [items, total] = await Promise.all([
    Review.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('userId', 'name email').populate('facilityId', 'name'),
    Review.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

const moderationSchema = z.object({
  status: z.enum(['pending', 'approved', 'hidden', 'flagged']),
  moderationNote: z.string().max(1000).optional(),
});

router.patch('/reviews/:id/moderation', authorize('admin'), validate({ body: moderationSchema }), asyncHandler(async (req, res) => {
  const review = await Review.findById(req.params.id);
  if (!review) throw notFound('Review not found');
  review.status = req.body.status;
  if (req.body.moderationNote) review.moderationNote = req.body.moderationNote;
  await review.save();
  await audit(req, { action: 'review.moderated', entityType: 'Review', entityId: review._id, after: { status: review.status } });
  return sendSuccess(res, 200, review, 'Review moderated');
}));

// ---------- Support ----------
router.get('/support/tickets', authorize('admin'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.category) filter.category = req.query.category;
  const [items, total] = await Promise.all([
    SupportTicket.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit).populate('userId', 'name email'),
    SupportTicket.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

const supportPatchSchema = z.object({
  status: z.enum(['open', 'in_progress', 'waiting_customer', 'resolved', 'closed']).optional(),
  reply: z.string().max(5000).optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  assignedTo: objectId.optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });

router.patch('/support/tickets/:id', authorize('admin'), validate({ body: supportPatchSchema }), asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.findById(req.params.id);
  if (!ticket) throw notFound('Ticket not found');
  if (req.body.status) ticket.status = req.body.status;
  if (req.body.priority) ticket.priority = req.body.priority;
  if (req.body.assignedTo) ticket.assignedTo = req.body.assignedTo;
  if (req.body.reply) {
    ticket.messages.push({ authorId: req.user._id, authorRole: req.user.role, body: req.body.reply });
    if (!req.body.status) ticket.status = 'waiting_customer';
    await notify(ticket.userId, {
      type: 'support_reply',
      title: 'Support reply',
      message: `Support replied to ticket ${ticket.ticketCode}.`,
      relatedEntityType: 'SupportTicket',
      relatedEntityId: String(ticket._id),
    });
  }
  await ticket.save();
  return sendSuccess(res, 200, ticket, 'Ticket updated');
}));

// ---------- Announcements ----------
const announcementSchema = z.object({
  title: z.string().min(3).max(300),
  body: z.string().max(10000).optional(),
  audience: z.preprocess((v) => (v == null ? v : normalizeAudience(v)), z.enum(['public', 'users', 'admins'])).optional(),
  relatedCompetitionId: objectId.optional(),
  publishAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().optional(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
});

router.post('/announcements', authorize('admin'), validate({ body: announcementSchema }), asyncHandler(async (req, res) => {
  const announcement = await Announcement.create({ ...req.body, createdBy: req.user._id });
  return sendSuccess(res, 201, announcement, 'Announcement created');
}));

router.patch('/announcements/:id', authorize('admin'), validate({ body: announcementSchema.partial() }), asyncHandler(async (req, res) => {
  const announcement = await Announcement.findById(req.params.id);
  if (!announcement) throw notFound('Announcement not found');
  Object.assign(announcement, req.body);
  await announcement.save();
  return sendSuccess(res, 200, announcement, 'Announcement updated');
}));

router.delete('/announcements/:id', authorize('admin'), asyncHandler(async (req, res) => {
  const announcement = await Announcement.findById(req.params.id);
  if (!announcement) throw notFound('Announcement not found');
  announcement.status = 'archived';
  await announcement.save();
  return sendSuccess(res, 200, announcement, 'Announcement archived');
}));

// ---------- Payments / refunds ----------
router.get('/payments', authorize('admin'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.provider) filter.provider = req.query.provider;
  if (req.query.status) filter.status = req.query.status;
  if (req.query.bookingId) filter.bookingId = req.query.bookingId;
  const [items, total] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('bookingId', 'bookingCode').populate('userId', 'name email'),
    Payment.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

const refundDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  amountPaisa: z.number().int().min(0).optional(),
  note: z.string().max(1000).optional(),
});

router.post('/payments/:id/refund-decision', authorize('admin'), validate({ body: refundDecisionSchema }), asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id);
  if (!payment) throw notFound('Payment not found');
  if (payment.status !== 'refund_requested' && payment.refundRequest.status !== 'pending') {
    throw badRequest('No pending refund request for this payment', 'NO_REFUND_REQUEST');
  }
  const booking = await Booking.findById(payment.bookingId);
  if (req.body.decision === 'approved') {
    const amountPaisa = req.body.amountPaisa != null ? req.body.amountPaisa : (booking ? booking.refundPaisa || payment.amountPaisa : payment.amountPaisa);
    payment.status = amountPaisa >= payment.amountPaisa ? 'refunded' : 'partially_refunded';
    payment.refunds.push({ amountPaisa, reason: payment.refundRequest.reason, status: 'approved', decidedBy: req.user._id, decidedAt: new Date() });
    payment.refundRequest.status = 'approved';
    if (booking) {
      booking.status = 'refunded';
      booking.paymentStatus = payment.status === 'refunded' ? 'refunded' : 'partially_refunded';
      booking.refundPaisa = amountPaisa;
      await booking.save();
    }
  } else {
    payment.status = 'paid';
    payment.refundRequest.status = 'rejected';
    if (booking) {
      booking.paymentStatus = 'paid';
      if (booking.status === 'refund_pending') booking.status = 'cancelled_by_user';
      await booking.save();
    }
  }
  await payment.save();
  await notify(payment.userId, {
    type: 'refund_update',
    title: 'Refund decision',
    message: `Your refund request was ${req.body.decision}.`,
    relatedEntityType: 'Payment',
    relatedEntityId: String(payment._id),
  });
  await audit(req, { action: 'payment.refund_decision', entityType: 'Payment', entityId: payment._id, after: { decision: req.body.decision, status: payment.status } });
  return sendSuccess(res, 200, payment, 'Refund decision recorded');
}));

// Record a provider refund completed via merchant dashboard/API. This
// never claims an automatic provider refund happened unless a provider
// reference from a real dashboard/API refund is supplied and recorded.
const recordRefundSchema = z.object({
  amountPaisa: z.number().int().min(1),
  reason: z.string().min(3).max(1000),
  providerReference: z.string().max(200).optional(),
});

router.post('/payments/:id/refunds', authorize('admin'), validate({ body: recordRefundSchema }), asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id);
  if (!payment) throw notFound('Payment not found');
  if (!['paid', 'refund_requested', 'partially_refunded'].includes(payment.status)) {
    throw badRequest(`Payment in status ${payment.status} cannot be refunded`, 'INVALID_TRANSITION');
  }
  const alreadyRefunded = (payment.refunds || []).reduce((sum, r) => sum + (r.amountPaisa || 0), 0);
  if (alreadyRefunded + req.body.amountPaisa > payment.amountPaisa) {
    throw badRequest('Refund amount exceeds the paid amount', 'REFUND_EXCEEDS_PAID');
  }
  payment.refunds.push({
    amountPaisa: req.body.amountPaisa,
    reason: req.body.reason,
    providerReference: req.body.providerReference || '',
    status: payment.provider === 'card_demo' ? 'demo_recorded' : (req.body.providerReference ? 'provider_recorded' : 'recorded_manual'),
    decidedBy: req.user._id,
    decidedAt: new Date(),
  });
  const totalRefunded = alreadyRefunded + req.body.amountPaisa;
  payment.status = totalRefunded >= payment.amountPaisa ? 'refunded' : 'partially_refunded';
  if (payment.refundRequest.status === 'pending') payment.refundRequest.status = 'approved';
  payment.logEvent('refund_recorded', { amountPaisa: req.body.amountPaisa, providerReference: req.body.providerReference || null });
  await payment.save();

  const booking = await Booking.findById(payment.bookingId);
  if (booking) {
    booking.paymentStatus = payment.status === 'refunded' ? 'refunded' : 'partially_refunded';
    booking.refundPaisa = totalRefunded;
    if (payment.status === 'refunded') booking.status = 'refunded';
    await booking.save();
  }
  await notify(payment.userId, {
    type: 'refund_update',
    title: 'Refund recorded',
    message: `A refund of ${req.body.amountPaisa} paisa was recorded for your payment.`,
    relatedEntityType: 'Payment',
    relatedEntityId: String(payment._id),
  });
  await audit(req, {
    action: 'payment.refund_recorded', entityType: 'Payment', entityId: payment._id,
    after: { amountPaisa: req.body.amountPaisa, providerReference: req.body.providerReference || null, status: payment.status },
    reason: req.body.reason,
  });
  return sendSuccess(res, 201, payment, 'Refund recorded');
}));

// ---------- Reports ----------
function dateRange(req) {
  const from = req.query.from ? new Date(req.query.from) : new Date(Date.now() - 30 * 86400000);
  const to = req.query.to ? new Date(req.query.to) : new Date();
  return { from, to };
}

function sendReport(req, res, data, csvRows, csvColumns, filename) {
  if (req.query.format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(toCsv(csvRows, csvColumns));
  }
  return sendSuccess(res, 200, data);
}

router.get('/reports/bookings', authorize('admin'), asyncHandler(async (req, res) => {
  const { from, to } = dateRange(req);
  const bookings = await Booking.find({ startAt: { $gte: from, $lte: to } }).sort({ startAt: 1 })
    .populate('facilityId', 'name').populate('userId', 'name');
  const byStatus = {};
  bookings.forEach((b) => { byStatus[b.status] = (byStatus[b.status] || 0) + 1; });
  return sendReport(req, res,
    { from, to, total: bookings.length, byStatus, bookings },
    bookings,
    [
      { label: 'bookingCode', value: (b) => b.bookingCode },
      { label: 'status', value: (b) => b.status },
      { label: 'startAt', value: (b) => b.startAt.toISOString() },
      { label: 'endAt', value: (b) => b.endAt.toISOString() },
      { label: 'facility', value: (b) => (b.facilityId && b.facilityId.name) || '' },
      { label: 'user', value: (b) => (b.userId && b.userId.name) || '' },
      { label: 'totalPaisa', value: (b) => b.priceBreakdown.totalPaisa },
      { label: 'paymentStatus', value: (b) => b.paymentStatus },
    ],
    'bookings-report.csv');
}));

router.get('/reports/revenue', authorize('admin'), asyncHandler(async (req, res) => {
  const { from, to } = dateRange(req);
  const payments = await Payment.find({ status: 'paid', paidAt: { $gte: from, $lte: to } }).sort({ paidAt: 1 });
  const totalPaisa = payments.reduce((sum, p) => sum + p.amountPaisa, 0);
  return sendReport(req, res,
    { from, to, totalPaisa, currency: 'NPR', count: payments.length, payments },
    payments,
    [
      { label: 'paymentId', value: (p) => String(p._id) },
      { label: 'bookingId', value: (p) => String(p.bookingId) },
      { label: 'amountPaisa', value: (p) => p.amountPaisa },
      { label: 'method', value: (p) => p.provider },
      { label: 'paidAt', value: (p) => (p.paidAt ? p.paidAt.toISOString() : '') },
    ],
    'revenue-report.csv');
}));

router.get('/reports/occupancy', authorize('admin'), asyncHandler(async (req, res) => {
  const { from, to } = dateRange(req);
  const facilityFilter = { status: 'active' };
  const facilities = await Facility.find(facilityFilter);
  const rows = [];
  for (const facility of facilities) {
    const bookedSlots = await Booking.countDocuments({
      facilityId: facility._id,
      startAt: { $gte: from, $lte: to },
      status: { $in: ['confirmed', 'checked_in', 'completed', 'pending_payment'] },
    });
    let totalSlots = 0;
    let cursor = kathmanduParts(from).dateStr;
    const endStr = kathmanduParts(to).dateStr;
    for (let i = 0; i < 366 && cursor <= endStr; i += 1) {
      totalSlots += generateSlots(facility, cursor).slots.length;
      cursor = addDaysToDateStr(cursor, 1);
    }
    rows.push({
      facilityId: facility._id, name: facility.name, bookedSlots, totalSlots,
      rate: totalSlots ? Math.round((bookedSlots / totalSlots) * 1000) / 1000 : 0,
    });
  }
  return sendReport(req, res, { from, to, occupancy: rows }, rows, [
    { label: 'facilityId', value: (r) => String(r.facilityId) },
    { label: 'name', value: (r) => r.name },
    { label: 'bookedSlots', value: (r) => r.bookedSlots },
    { label: 'totalSlots', value: (r) => r.totalSlots },
    { label: 'rate', value: (r) => r.rate },
  ], 'occupancy-report.csv');
}));

router.get('/reports/competitions', authorize('admin'), asyncHandler(async (req, res) => {
  const competitions = await Competition.find({}).sort({ createdAt: -1 });
  const rows = [];
  for (const c of competitions) {
    const registrations = await CompetitionRegistration.countDocuments({ competitionId: c._id });
    const approved = await CompetitionRegistration.countDocuments({ competitionId: c._id, status: 'approved' });
    rows.push({ competitionId: c._id, title: c.title, status: c.status, capacity: c.capacity, registrations, approved });
  }
  return sendReport(req, res, { competitions: rows }, rows, [
    { label: 'competitionId', value: (r) => String(r.competitionId) },
    { label: 'title', value: (r) => r.title },
    { label: 'status', value: (r) => r.status },
    { label: 'capacity', value: (r) => r.capacity },
    { label: 'registrations', value: (r) => r.registrations },
    { label: 'approved', value: (r) => r.approved },
  ], 'competitions-report.csv');
}));

// ---------- Audit logs ----------
router.get('/audit-logs', authorize('admin'), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.action) filter.action = req.query.action;
  if (req.query.entityType) filter.entityType = req.query.entityType;
  if (req.query.actorUserId) filter.actorUserId = req.query.actorUserId;
  const [items, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('actorUserId', 'name email'),
    AuditLog.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = router;
