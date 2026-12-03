const mongoose = require('mongoose');

const BOOKING_STATUSES = [
  'draft', 'hold', 'pending_payment', 'confirmed', 'checked_in', 'completed',
  'cancelled_by_user', 'cancelled_by_admin', 'expired', 'no_show',
  'payment_failed', 'refund_pending', 'refunded',
];
const LEGACY_BOOKING_STATUSES = ['cancelled_by_customer', 'cancelled_by_staff'];
const PAYMENT_STATUSES = ['unpaid', 'paid', 'refund_pending', 'refunded', 'partially_refunded'];
const PAYMENT_METHODS = ['esewa', 'card_demo'];
// Statuses that block a slot for other bookings.
const BLOCKING_STATUSES = ['hold', 'pending_payment', 'confirmed', 'checked_in'];

function legacyTolerantValidator(newValues, legacyValues) {
  return {
    validator(v) {
      if (newValues.includes(v)) return true;
      return !this.isNew && legacyValues.includes(v);
    },
    message: 'Invalid value',
  };
}

const priceBreakdownSchema = new mongoose.Schema(
  {
    basePaisa: { type: Number, default: 0 },
    adjustmentsPaisa: { type: Number, default: 0 },
    totalPaisa: { type: Number, default: 0 },
    currency: { type: String, default: 'NPR' },
    lines: [
      {
        label: { type: String },
        amountPaisa: { type: Number },
        _id: false,
      },
    ],
  },
  { _id: false }
);

const bookingSchema = new mongoose.Schema(
  {
    bookingCode: { type: String, required: true, unique: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    venueId: { type: mongoose.Schema.Types.ObjectId, ref: 'Venue', required: true, index: true },
    facilityId: { type: mongoose.Schema.Types.ObjectId, ref: 'Facility', required: true, index: true },
    sportId: { type: mongoose.Schema.Types.ObjectId, ref: 'Sport', required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    timezone: { type: String, default: 'Asia/Kathmandu' },
    status: {
      type: String, default: 'draft', index: true,
      validate: legacyTolerantValidator(BOOKING_STATUSES, LEGACY_BOOKING_STATUSES),
    },
    priceBreakdown: { type: priceBreakdownSchema, default: () => ({}) },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'unpaid', index: true },
    paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment' },
    paymentMethod: {
      type: String, default: 'esewa',
      validate: {
        validator(v) {
          // New bookings must use a current method; existing documents
          // with a retired method stay savable and migrate on save.
          return PAYMENT_METHODS.includes(v) || !this.isNew;
        },
        message: 'Payment method must be esewa or card_demo',
      },
    },
    holdExpiresAt: { type: Date },
    refundPaisa: { type: Number, default: 0 },
    notes: { type: String, default: '' },
    cancellationReason: { type: String, default: '' },
    cancelledAt: { type: Date },
    checkedInAt: { type: Date },
    completedAt: { type: Date },
    rescheduledFromId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
    rescheduledToId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
    createdByAdminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

// Migrate legacy values on save so old bookings keep working.
bookingSchema.pre('validate', function migrateLegacy(next) {
  if (this.status === 'cancelled_by_customer') this.status = 'cancelled_by_user';
  if (this.status === 'cancelled_by_staff') this.status = 'cancelled_by_admin';
  if (!PAYMENT_METHODS.includes(this.paymentMethod)) this.paymentMethod = 'esewa';
  next();
});

bookingSchema.index({ facilityId: 1, startAt: 1, endAt: 1, status: 1 });
bookingSchema.index({ userId: 1, status: 1, startAt: -1 });

module.exports = mongoose.model('Booking', bookingSchema);
module.exports.BOOKING_STATUSES = BOOKING_STATUSES;
module.exports.PAYMENT_STATUSES = PAYMENT_STATUSES;
module.exports.PAYMENT_METHODS = PAYMENT_METHODS;
module.exports.BLOCKING_STATUSES = BLOCKING_STATUSES;
