const mongoose = require('mongoose');

const maintenanceBlockSchema = new mongoose.Schema(
  {
    facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', required: true, index: true },
    venueId: { type: mongoose.Schema.Types.ObjectId, ref: 'Venue', index: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    reason: { type: String, default: '' },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

maintenanceBlockSchema.index({ facilityId: 1, startAt: 1, endAt: 1 });

module.exports = mongoose.model('MaintenanceBlock', maintenanceBlockSchema);
