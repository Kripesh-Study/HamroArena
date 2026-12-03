const mongoose = require('mongoose');

const competitionSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, index: true },
    sportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sport', required: true, index: true },
    description: { type: String, default: '' },
    coverImage: { type: String, default: '' },
    venueId: { type: mongoose.Schema.Types.ObjectId, ref: 'Venue' },
    facilityIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Facility' }],
    organizerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    participantType: { type: String, enum: ['individual', 'team'], default: 'team' },
    format: { type: String, default: 'league' },
    eligibility: { type: String, default: '' },
    registrationStartAt: { type: Date, required: true },
    registrationEndAt: { type: Date, required: true },
    startAt: { type: Date },
    endAt: { type: Date },
    capacity: { type: Number, default: 16 },
    entryFeePaisa: { type: Number, default: 0 },
    prizes: [
      {
        position: { type: String, default: '' },
        description: { type: String, default: '' },
        _id: false,
      },
    ],
    rules: { type: String, default: '' },
    registrationReviewMode: { type: String, enum: ['auto', 'manual'], default: 'manual' },
    status: {
      type: String,
      enum: ['draft', 'published', 'registration_open', 'registration_closed', 'in_progress', 'completed', 'cancelled'],
      default: 'draft',
      index: true,
    },
    visibility: { type: String, enum: ['public', 'private', 'invite_only'], default: 'public' },
    contact: { type: String, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Competition', competitionSchema);
