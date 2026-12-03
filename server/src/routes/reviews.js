const express = require('express');
const { z } = require('zod');
const Review = require('../models/Review');
const Booking = require('../models/Booking');
const { asyncHandler, sendSuccess, notFound, forbidden, badRequest, conflict } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
const createSchema = z.object({
  bookingId: objectId,
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(2000).optional(),
});
const reportSchema = z.object({ reason: z.string().max(1000).optional() });

router.post('/', validate({ body: createSchema }), asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.body.bookingId);
  if (!booking) throw notFound('Booking not found');
  if (String(booking.userId) !== String(req.user._id)) throw forbidden('Only the booking owner can review');
  if (booking.status !== 'completed') throw badRequest('Only completed bookings can be reviewed', 'NOT_ELIGIBLE');
  const existing = await Review.findOne({ bookingId: booking._id });
  if (existing) throw conflict('This booking already has a review', 'DUPLICATE_REVIEW');
  const review = await Review.create({
    bookingId: booking._id,
    userId: req.user._id,
    facilityId: booking.facilityId,
    rating: req.body.rating,
    comment: req.body.comment || '',
    status: 'pending',
  });
  return sendSuccess(res, 201, review, 'Review submitted for moderation');
}));

router.post('/:id/report', validate({ body: reportSchema }), asyncHandler(async (req, res) => {
  const review = await Review.findById(req.params.id);
  if (!review) throw notFound('Review not found');
  review.reports.push({ userId: req.user._id, reason: req.body.reason || '' });
  if (review.status === 'approved') review.status = 'flagged';
  await review.save();
  return sendSuccess(res, 200, { id: review._id, status: review.status }, 'Review reported');
}));

module.exports = router;
