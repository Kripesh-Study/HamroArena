const Competition = require('../models/Competition');
const CompetitionRegistration = require('../models/CompetitionRegistration');
const { ACTIVE_STATUSES } = require('../models/CompetitionRegistration');
const Team = require('../models/Team');
const User = require('../models/User');
const Fixture = require('../models/Fixture');
const { badRequest, conflict, forbidden, notFound } = require('../utils/errors');
const { computeStandings } = require('../utils/standings');
const { notify } = require('../utils/notify');

async function findCompetition(slugOrId) {
  let competition = null;
  if (/^[a-f0-9]{24}$/i.test(String(slugOrId))) {
    competition = await Competition.findById(slugOrId);
  }
  if (!competition) competition = await Competition.findOne({ slug: slugOrId });
  return competition;
}

// Shared registration logic used by both the user route and the
// team-captain route. Validates window, status, duplicates, captaincy,
// and capacity (approved + pending_review count toward capacity).
async function registerForCompetition({ competition, user, teamId, participantDetails }) {
  const now = new Date();
  if (!['registration_open', 'published'].includes(competition.status)) {
    throw badRequest('Registration is not open for this competition', 'REGISTRATION_CLOSED');
  }
  if (now < competition.registrationStartAt || now > competition.registrationEndAt) {
    throw badRequest('Registration window is closed', 'REGISTRATION_CLOSED');
  }

  let team = null;
  if (teamId) {
    team = await Team.findById(teamId);
    if (!team) throw notFound('Team not found');
    if (String(team.captainId) !== String(user._id)) {
      throw forbidden('Only the team captain can register the team');
    }
  }
  if (competition.participantType === 'team' && !teamId) {
    throw badRequest('This competition requires a team registration (teamId)', 'TEAM_REQUIRED');
  }

  const duplicateQuery = {
    competitionId: competition._id,
    status: { $in: ACTIVE_STATUSES },
  };
  if (teamId) duplicateQuery.teamId = teamId;
  else duplicateQuery.userId = user._id;
  const duplicate = await CompetitionRegistration.findOne(duplicateQuery);
  if (duplicate) throw conflict('An active registration already exists', 'DUPLICATE_REGISTRATION');

  const counted = await CompetitionRegistration.countDocuments({
    competitionId: competition._id,
    status: { $in: ['approved', 'pending_review'] },
  });
  let status;
  if (counted >= (competition.capacity || 0)) status = 'waitlisted';
  else status = competition.registrationReviewMode === 'auto' ? 'approved' : 'pending_review';

  const registration = await CompetitionRegistration.create({
    competitionId: competition._id,
    userId: teamId ? undefined : user._id,
    teamId: teamId || undefined,
    participantDetails: participantDetails || {},
    status,
    paymentStatus: competition.entryFeePaisa > 0 ? 'unpaid' : 'not_required',
  });

  await notify(user._id, {
    type: 'registration_status',
    title: 'Competition registration update',
    message: `Your registration for ${competition.title} is ${status}.`,
    relatedEntityType: 'CompetitionRegistration',
    relatedEntityId: String(registration._id),
    email: user.email,
  });
  return registration;
}

async function getStandings(competition) {
  const registrations = await CompetitionRegistration.find({
    competitionId: competition._id,
    status: { $in: ['approved', 'checked_in', 'completed'] },
  }).lean();
  const participants = [];
  for (const reg of registrations) {
    if (reg.teamId) {
      const team = await Team.findById(reg.teamId).select('name').lean();
      participants.push({ id: String(reg.teamId), name: team ? team.name : 'Team' });
    } else if (reg.userId) {
      const user = await User.findById(reg.userId).select('name').lean();
      participants.push({ id: String(reg.userId), name: user ? user.name : 'Player' });
    }
  }
  const fixtures = await Fixture.find({ competitionId: competition._id }).lean();
  const standings = computeStandings(
    participants,
    fixtures.map((f) => ({
      participantAId: f.participantAId,
      participantBId: f.participantBId,
      scoreA: f.scoreA,
      scoreB: f.scoreB,
      status: f.status,
      resultApproved: f.resultApproved,
    }))
  );
  return standings;
}

module.exports = { findCompetition, registerForCompetition, getStandings };
