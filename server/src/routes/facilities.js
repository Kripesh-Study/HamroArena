const express = require('express');
const { z } = require('zod');
const Facility = require('../models/Facility');
const Venue = require('../models/Venue');
const Sport = require('../models/Sport');
const Review = require('../models/Review');
const { asyncHandler, sendSuccess, notFound, badRequest } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { parsePagination, listResponse } = require('../utils/pagination');
const { getAvailability } = require('../services/availabilityService');

const router = express.Router();

const listQuery = z.object({
  sport: z.string().optional(),
  city: z.string().optional(),
  area: z.string().optional(),
  type: z.enum(['indoor', 'outdoor']).optional(),
  search: z.string().optional(),
  minPricePaisa: z.coerce.number().int().min(0).optional(),
  maxPricePaisa: z.coerce.number().int().min(0).optional(),
  amenities: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  sort: z.enum(['recommended', 'price_asc', 'price_desc', 'rating', 'newest', 'name']).optional(),
});

// Ported fix: support "recommended" and "rating" sorts the client asks
// for (previously rejected by validation). Rating sorts by approved
// review average, then review count, then active-first, then newest.
async function findSortedFacilities(filter, sortKey, skip, limit) {
  if (sortKey === 'rating') {
    const candidates = await Facility.find(filter).select('_id status createdAt').lean();
    const total = candidates.length;
    if (total === 0) return { facilities: [], total: 0 };

    const ratings = await Review.aggregate([
      { $match: { facilityId: { $in: candidates.map((f) => f._id) }, status: 'approved' } },
      { $group: { _id: '$facilityId', avgRating: { $avg: '$rating' }, reviewCount: { $sum: 1 } } },
    ]);
    const ratingMap = new Map(ratings.map((r) => [String(r._id), r]));

    candidates.sort((a, b) => {
      const ra = ratingMap.get(String(a._id));
      const rb = ratingMap.get(String(b._id));
      const avgDiff = (rb?.avgRating ?? 0) - (ra?.avgRating ?? 0);
      if (avgDiff !== 0) return avgDiff;
      const countDiff = (rb?.reviewCount ?? 0) - (ra?.reviewCount ?? 0);
      if (countDiff !== 0) return countDiff;
      const statusDiff = (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1);
      if (statusDiff !== 0) return statusDiff;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

    const pageIds = candidates.slice(skip, skip + limit).map((f) => f._id);
    if (pageIds.length === 0) return { facilities: [], total };
    const docs = await Facility.find({ _id: { $in: pageIds } })
      .populate('venueId', 'name slug city area address')
      .populate('supportedSports', 'name slug');
    const byId = new Map(docs.map((d) => [String(d._id), d]));
    return { facilities: pageIds.map((id) => byId.get(String(id))).filter(Boolean), total };
  }

  const sortMap = {
    recommended: { status: 1, createdAt: -1 },
    price_asc: { basePricePaisa: 1 },
    price_desc: { basePricePaisa: -1 },
    newest: { createdAt: -1 },
    name: { name: 1 },
  };
  const sort = sortMap[sortKey] || { createdAt: -1 };

  const [facilities, total] = await Promise.all([
    Facility.find(filter).sort(sort).skip(skip).limit(limit)
      .populate('venueId', 'name slug city area address')
      .populate('supportedSports', 'name slug'),
    Facility.countDocuments(filter),
  ]);
  return { facilities, total };
}

router.get('/', validate({ query: listQuery }), asyncHandler(async (req, res) => {
  const q = req.query;
  const { page, limit, skip } = parsePagination(q);
  const filter = { status: { $in: ['active', 'closed'] } };

  if (q.sport) {
    let sport = null;
    if (/^[a-f0-9]{24}$/i.test(q.sport)) sport = await Sport.findById(q.sport);
    if (!sport) sport = await Sport.findOne({ slug: q.sport });
    if (!sport) return sendSuccess(res, 200, listResponse([], 0, page, limit));
    filter.supportedSports = sport._id;
  }
  if (q.type) filter.facilityType = q.type;
  if (q.minPricePaisa != null || q.maxPricePaisa != null) {
    filter.basePricePaisa = {};
    if (q.minPricePaisa != null) filter.basePricePaisa.$gte = q.minPricePaisa;
    if (q.maxPricePaisa != null) filter.basePricePaisa.$lte = q.maxPricePaisa;
  }
  if (q.amenities) filter.amenities = { $all: q.amenities.split(',').map((s) => s.trim()).filter(Boolean) };
  if (q.search) filter.$or = [{ name: new RegExp(escapeRegExp(q.search), 'i') }, { description: new RegExp(escapeRegExp(q.search), 'i') }];
  if (q.city || q.area) {
    const venueFilter = {};
    if (q.city) venueFilter.city = new RegExp(`^${escapeRegExp(q.city)}$`, 'i');
    if (q.area) venueFilter.area = new RegExp(escapeRegExp(q.area), 'i');
    const venues = await Venue.find(venueFilter).select('_id');
    filter.venueId = { $in: venues.map((v) => v._id) };
  }

  const { facilities, total } = await findSortedFacilities(filter, q.sort, skip, limit);

  let items = facilities.map((f) => f.toObject());
  if (q.date) {
    items = await Promise.all(items.map(async (item) => {
      const facility = facilities.find((f) => String(f._id) === String(item._id));
      const availability = await getAvailability(facility, q.date);
      const availableSlots = availability.slots.filter((s) => s.status === 'available').length;
      return { ...item, availabilitySummary: { date: q.date, availableSlots, totalSlots: availability.slots.length } };
    }));
  }
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

router.get('/:id/availability', asyncHandler(async (req, res) => {
  const date = req.query.date;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw badRequest('Query parameter date=YYYY-MM-DD is required', 'VALIDATION_ERROR');
  }
  const facility = await Facility.findById(req.params.id);
  if (!facility || facility.status === 'archived') throw notFound('Facility not found');
  const availability = await getAvailability(facility, date);
  return sendSuccess(res, 200, availability);
}));

router.get('/:id/reviews', asyncHandler(async (req, res) => {
  const facility = await Facility.findById(req.params.id);
  if (!facility) throw notFound('Facility not found');
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { facilityId: facility._id, status: 'approved' };
  const [reviews, total, agg] = await Promise.all([
    Review.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('userId', 'name'),
    Review.countDocuments(filter),
    Review.aggregate([
      { $match: { facilityId: facility._id, status: 'approved' } },
      { $group: { _id: null, avgRating: { $avg: '$rating' }, count: { $sum: 1 } } },
    ]),
  ]);
  const avgRating = agg.length ? Math.round(agg[0].avgRating * 10) / 10 : null;
  return sendSuccess(res, 200, { ...listResponse(reviews, total, page, limit), avgRating, reviewCount: total });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const facility = await Facility.findById(req.params.id)
    .populate('venueId')
    .populate('supportedSports', 'name slug');
  if (!facility || facility.status === 'archived') throw notFound('Facility not found');
  return sendSuccess(res, 200, facility);
}));

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = router;
