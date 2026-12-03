const mongoose = require('mongoose');

const dayHoursSchema = new mongoose.Schema(
  {
    open: { type: String, default: '06:00' },
    close: { type: String, default: '22:00' },
    closed: { type: Boolean, default: false },
  },
  { _id: false }
);

const operatingHoursSchema = new mongoose.Schema(
  {
    mon: { type: dayHoursSchema, default: () => ({}) },
    tue: { type: dayHoursSchema, default: () => ({}) },
    wed: { type: dayHoursSchema, default: () => ({}) },
    thu: { type: dayHoursSchema, default: () => ({}) },
    fri: { type: dayHoursSchema, default: () => ({}) },
    sat: { type: dayHoursSchema, default: () => ({}) },
    sun: { type: dayHoursSchema, default: () => ({}) },
  },
  { _id: false }
);

const venueSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, index: true },
    description: { type: String, default: '' },
    address: { type: String, default: '' },
    area: { type: String, default: '', index: true },
    city: { type: String, default: '', index: true },
    coordinates: {
      lat: { type: Number },
      lng: { type: Number },
    },
    contact: {
      phone: { type: String, default: '' },
      email: { type: String, default: '' },
    },
    amenities: [{ type: String }],
    photos: [{ type: String }],
    operatingHours: { type: operatingHoursSchema, default: () => ({}) },
    status: { type: String, enum: ['active', 'closed', 'inactive', 'archived'], default: 'active', index: true },
    // Note: venues no longer have assigned staff accounts. HamroArena
    // has two roles only (user/admin); admins manage every venue. Old
    // documents with a staffIds field load fine and the field is ignored.
  },
  { timestamps: true }
);

module.exports = mongoose.model('Venue', venueSchema);
module.exports.operatingHoursSchema = operatingHoursSchema;
module.exports.dayHoursSchema = dayHoursSchema;
