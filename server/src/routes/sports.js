const express = require('express');
const Sport = require('../models/Sport');
const { asyncHandler, sendSuccess, notFound } = require('../utils/errors');

const router = express.Router();

router.get('/', asyncHandler(async (req, res) => {
  const sports = await Sport.find({ isActive: true }).sort({ name: 1 });
  return sendSuccess(res, 200, { items: sports });
}));

router.get('/:slug', asyncHandler(async (req, res) => {
  const sport = await Sport.findOne({ slug: req.params.slug, isActive: true });
  if (!sport) throw notFound('Sport not found');
  return sendSuccess(res, 200, sport);
}));

module.exports = router;
