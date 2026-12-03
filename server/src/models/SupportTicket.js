const mongoose = require('mongoose');

const supportTicketSchema = new mongoose.Schema(
  {
    ticketCode: { type: String, required: true, unique: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    category: { type: String, enum: ['booking', 'payment', 'competition', 'venue', 'account', 'other'], default: 'other' },
    subject: { type: String, required: true, trim: true },
    messages: [
      {
        authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        authorRole: { type: String, default: 'user' },
        body: { type: String, required: true },
        internal: { type: Boolean, default: false },
        createdAt: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    status: { type: String, enum: ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'], default: 'open', index: true },
    priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    relatedBookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SupportTicket', supportTicketSchema);
