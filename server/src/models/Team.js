const mongoose = require('mongoose');

const teamSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, lowercase: true, index: true },
    sportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sport', required: true },
    captainId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    members: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        role: { type: String, enum: ['captain', 'member'], default: 'member' },
        status: { type: String, enum: ['active', 'invited', 'removed'], default: 'active' },
        joinedAt: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    invites: [
      {
        code: { type: String, required: true },
        expiresAt: { type: Date, required: true },
        usedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        usedAt: { type: Date },
        _id: false,
      },
    ],
    logo: { type: String, default: '' },
    description: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Team', teamSchema);
