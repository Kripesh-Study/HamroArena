const express = require('express');
const Announcement = require('../models/Announcement');
const { asyncHandler, sendSuccess } = require('../utils/errors');
const { parsePagination, listResponse } = require('../utils/pagination');
const { optionalAuthenticate, isAdmin } = require('../middleware/auth');

const router = express.Router();

// Audiences: "public" shows to everyone, "users" to signed-in users,
// "admins" to admins only. Legacy audience values are normalized on
// save; old public rows keep showing.
router.get('/', optionalAuthenticate, asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const now = new Date();
  const audiences = ['public'];
  if (req.user) audiences.push('users');
  if (isAdmin(req.user)) audiences.push('admins');
  const filter = {
    status: 'published',
    audience: { $in: audiences },
    publishAt: { $lte: now },
    $or: [{ expiresAt: null }, { expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }],
  };
  const [items, total] = await Promise.all([
    Announcement.find(filter).sort({ publishAt: -1 }).skip(skip).limit(limit),
    Announcement.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

module.exports = router;
