const mongoose = require('mongoose');

// One record per payment attempt. Money is integer paisa.
// Real payments: eSewa (provider-hosted). Demo card payments never
// store the full card number or CVC — only last4 + brand + demo ref.
const PAYMENT_PROVIDERS = ['esewa', 'card_demo'];
const PAYMENT_STATUSES = [
  'created', 'pending', 'paid', 'failed', 'cancelled', 'expired',
  'refund_requested', 'partially_refunded', 'refunded',
];

const paymentSchema = new mongoose.Schema(
  {
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    provider: {
      type: String, required: true, index: true,
      validate: {
        validator(v) {
          if (PAYMENT_PROVIDERS.includes(v)) return true;
          // Existing documents with a retired provider stay savable
          // (for example to record a refund); new attempts cannot use one.
          return !this.isNew;
        },
        message: 'Provider must be esewa or card_demo',
      },
    },
    // eSewa transaction_uuid / demo card reference (CARD-DEMO-xxxx).
    providerRef: { type: String },
    // eSewa ref_id/transaction_code.
    providerTxnId: { type: String },
    purchaseOrderId: { type: String },
    // Demo card display data only — never the full number, never the CVC.
    cardLast4: { type: String, default: '' },
    cardBrand: { type: String, default: '' },
    amountPaisa: { type: Number, required: true },
    currency: { type: String, default: 'NPR' },
    status: { type: String, enum: PAYMENT_STATUSES, default: 'created', index: true },
    rawStatus: { type: String, default: '' },
    feePaisa: { type: Number },
    expiresAt: { type: Date },
    paidAt: { type: Date },
    needsReview: { type: Boolean, default: false, index: true },
    flagReason: { type: String, default: '' },
    // Redacted event log: statuses/amounts/last4 only, never secrets or card data.
    eventLog: [
      {
        event: { type: String, required: true },
        at: { type: Date, default: Date.now },
        detail: { type: mongoose.Schema.Types.Mixed },
        _id: false,
      },
    ],
    refunds: [
      {
        amountPaisa: { type: Number },
        reason: { type: String, default: '' },
        providerReference: { type: String, default: '' },
        status: { type: String, default: 'recorded' },
        decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        decidedAt: { type: Date },
        createdAt: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    refundRequest: {
      reason: { type: String, default: '' },
      requestedAt: { type: Date },
      status: { type: String, enum: ['none', 'pending', 'approved', 'rejected'], default: 'none' },
    },
  },
  { timestamps: true }
);

paymentSchema.index(
  { provider: 1, providerRef: 1 },
  { unique: true, partialFilterExpression: { providerRef: { $type: 'string' } } }
);
paymentSchema.index(
  { provider: 1, providerTxnId: 1 },
  { unique: true, partialFilterExpression: { providerTxnId: { $type: 'string' } } }
);
paymentSchema.index({ status: 1, createdAt: 1 });

paymentSchema.methods.logEvent = function logEvent(event, detail) {
  this.eventLog.push({ event, at: new Date(), detail });
};

module.exports = mongoose.model('Payment', paymentSchema);
module.exports.PAYMENT_PROVIDERS = PAYMENT_PROVIDERS;
module.exports.PAYMENT_STATUSES = PAYMENT_STATUSES;
