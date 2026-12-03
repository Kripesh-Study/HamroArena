const express = require('express');
const { z } = require('zod');
const Competition = require('../models/Competition');
const CompetitionRegistration = require('../models/CompetitionRegistration');
const Fixture = require('../models/Fixture');
const Award = require('../models/Award');
const { asyncHandler, sendSuccess, notFound, badRequest } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { parsePagination, listResponse } = require('../utils/pagination');
const { findCompetition, registerForCompetition, getStandings } = require('../services/competitionService');

const router = express.Router();

const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
const listQuery = z.object({
  sport: z.string().optional(),
  status: z.string().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
const registerSchema = z.object({
  teamId: objectId.optional(),
  participantDetails: z.record(z.any()).optional(),
});

router.get('/', validate({ query: listQuery }), asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { visibility: 'public', status: { $ne: 'draft' } };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.search) filter.title = new RegExp(escapeRegExp(req.query.search), 'i');
  if (req.query.sport) {
    const Sport = require('../models/Sport');
    let sport = null;
    if (/^[a-f0-9]{24}$/i.test(req.query.sport)) sport = await Sport.findById(req.query.sport);
    if (!sport) sport = await Sport.findOne({ slug: req.query.sport });
    if (!sport) return sendSuccess(res, 200, listResponse([], 0, page, limit));
    filter.sportId = sport._id;
  }
  const [items, total] = await Promise.all([
    Competition.find(filter).sort({ startAt: 1 }).skip(skip).limit(limit).populate('sportId', 'name slug'),
    Competition.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items, total, page, limit));
}));

router.get('/:slugOrId/fixtures', asyncHandler(async (req, res) => {
  const competition = await findCompetition(req.params.slugOrId);
  if (!competition) throw notFound('Competition not found');
  const fixtures = await Fixture.find({ competitionId: competition._id }).sort({ scheduledAt: 1 });
  return sendSuccess(res, 200, { items: fixtures });
}));

router.get('/:slugOrId/standings', asyncHandler(async (req, res) => {
  const competition = await findCompetition(req.params.slugOrId);
  if (!competition) throw notFound('Competition not found');
  const standings = await getStandings(competition);
  return sendSuccess(res, 200, { competitionId: competition._id, standings });
}));

router.get('/:slugOrId', asyncHandler(async (req, res) => {
  const competition = await findCompetition(req.params.slugOrId);
  if (!competition || competition.status === 'draft') throw notFound('Competition not found');
  const [fixtures, standings, awards, registrationCount] = await Promise.all([
    Fixture.find({ competitionId: competition._id }).sort({ scheduledAt: 1 }),
    getStandings(competition),
    Award.find({ competitionId: competition._id }),
    CompetitionRegistration.countDocuments({ competitionId: competition._id, status: { $in: ['approved', 'pending_review', 'waitlisted'] } }),
  ]);
  const populated = await Competition.findById(competition._id).populate('sportId', 'name slug').populate('venueId', 'name city area');
  return sendSuccess(res, 200, { ...populated.toObject(), fixtures, standings, awards, registrationCount });
}));

router.post('/:id/register', authenticate, validate({ body: registerSchema }), asyncHandler(async (req, res) => {
  const competition = await findCompetition(req.params.id);
  if (!competition) throw notFound('Competition not found');
  const registration = await registerForCompetition({
    competition, user: req.user,
    teamId: req.body.teamId, participantDetails: req.body.participantDetails,
  });
  return sendSuccess(res, 201, registration, 'Registration submitted');
}));

router.post('/:id/withdraw', authenticate, asyncHandler(async (req, res) => {
  const competition = await findCompetition(req.params.id);
  if (!competition) throw notFound('Competition not found');
  const registration = await CompetitionRegistration.findOne({
    competitionId: competition._id,
    status: { $in: ['submitted', 'pending_review', 'approved', 'waitlisted'] },
    $or: [{ userId: req.user._id }],
  });
  // Team registrations: captain withdraws via team match
  let target = registration;
  if (!target) {
    const Team = require('../models/Team');
    const myTeams = await Team.find({ captainId: req.user._id }).select('_id');
    target = await CompetitionRegistration.findOne({
      competitionId: competition._id,
      status: { $in: ['submitted', 'pending_review', 'approved', 'waitlisted'] },
      teamId: { $in: myTeams.map((t) => t._id) },
    });
  }
  if (!target) throw badRequest('No active registration found', 'NO_REGISTRATION');
  target.status = 'withdrawn';
  await target.save();
  return sendSuccess(res, 200, target, 'Withdrawn');
}));

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = router;
