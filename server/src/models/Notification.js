const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, default: 'info', index: true },
    title: { type: String, required: true },
    message: { type: String, default: '' },
    relatedEntityType: { type: String, default: '' },
    relatedEntityId: { type: String, default: '' },
    readAt: { type: Date },
    deliveryChannels: [{ type: String }],
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
