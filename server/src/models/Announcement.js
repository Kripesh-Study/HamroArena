const mongoose = require('mongoose');

// Audiences match the two-role world: everyone, signed-in users, admins.
const AUDIENCES = ['public', 'users', 'admins'];
const LEGACY_AUDIENCE_MAP = {
  all: 'public',
  customers: 'users',
  competition_participants: 'users',
  competition: 'users',
  staff: 'admins',
};

function normalizeAudience(audience) {
  if (AUDIENCES.includes(audience)) return audience;
  return LEGACY_AUDIENCE_MAP[audience] || 'public';
}

const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    body: { type: String, default: '' },
    audience: {
      type: String, default: 'public',
      validate: {
        validator(v) {
          if (AUDIENCES.includes(v)) return true;
          return !this.isNew && Object.prototype.hasOwnProperty.call(LEGACY_AUDIENCE_MAP, v);
        },
        message: 'Audience must be public, users, or admins',
      },
    },
    relatedCompetitionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Competition' },
    publishAt: { type: Date, default: Date.now },
    expiresAt: { type: Date },
    status: { type: String, enum: ['draft', 'published', 'archived'], default: 'draft', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

announcementSchema.pre('validate', function migrateAudience(next) {
  this.audience = normalizeAudience(this.audience);
  next();
});

module.exports = mongoose.model('Announcement', announcementSchema);
module.exports.AUDIENCES = AUDIENCES;
module.exports.normalizeAudience = normalizeAudience;
