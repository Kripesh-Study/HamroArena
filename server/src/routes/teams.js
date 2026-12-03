const express = require('express');
const { z } = require('zod');
const Team = require('../models/Team');
const { asyncHandler, sendSuccess, notFound, forbidden, badRequest, conflict } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { slugify, randomCode } = require('../utils/codes');
const { findCompetition, registerForCompetition } = require('../services/competitionService');

const router = express.Router();
router.use(authenticate);

const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
const createSchema = z.object({
  name: z.string().min(2).max(120),
  sportId: objectId,
  description: z.string().max(2000).optional(),
  logo: z.string().max(500).optional(),
});
const patchSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  description: z.string().max(2000).optional(),
  logo: z.string().max(500).optional(),
}).refine((v) => Object.keys(v).length > 0, { message: 'No fields to update' });
const acceptSchema = z.object({ code: z.string().min(4).max(64) });

router.post('/', validate({ body: createSchema }), asyncHandler(async (req, res) => {
  const team = await Team.create({
    name: req.body.name,
    slug: slugify(req.body.name),
    sportId: req.body.sportId,
    description: req.body.description || '',
    logo: req.body.logo || '',
    captainId: req.user._id,
    members: [{ userId: req.user._id, role: 'captain', status: 'active' }],
  });
  return sendSuccess(res, 201, team, 'Team created');
}));

router.get('/me', asyncHandler(async (req, res) => {
  const teams = await Team.find({
    $or: [{ captainId: req.user._id }, { 'members.userId': req.user._id }],
  }).populate('sportId', 'name slug');
  return sendSuccess(res, 200, { items: teams });
}));

router.post('/invites/accept', validate({ body: acceptSchema }), asyncHandler(async (req, res) => {
  const team = await Team.findOne({ 'invites.code': req.body.code });
  if (!team) throw badRequest('Invalid invite code', 'INVALID_INVITE');
  const invite = team.invites.find((i) => i.code === req.body.code);
  if (!invite || invite.expiresAt < new Date()) throw badRequest('Invite code expired', 'INVITE_EXPIRED');
  if (invite.usedBy) throw badRequest('Invite code already used', 'INVITE_USED');
  const already = team.members.some((m) => String(m.userId) === String(req.user._id) && m.status === 'active');
  if (already) throw conflict('You are already a member of this team', 'ALREADY_MEMBER');
  team.members.push({ userId: req.user._id, role: 'member', status: 'active' });
  invite.usedBy = req.user._id;
  invite.usedAt = new Date();
  await team.save();
  return sendSuccess(res, 200, team, 'Joined team');
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id).populate('sportId', 'name slug').populate('captainId', 'name').populate('members.userId', 'name');
  if (!team) throw notFound('Team not found');
  return sendSuccess(res, 200, team);
}));

router.patch('/:id', validate({ body: patchSchema }), asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) throw notFound('Team not found');
  if (String(team.captainId) !== String(req.user._id)) throw forbidden('Only the captain can edit the team');
  Object.assign(team, req.body);
  if (req.body.name) team.slug = slugify(req.body.name);
  await team.save();
  return sendSuccess(res, 200, team, 'Team updated');
}));

router.post('/:id/invites', asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) throw notFound('Team not found');
  if (String(team.captainId) !== String(req.user._id)) throw forbidden('Only the captain can invite members');
  const code = randomCode('TEAM', 8);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  team.invites.push({ code, expiresAt });
  await team.save();
  return sendSuccess(res, 201, { inviteCode: code, expiresAt, teamId: team._id }, 'Invite created');
}));

router.post('/:id/members/:userId/remove', asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) throw notFound('Team not found');
  if (String(team.captainId) !== String(req.user._id)) throw forbidden('Only the captain can remove members');
  if (String(req.params.userId) === String(team.captainId)) throw badRequest('Captain cannot be removed', 'INVALID_OPERATION');
  const member = team.members.find((m) => String(m.userId) === String(req.params.userId));
  if (!member) throw notFound('Member not found');
  member.status = 'removed';
  await team.save();
  return sendSuccess(res, 200, team, 'Member removed');
}));

router.post('/:id/competitions/:competitionId/register', asyncHandler(async (req, res) => {
  const team = await Team.findById(req.params.id);
  if (!team) throw notFound('Team not found');
  if (String(team.captainId) !== String(req.user._id)) throw forbidden('Only the captain can register the team');
  const competition = await findCompetition(req.params.competitionId);
  if (!competition) throw notFound('Competition not found');
  const registration = await registerForCompetition({
    competition, user: req.user, teamId: team._id,
    participantDetails: (req.body && req.body.participantDetails) || {},
  });
  return sendSuccess(res, 201, registration, 'Team registered');
}));

module.exports = router;
