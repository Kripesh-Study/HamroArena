const mongoose = require('mongoose');

const awardSchema = new mongoose.Schema(
  {
    competitionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Competition', required: true, index: true },
    category: { type: String, default: '' },
    position: { type: String, default: '' },
    recipientUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    recipientTeamId: { type: mongoose.Schema.Types.ObjectId, ref: 'Team' },
    recipientName: { type: String, default: '' },
    prizeDescription: { type: String, default: '' },
    status: { type: String, enum: ['planned', 'approved', 'awarded', 'acknowledged'], default: 'planned' },
    awardedAt: { type: Date },
    acknowledgedAt: { type: Date },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Award', awardSchema);
