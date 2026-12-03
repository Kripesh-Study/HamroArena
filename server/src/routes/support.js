const express = require('express');
const { z } = require('zod');
const SupportTicket = require('../models/SupportTicket');
const { asyncHandler, sendSuccess, notFound, forbidden } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { authenticate } = require('../middleware/auth');
const { parsePagination, listResponse } = require('../utils/pagination');
const { randomCode } = require('../utils/codes');

const router = express.Router();
router.use(authenticate);

const objectId = z.string().regex(/^[a-f0-9]{24}$/i);
const createSchema = z.object({
  category: z.enum(['booking', 'payment', 'competition', 'venue', 'account', 'other']),
  subject: z.string().min(3).max(200),
  message: z.string().min(3).max(5000),
  relatedBookingId: objectId.optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
});
const messageSchema = z.object({ message: z.string().min(1).max(5000) });

function visibleTicket(ticket, user) {
  const obj = ticket.toObject();
  if (user.role !== 'admin') obj.messages = obj.messages.filter((m) => !m.internal);
  return obj;
}

router.post('/tickets', validate({ body: createSchema }), asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.create({
    ticketCode: randomCode('SUP', 8),
    userId: req.user._id,
    category: req.body.category,
    subject: req.body.subject,
    relatedBookingId: req.body.relatedBookingId,
    priority: req.body.priority || 'normal',
    messages: [{ authorId: req.user._id, authorRole: req.user.role, body: req.body.message }],
  });
  return sendSuccess(res, 201, visibleTicket(ticket, req.user), 'Ticket created');
}));

router.get('/tickets/me', asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { userId: req.user._id };
  if (req.query.status) filter.status = req.query.status;
  const [items, total] = await Promise.all([
    SupportTicket.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(limit),
    SupportTicket.countDocuments(filter),
  ]);
  return sendSuccess(res, 200, listResponse(items.map((t) => visibleTicket(t, req.user)), total, page, limit));
}));

router.get('/tickets/:id', asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.findById(req.params.id);
  if (!ticket) throw notFound('Ticket not found');
  if (String(ticket.userId) !== String(req.user._id) && req.user.role !== 'admin') throw forbidden('Not your ticket');
  return sendSuccess(res, 200, visibleTicket(ticket, req.user));
}));

router.post('/tickets/:id/messages', validate({ body: messageSchema }), asyncHandler(async (req, res) => {
  const ticket = await SupportTicket.findById(req.params.id);
  if (!ticket) throw notFound('Ticket not found');
  if (String(ticket.userId) !== String(req.user._id) && req.user.role !== 'admin') throw forbidden('Not your ticket');
  ticket.messages.push({ authorId: req.user._id, authorRole: req.user.role, body: req.body.message });
  if (ticket.status === 'resolved' || ticket.status === 'closed') ticket.status = 'open';
  await ticket.save();
  return sendSuccess(res, 201, visibleTicket(ticket, req.user), 'Message added');
}));

module.exports = router;
