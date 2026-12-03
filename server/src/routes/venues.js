const express = require('express');
const { z } = require('zod');
const Venue = require('../models/Venue');
const { asyncHandler, sendSuccess, notFound } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { parsePagination, listResponse } = require('../utils/pagination');

const router = express.Router();

const listQuery = z.object({
  city: z.string().optional(),
  area: z.string().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  sort: z.enum(['name', 'newest', 'city']).optional(),
});

router.get('/', validate({ query: listQuery }), asyncHandler(async (req, res) => {
  const { city, area, search } = req.query;
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { status: { $in: ['active', 'closed'] } };
  if (city) filter.city = new RegExp(`^${escapeRegExp(city)}$`, 'i');
  if (area) filter.area = new RegExp(escapeRegExp(area), 'i');
  if (search) filter.$or = [{ name: new RegExp(escapeRegExp(search), 'i') }, { description: new RegExp(escapeRegExp(search), 'i') }];
  const sortMap = { name: { name: 1 }, newest: { createdAt: -1 }, city: { city: 1, name: 1 } };
  const sort = sortMap[req.query.sort] || { name: 1 };
  const [items, total] = await Promise.all([
    Venue.find(filter).sort(sort).skip(skip).limit(limit),
    Venue.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

router.get('/:slugOrId', asyncHandler(async (req, res) => {
  let venue = null;
  if (/^[a-f0-9]{24}$/i.test(req.params.slugOrId)) venue = await Venue.findById(req.params.slugOrId);
  if (!venue) venue = await Venue.findOne({ slug: req.params.slugOrId });
  if (!venue || venue.status === 'archived') throw notFound('Venue not found');
  return sendSuccess(res, 200, venue);
}));

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = router;
