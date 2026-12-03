const express = require('express');
const CompetitionRegistration = require('../models/CompetitionRegistration');
const Team = require('../models/Team');
const { asyncHandler, sendSuccess } = require('../utils/errors');
const { authenticate } = require('../middleware/auth');
const { parsePagination, listResponse } = require('../utils/pagination');

const router = express.Router();
router.use(authenticate);

router.get('/me', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const myTeams = await Team.find({
    $or: [{ captainId: req.user._id }, { 'members.userId': req.user._id }],
  }).select('_id');
  const filter = {
    $or: [
      { userId: req.user._id },
      { teamId: { $in: myTeams.map((t) => t._id) } },
    ],
  };
  if (req.query.status) filter.status = req.query.status;
  const [items, total] = await Promise.all([
    CompetitionRegistration.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate('competitionId', 'title slug status startAt registrationEndAt')
      .populate('teamId', 'name'),
    CompetitionRegistration.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

module.exports = router;
