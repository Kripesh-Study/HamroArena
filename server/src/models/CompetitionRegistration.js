const mongoose = require('mongoose');

const REGISTRATION_STATUSES = ['draft', 'submitted', 'pending_review', 'approved', 'rejected', 'waitlisted', 'withdrawn', 'checked_in', 'completed'];
const ACTIVE_STATUSES = ['submitted', 'pending_review', 'approved', 'waitlisted', 'checked_in'];

const registrationSchema = new mongoose.Schema(
  {
    competitionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Competition', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    teamId: { type: mongoose.Schema.Types.ObjectId, ref: 'Team', index: true },
    participantDetails: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: REGISTRATION_STATUSES, default: 'pending_review', index: true },
    paymentStatus: { type: String, enum: ['unpaid', 'paid', 'not_required'], default: 'not_required' },
    submittedAt: { type: Date, default: Date.now },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: { type: Date },
    reviewNotes: { type: String, default: '' },
  },
  { timestamps: true }
);

registrationSchema.index({ competitionId: 1, status: 1 });

module.exports = mongoose.model('CompetitionRegistration', registrationSchema);
module.exports.REGISTRATION_STATUSES = REGISTRATION_STATUSES;
module.exports.ACTIVE_STATUSES = ACTIVE_STATUSES;
