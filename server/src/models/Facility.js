const mongoose = require('mongoose');
const { operatingHoursSchema } = require('./Venue');

const facilitySchema = new mongoose.Schema(
  {
    venueId: { type: mongoose.Schema.Types.ObjectId, ref: 'Venue', required: true, index: true },
    name: { type: String, required: true, trim: true },
    slug: { type: String, lowercase: true, index: true },
    description: { type: String, default: '' },
    supportedSports: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Sport', index: true }],
    surface: { type: String, default: '' },
    facilityType: { type: String, enum: ['indoor', 'outdoor'], default: 'outdoor', index: true },
    capacity: { type: Number, default: 0 },
    slotDurationMinutes: { type: Number, default: 60 },
    minDurationMinutes: { type: Number, default: 60 },
    maxDurationMinutes: { type: Number, default: 240 },
    bufferMinutes: { type: Number, default: 0 },
    bookingLeadTimeMinutes: { type: Number, default: 30 },
    maxAdvanceDays: { type: Number, default: 30 },
    // Money: integer paisa. Multipliers: basis points (10000 = 1.0x).
    basePricePaisa: { type: Number, required: true, default: 0 },
    weekendMultiplierBps: { type: Number, default: 10000 },
    peak: {
      peakStartHour: { type: Number },
      peakEndHour: { type: Number },
      peakMultiplierBps: { type: Number, default: 10000 },
    },
    operatingHours: { type: operatingHoursSchema, default: () => ({}) },
    specialClosures: [
      {
        date: { type: String, required: true }, // YYYY-MM-DD (Asia/Kathmandu)
        reason: { type: String, default: '' },
        _id: false,
      },
    ],
    status: { type: String, enum: ['active', 'closed', 'inactive', 'archived'], default: 'active', index: true },
    amenities: [{ type: String }],
    photos: [{ type: String }],
    rules: { type: String, default: '' },
    cancellationPolicy: {
      type: String,
      default: 'Full refund 24+ hours before start, 50% refund 6-24 hours before start, no refund under 6 hours.',
    },
  },
  { timestamps: true }
);

facilitySchema.index({ venueId: 1, status: 1 });
facilitySchema.index({ name: 'text', description: 'text' });

module.exports = mongoose.model('Facility', facilitySchema);
