const express = require('express');
const Notification = require('../models/Notification');
const { asyncHandler, sendSuccess, notFound } = require('../utils/errors');
const { authenticate } = require('../middleware/auth');
const { parsePagination, listResponse } = require('../utils/pagination');

const router = express.Router();
router.use(authenticate);

router.get('/me', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { userId: req.user._id };
  if (req.query.unread === 'true') filter.readAt = null;
  const [items, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId: req.user._id, readAt: null }),
  ]);
  return sendSuccess(res, 200, { ...listResponse(items, total, page, limit), unreadCount });
}));

router.patch('/me/read-all', asyncHandler(async (req, res) => {
  await Notification.updateMany({ userId: req.user._id, readAt: null }, { $set: { readAt: new Date() } });
  return sendSuccess(res, 200, {}, 'All notifications marked read');
}));

router.patch('/:id/read', asyncHandler(async (req, res) => {
  const notification = await Notification.findOne({ _id: req.params.id, userId: req.user._id });
  if (!notification) throw notFound('Notification not found');
  notification.readAt = new Date();
  await notification.save();
  return sendSuccess(res, 200, notification);
}));

module.exports = router;
