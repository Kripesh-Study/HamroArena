const mongoose = require('mongoose');

// participantAId / participantBId hold the string form of a Team _id or a
// User _id (participant key = teamId || userId), matching standings keys.
const fixtureSchema = new mongoose.Schema(
  {
    competitionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Competition', required: true, index: true },
    round: { type: String, default: '' },
    participantAId: { type: String, required: true },
    participantBId: { type: String, required: true },
    participantAName: { type: String, default: '' },
    participantBName: { type: String, default: '' },
    scheduledAt: { type: Date },
    venueId: { type: mongoose.Schema.Types.ObjectId, ref: 'Venue' },
    facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility' },
    status: { type: String, enum: ['scheduled', 'in_progress', 'completed', 'postponed', 'cancelled'], default: 'scheduled', index: true },
    scoreA: { type: Number },
    scoreB: { type: Number },
    winnerId: { type: String },
    resultSubmittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resultApprovedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resultApproved: { type: Boolean, default: false },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Fixture', fixtureSchema);
